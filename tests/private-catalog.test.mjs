import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'
import vm from 'node:vm'
import sharp from 'sharp'
import { columns } from '../lib/catalog.ts'

const native = createRequire(import.meta.url)
const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
function load(file, mocks) {
  const code = ts.transpileModule(read(file), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText
  const exports = {}
  const env = { CATALOG_SYNC_SECRET: 's'.repeat(64), NEXT_PUBLIC_SUPABASE_URL: 'https://example.test',
    CATALOG_SUPABASE_SECRET_KEY: 'fixture', BLOB_READ_WRITE_TOKEN: 'test' }
  vm.runInNewContext(code, {
    require: name => mocks[name] || native(name), exports, Response, Buffer, crypto, URL, File, process: {env}, console,
  })
  return exports
}
const row = ['ACS-12', 'https://drive.google.com/file/d/photo/view', '', 'Test', '', 'M', '', '', 'Good', '', '']
const id = 'fbcdf34c-6d68-44bd-92dc-cc868accd022'
const origin = 'https://admin.example.test'
const key = 's'.repeat(64)

function setup() {
  const objects = new Map()
  const state = { admin: false, product: null, images: [], objects, brands: [], categories: [] }
  const blob = {
    async put(path, bytes, options) {
      assert.equal(options.access, 'private')
      if (path.includes('inbox')) assert.equal(options.ttlDays, 1)
      objects.set(path, bytes)
    },
    async get(path) {
      if (state.missOnce) { state.missOnce = false; return null }
      const data = objects.get(path)
      return data && {stream: new Response(data).body, blob:{size:state.noLength ? 0 : data.length}}
    },
    async head(path) { return {contentType:'image/webp', size:objects.get(path).length} },
    async del(paths) { for (const path of paths) objects.delete(path) },
  }
  const db = {
    from(table) {
      if (table === 'brands' || table === 'categories') return {
        select() { return this },
        order() { return this },
        range(start, end) { return {data:state[table].slice(start, end+1)} },
        insert(record) { this.record = record; return this },
        single() {
          const entries = state[table]
          if (state.fail === table) return {error:{code:'42501'}}
          if (entries.some(x => x.slug === this.record.slug)) return {error:{code:'23505'}}
          const data = { ...this.record, id: table + '-' + entries.length }
          entries.push(data)
          return {data}
        },
        eq(key, value) { this[key] = value; return this },
        maybeSingle() { return {data:state[table].find(item => item.slug === this.slug)} },
      }
      return {
        eq(k, v) { this[k]=v; return this },
        in(k, v) { this.inFilter = { k, v }; return this },
        limit() { return this },
        single() { return {data: state.product} },
        select() { this.data = state.images; return this },
        insert(data) {
          if (table==='products') state.product = {id,...data}
          else if (!state.interrupt) state.images = data
          return this
        },
        maybeSingle() {
          if (table==='products') return {data:state.product && {...state.product,product_images:state.images}}
          const match = state.images.find(x => x.r2_key === this.r2_key)
          if (!match) return {data: null}
          if (this.inFilter?.k === 'products.status' && !this.inFilter.v.includes(state.product.status)) {
            return {data: null}
          }
          return {data:{products:{status:state.product.status}}}
        },
      }
    },
  }
  const mocks = {
    '@vercel/blob': blob, '@supabase/supabase-js':{createClient:()=>db},
    '@/lib/auth': {getAdminUser:async()=>state.admin, isAdminAuthenticated:async()=>state.admin},
    '@/lib/supabase/server':{createClient:async()=>db, createAdminClient:async()=>db},
    '@/lib/quick-upload/pipeline':{recordPipelineEvent:async()=>{}},
  }
  mocks['./catalog-sparkle']=load('lib/catalog-sparkle.ts',mocks)
  mocks['@/lib/catalog-media']=load('lib/catalog-media.ts',mocks)
  mocks['@/lib/catalog']=load('lib/catalog.ts',mocks)
  const lookups = load('lib/data/catalog-lookups.ts',mocks)
  mocks['@/lib/data/catalog-lookups'] = lookups
  const manual = load('app/api/admin/catalog/route.ts',mocks).POST
  const { POST } = load('app/api/catalog-sync/route.ts',mocks)
  const { GET } = load('app/api/catalog-media/[name]/route.ts',mocks)
  const send=(data, bytes, auth=key)=>POST({
    nextUrl:{origin}, headers:new Headers({authorization:'Bearer '+auth,
      ...(bytes ? {'x-acs-photo':JSON.stringify(data)}:{})}),
    json:async()=>data, arrayBuffer:async()=>bytes,
  })
  const view=name=>GET(null,{params:Promise.resolve({name})})
  return {state,send,view,db,lookups,manual,media:mocks['@/lib/catalog-media']}
}

test('private import through Vercel, same draft after interruption, media status changes without public caching',async()=>{
  const {state, send, view,media}=setup()
  const input={id, action:'check',row,photos:[]}
  assert.equal((await send(input,null,'bad')).status,403)
  assert.equal((await (await send(input)).json()).price,999)
  assert.equal(state.product,null)
  const photo=await sharp({create:{width:2100,height:1500,channels:3,background:'red'}}).png().toBuffer()
  const body=Buffer.concat([photo,Buffer.alloc(media.chunk)])
  const part={upload:id,part:0,size:body.length}
  assert.equal((await send(part,body.subarray(0,media.chunk))).status,200)
  state.missOnce=true
  state.noLength=true
  const result=await send({...part,part:1},body.subarray(media.chunk))
  const name=(await result.json()).photo
  assert.match(name,media.filePattern)
  assert.equal(state.objects.size,1)
  assert.equal((await view(name)).status,404)
  input.photos=[name]
  input.action='finish'
  state.interrupt=true
  assert.equal((await send(input)).status,502)
  state.interrupt=false
  assert.equal((await send(input)).status,200)
  assert.equal(state.product.status,'draft')
  assert.equal(state.images.length,1)
  assert.equal(state.images[0].url,origin+'/api/catalog-media/'+name)
  assert.equal(state.images[0].is_primary,true)
  assert.equal((await view(name)).status,404)
  state.admin=true
  const preview=await view(name)
  assert.equal(preview.status,200)
  assert.match(preview.headers.get('cache-control'),/no-store/)
  const meta=await sharp(Buffer.from(await preview.arrayBuffer())).metadata()
  assert.equal(meta.format,'webp')
  assert.equal(meta.width,1600)
  state.admin=false
  state.product.status='available'
  assert.equal((await view(name)).status,200)
  assert.equal((await (await send(input)).json()).existing,true)
  for(const status of ['available','reserved','sold']){
    state.product.status=status
    assert.equal((await view(name)).status,200)
  }
  for(const status of ['draft','archived']){
    state.product.status=status
    assert.equal((await view(name)).status,404)
  }
  assert.equal((await view('../not-valid')).status,404)
  await media.removeBlobKeys([state.images[0].r2_key, 'old-image.png'])
  assert.equal(state.objects.size,0)
})

test('rejects missing segments, non-photos and incomplete rows before a product insert',async()=>{
  const {send,state,media}=setup()
  const last=()=>send({upload:id,part:1,size:media.chunk+2},Buffer.alloc(2))
  assert.equal((await last()).status,502)
  state.objects.set('catalog-inbox/'+id+'/0',Buffer.alloc(12))
  assert.equal((await (await last()).json()).stage,'blob-part-read')
  state.objects.clear()
  assert.equal((await send({upload:id,part:0,size:3},Buffer.from('bad'))).status,502)
  assert.equal((await send({action:'finish',id,row,photos:[]})).status,400)
  assert.equal(state.product,null)
  assert.equal(state.objects.size,0)
})

test('bound sheet preview and retry never publish, resend a confirmed photo or send Supabase keys',()=>{
  const props = {ACS_VERCEL_KEY:key}
  const seen = []
  const parent = o=>({hasNext:()=>!!o,next(){const old=o;o=null;return old}})
  const folder = { getName:()=>row[0],isTrashed:()=>false,
    getParents:()=>parent({getId:()=>'root',isTrashed:()=>false}) }
  const headers = [...columns,'Sync Status','Sync Error','Retry Count','Synced At']
  const record = (code,status) => [code,...row.slice(1),status,'',0,'']
  const first = record(row[0],'READY')
  const sheetRows = [first,record('ACS-77','PENDING'),record('ACS-78','')]
  let offline = false
  let interrupt=true
  const env = {
    console:{log:()=>{}},
    Session:{getEffectiveUser:()=>({getEmail:()=>'owner'})},
    ScriptApp:{},Utilities:{getUuid:()=>id},
    PropertiesService:{getUserProperties:()=>({
      getProperty:k=>props[k],getProperties:()=>({...props}),setProperty:(k,v)=>{props[k]=v},
    })},
    LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock:()=>{}})},
    DriveApp:{Access:{PRIVATE:'private'},getFileById:()=>({
      isTrashed:()=>false,getOwner:()=>({getEmail:()=>'owner'}),getSharingAccess:()=>'private',
      getEditors:()=>[],getParents:()=>parent(folder),getSize:()=>123,
      getMimeType:()=>'image/jpeg',getBlob:()=>({getBytes:()=>[1,2,3]}),
    })},
    SpreadsheetApp:{flush:()=>{},openById:()=>({getSheetByName:()=>({
      getLastRow:()=>sheetRows.length+1,
      getRange:(r,c,h,w)=>({
        getValues:()=>[headers,...sheetRows].slice(r-1,r-1+h).map(values=>values.slice(c-1,c-1+w)),
        setValues:([values])=>{
          assert.equal(c,12)
          assert.equal(w,4)
          sheetRows[r-2].splice(11,4,...values)
        },
      }),
    })})},
    UrlFetchApp:{fetch(url,opts){
      assert.equal(url,origin+'/api/catalog-sync')
      assert.equal(opts.headers.Authorization,'Bearer '+key)
      assert.equal(opts.followRedirects,false)
      const action=opts.headers['X-ACS-Photo']?'photo':JSON.parse(opts.payload).action
      seen.push(action)
      if(offline) throw Error('unavailable')
      if(action==='finish'&&interrupt){interrupt=false;throw Error('lost reply')}
      return {getResponseCode:()=>200,getContentText:()=>JSON.stringify({
        ready:true,price:999,issues:[],photo:id+'.webp',confirmed:action==='finish',
      })}
    }},
  }
  vm.runInNewContext(read('automation/VercelCatalog.gs').replace("ADMIN_ORIGIN = ''","ADMIN_ORIGIN = '"+origin+"'")
    .replace("UPLOAD_ROOT_ID = ''","UPLOAD_ROOT_ID = 'root'").replace("CATALOG_ID = ''","CATALOG_ID = 'catalog'"),env)
  const triggers=[{getHandlerFunction:()=> 'syncCatalog'}]
  const book={getId:()=>'catalog'}
  env.SpreadsheetApp.getActiveSpreadsheet=()=>book
  env.SpreadsheetApp.getUi=()=>({alert:()=>true,Button:{YES:true},ButtonSet:{}})
  env.ScriptApp={
    getProjectTriggers:()=>triggers.slice(),
    deleteTrigger:t=>triggers.splice(triggers.indexOf(t),1),
    newTrigger:name=>({
      getHandlerFunction:()=>name,
      timeBased(){return this},
      everyMinutes(n){assert.equal(n,5);this.interval=n;return this},
      forSpreadsheet(b){assert.equal(b,book);return this},
      onEdit(){this.edit=true;return this},
      create(){triggers.push(this)},
    }),
  }
  env.installCatalogSync()
  env.installCatalogSync()
  assert.deepEqual(triggers.map(t=>t.getHandlerFunction()),['pollCatalog','catalogEdited'])
  assert.equal(triggers[0].interval,5)
  assert.equal(triggers[1].edit,true)
  assert.match(env.runCatalog_(true),/Ready 1/)
  assert.deepEqual(seen,['check'])
  assert.equal(first[11],'READY')
  assert.match(env.syncCatalog(),/Errors 1/)
  assert.match(env.syncCatalog(),/Drafts saved 1/)
  env.syncCatalog()
  assert.deepEqual(seen,['check','check','photo','finish','check','finish'])
  assert.equal(first[11],'SYNCED')
  assert.equal(first[13],1)
  assert.ok(first[14])
  seen.length = 0
  env.pollCatalog()
  assert.deepEqual(seen,[])
  const edit = (first,last,tab='Products') => env.catalogEdited({
    source:{getId:()=>'catalog'}, range:{getSheet:()=>({getName:()=>tab}),
      getRow:()=>first,getLastRow:()=>last,getColumn:()=>12,getLastColumn:()=>12},
  })
  const next=record('ACS-13','READY')
  folder.getName=()=>next[0]
  sheetRows.push(next)
  next[3]='   '
  edit(5,5)
  assert.equal(next[11],'ERROR')
  next[3]='Jersey'
  next[11]='READY'
  sheetRows.push([...next])
  assert.match(edit(5,5),/Repeated Product ID/)
  sheetRows.pop()
  next[11]='READY'
  next[12]=''
  edit(5,5,'Other')
  assert.deepEqual(seen,[])
  edit(2,5)
  edit(5,5)
  env.syncCatalog()
  assert.deepEqual(seen,['check','photo','finish'])
  assert.equal(next[11],'SYNCED')
  const stale=record('ACS-14','SYNCING')
  stale[2]='https://drive.google.com/file/d/extra/view'
  folder.getName=()=>stale[0]
  sheetRows.push(stale)
  seen.length=0
  env.pollCatalog()
  assert.equal(stale[11],'SYNCED')
  assert.deepEqual(seen,['check','photo','photo','finish'])
  const failed=record('ACS-15','READY')
  sheetRows.push(failed)
  offline=true
  seen.length=0
  for(let n=0;n<6;n++) env.pollCatalog()
  assert.equal(seen.length,4)
  assert.equal(failed[11],'ERROR')
  assert.ok(failed[12])
  assert.equal(failed[13],3)
  assert.equal(failed[14],'')
  assert.equal(sheetRows[1][11],'PENDING')
  assert.equal(sheetRows[2][11],'')
})


