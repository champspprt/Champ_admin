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
    require: name => mocks[name] || native(name), exports, Response, Buffer, crypto, process: {env}, console,
  })
  return exports
}
const row = ['ACS-12', 'https://drive.google.com/file/d/photo/view', '', 'Test', '', 'M', '', '', 'Good', '', '']
const id = 'fbcdf34c-6d68-44bd-92dc-cc868accd022'
const origin = 'https://admin.example.test'
const key = 's'.repeat(64)

function setup() {
  const objects = new Map()
  const state = { admin: false, product: null, images: [], objects }
  const blob = {
    async put(path, bytes, options) {
      assert.equal(options.access, 'private')
      if (path.includes('inbox')) assert.equal(options.ttlDays, 1)
      objects.set(path, bytes)
    },
    async get(path) {
      const data = objects.get(path)
      return data && {stream: new Response(data).body, blob:{size:data.length}}
    },
    async head(path) { return {contentType:'image/webp', size:objects.get(path).length} },
    async del(paths) { for (const path of paths) objects.delete(path) },
  }
  const db = {
    from(table) {
      return {
        eq(k, v) { this[k]=v; return this },
        limit() { return this },
        select() { this.data = state.images; return this },
        insert(data) {
          if (table==='products') state.product = data
          else if (!state.interrupt) state.images = data
          return this
        },
        maybeSingle() {
          if (table==='products') return {data:state.product && {...state.product,product_images:state.images}}
          const match = state.images.find(x => x.r2_key === this.r2_key)
          return {data:match && {products:{status:state.product.status}}}
        },
      }
    },
  }
  const mocks = {
    '@vercel/blob': blob, '@supabase/supabase-js':{createClient:()=>db},
    '@/lib/auth': {getAdminUser:async()=>state.admin},
    '@/lib/supabase/server':{createClient:async()=>db},
  }
  mocks['@/lib/catalog-media']=load('lib/catalog-media.ts',mocks)
  mocks['@/lib/catalog']=load('lib/catalog.ts',mocks)
  const { POST } = load('app/api/catalog-sync/route.ts',mocks)
  const { GET } = load('app/api/catalog-media/[name]/route.ts',mocks)
  const send=(data, bytes, auth=key)=>POST({
    nextUrl:{origin}, headers:new Headers({authorization:'Bearer '+auth,
      ...(bytes ? {'x-acs-photo':JSON.stringify(data)}:{})}),
    json:async()=>data, arrayBuffer:async()=>bytes,
  })
  const view=name=>GET(null,{params:Promise.resolve({name})})
  return {state,send,view,media:mocks['@/lib/catalog-media']}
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
  for(const status of ['draft','reserved','archived','sold']){
    state.product.status=status
    assert.equal((await view(name)).status,404)
  }
  assert.equal((await view('../not-valid')).status,404)
  await media.removeBlobKeys([state.images[0].r2_key, 'old-image.png'])
  assert.equal(state.objects.size,0)
})

test('rejects missing segments, non-photos and incomplete rows before a product insert',async()=>{
  const {send,state,media}=setup()
  assert.equal((await send({upload:id,part:1,size:media.chunk+2},Buffer.alloc(2))).status,502)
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
    SpreadsheetApp:{openById:()=>({getSheetByName:()=>({
      getLastRow:()=>2,getLastColumn:()=>11,getRange:()=>({getValues:()=>[columns,row]}),
    })})},
    UrlFetchApp:{fetch(url,opts){
      assert.equal(url,origin+'/api/catalog-sync')
      assert.equal(opts.headers.Authorization,'Bearer '+key)
      assert.equal(opts.followRedirects,false)
      const action=opts.headers['X-ACS-Photo']?'photo':JSON.parse(opts.payload).action
      seen.push(action)
      if(action==='finish'&&interrupt){interrupt=false;throw Error('lost reply')}
      return {getResponseCode:()=>200,getContentText:()=>JSON.stringify({
        ready:true,price:999,issues:[],photo:id+'.webp',confirmed:action==='finish',
      })}
    }},
  }
  vm.runInNewContext(read('automation/VercelCatalog.gs').replace("ADMIN_ORIGIN = ''","ADMIN_ORIGIN = '"+origin+"'")
    .replace("UPLOAD_ROOT_ID = ''","UPLOAD_ROOT_ID = 'root'").replace("CATALOG_ID = ''","CATALOG_ID = 'catalog'"),env)
  assert.match(env.runCatalog_(true),/Ready 1/)
  assert.deepEqual(seen,['check'])
  assert.match(env.syncCatalog(),/Errors 1/)
  assert.match(env.syncCatalog(),/Drafts saved 1/)
  env.syncCatalog()
  assert.deepEqual(seen,['check','check','photo','finish','check','finish'])
})