test('new names are created only on finish, and imported drafts are left alone', async () => {
  const {send,state} = setup()
  const values = row.slice()
  values[6] = ' Jacket '
  values[7] = 'Allen   Solly'
  const input = {id, row:values, action:'check'}
  const preview = await (await send(input)).json()
  assert.ok(preview.issues.includes('New brand · Allen Solly'))
  assert.ok(preview.issues.includes('New category · Jacket'))
  input.action = 'finish'
  assert.equal((await send(input)).status,400)
  assert.equal(state.categories.length + state.brands.length,0)
  input.photos = [id + '.webp']
  state.objects.set('catalog/' + input.photos[0], Buffer.from('photo'))
  assert.equal((await send(input)).status,200)
  assert.equal(state.product.category_id,state.categories[0].id)
  assert.equal(state.product.brand_id,state.brands[0].id)
  assert.equal(state.product.status,'draft')
  assert.equal(state.brands[0].slug,'allen-solly')
  values[7] = 'Replacement'
  assert.equal((await send(input)).status,200)
  assert.equal(state.brands.length,1)
})

test('manual Sheet import links the existing category and creates a new brand', async () => {
  const {state,manual} = setup()
  state.categories.push({id:'old',name:' SHIRT ',slug:'shirts'})
  const form = new FormData()
  const values = row.slice()
  values[6] = 'Shirt'
  values[7] = 'Nike'
  values.forEach(cell=>form.append('cell',cell))
  const image = await sharp({create:{width:20,height:20,channels:3,background:'blue'}}).png().toBuffer()
  form.append('photo',new File([image],'photo.png',{type:'image/png'}))
  const request = () => new Request(origin+'/api/admin/catalog', {method:'POST',headers:{origin},body:form})
  assert.equal((await manual(request())).status,401)
  assert.equal(state.brands.length,0)
  state.admin = true
  assert.equal((await manual(request())).status,200)
  assert.equal(state.categories.length,1)
  assert.equal(state.product.category_id,'old')
  assert.equal(state.product.brand_id,state.brands[0].id)
  assert.equal(state.brands[0].name,'Nike')
})

test('concurrent imports share IDs and slug collisions never attach the wrong brand', async () => {
  const {db,state,lookups} = setup()
  state.brands.push({name:'HM',id:'wrong',slug:'hm'})
  const values = row.slice()
  values[6] = 'ജേഴ്സി'
  values[7] = 'H&M'
  const planned = await lookups.catalogDraft(db,values)
  const [a,b] = await Promise.all([lookups.linkNewNames(db,planned),lookups.linkNewNames(db,planned)])
  assert.equal(a.category_id,b.category_id)
  assert.equal(a.brand_id,b.brand_id)
  assert.notEqual(a.brand_id,'wrong')
  assert.equal(state.categories.length,1)
  assert.ok(state.categories[0].slug)
  assert.equal(state.brands.length,2)
  values[7] = ' h&m '
  assert.equal((await lookups.catalogDraft(db,values)).product.brand_id,a.brand_id)
})

test('lookup failures do not silently insert an unlinked product', async () => {
  const {send,state} = setup()
  const values = row.slice()
  values[7] = 'Nike'
  const input = {id, row:values, action:'finish', photos:[id+'.webp']}
  state.objects.set('catalog/' + input.photos[0], Buffer.from('photo'))
  state.fail = 'brands'
  assert.equal((await send(input)).status,502)
  assert.equal(state.product,null)
  state.fail = null
  assert.equal((await send(input)).status,200)
  assert.equal(state.product.brand_id,state.brands[0].id)
})

test('sync reverses a matching white sparkle only, retaining dimensions and normal uploads',async()=>{
  const {media}=setup()
  const {restoreSparkle}=load('lib/catalog-sparkle.ts',{})
  const width=864, height=1152
  const raw={width,height,channels:3}
  const plain=Buffer.alloc(width*height*3,100)
  const center=((height-120)*width+width-120)*3
  for(const shape of ['circle','square','star','partial','none']){
    const b=Buffer.from(plain)
    for(let y=-24;y<24;y++)for(let x=-24;x<24;x++){
      const dx=Math.abs(x+.5),dy=Math.abs(y+.5)
      const star=Math.hypot(31-dx,31-dy)>31.5
      if(shape==='square'||(shape==='circle'&&Math.hypot(dx,dy)<14)||
          (shape==='star'&&star)||(shape==='partial'&&star&&x<0)){
        const pos=center+(y*width+x)*3
        b.fill(154,pos,pos+3)
      }
    }
    const pixels=Buffer.from(b)
    assert.equal(restoreSparkle(pixels,width,height,3),shape==='star',shape)
    if(shape!=='star'){
      assert.ok(b.equals(pixels))
      continue
    }
    assert.ok(Math.abs(pixels[center]-100)<5)
    const png=await sharp(b,{raw}).png().toBuffer()
    for(const sync of [true,false]){
      const {data,info}=await sharp(await media.compressPhoto(png,sync)).raw().toBuffer({resolveWithObject:true})
      assert.deepEqual([info.width,info.height],[width,height])
      assert.ok(Math.abs(data[center]-(sync?100:154))<8)
    }
  }
})
