// Run from the repo root with Playwright and its browsers installed.
// node tests/browser/quick-upload.cjs
const { chromium, webkit } = require('playwright')
const fs = require('node:fs')
const ts = require('typescript')
const source = ts.transpileModule(fs.readFileSync('lib/quick-upload/queue.ts','utf8'), {
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
}).outputText
async function run(name,engine,executablePath) {
 const browser=await engine.launch({executablePath, headless:true})
 try {
  const page=await browser.newPage()
  await page.route('https://queue.test/**',r=>r.fulfill({status:200,contentType:'text/html',body:'<p>test</p>'}))
  await page.goto('https://queue.test/')
  await page.addScriptTag({content:'window.exports={};'+source})
  console.log(name,await page.evaluate(async(name)=>{
    const {openQueue,queued,readJob,enqueue,persist,removeJob}=window.exports
    const check=(ok,msg)=>{if(!ok)throw Error(msg)}
    const req=r=>new Promise((res,rej)=>{r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)})
    const img=new File([new Uint8Array([0,255,48])],'photo.heic',{type:'image/heic',lastModified:5153})
    const audio=new File([new Blob(['voice sample'])],'v.m4a',{type:'audio/mp4'})
    const old=indexedDB.open('acs-capture-staff',1)
    old.onupgradeneeded=()=>old.result.createObjectStore('jobs',{keyPath:'code'})
    const legacy=await req(old)
    const ids=['folder','image','audio']
    const target={root:'root',sheet:'sheet',account:'owner'}
    if (name === 'Chromium') await req(legacy.transaction('jobs','readwrite').objectStore('jobs').put({code:'A',created:1,photos:[img],voice:audio,ids,target}))
    legacy.close()
    let db=await openQueue('staff')
    let writes=0
    for(const key of ['add','put']){
      const orig=IDBObjectStore.prototype[key]
      IDBObjectStore.prototype[key]=function(row,...rest){
        if(row instanceof Blob || row.voice instanceof Blob || row.photos?.some(x=>x instanceof Blob))
          throw Error('Error preparing Blob/File data to be stored in object store')
        if(this.name==='media') writes++
        return orig.call(this,row,...rest)
      }
    }
    if (name === 'WebKit') {
      await enqueue(db,{code:'A',created:1,photos:[img],voice:audio,ids,target})
    }
    check((await queued(db)).length===1,'lost previous queue')
    let current=await readJob(db,'A')
    check(current.photos[0].name===img.name&&current.ids[1]==='image'&&current.photos[0].lastModified===5153,'legacy altered')
    check(await current.voice.text()==='voice sample','voice corrupt')
    check(new Uint8Array(await current.photos[0].arrayBuffer())[1]===255,'corrupt')
    await persist(db,{...current,error:'Retry later'})
    check(writes===2,'wrote legacy bytes again')
    const large=new File([new Uint8Array(4*1024*1024+3)],'photo.jpg',{type:'image/jpeg'})
    await enqueue(db,{code:'B',created:2,photos:[large,img],voice:audio})
    db.close()
    db=await openQueue('staff')
    const retry=await readJob(db,'B')
    check(retry.photos[0].size===large.size&&retry.photos[1].type==='image/heic','new media lost')
    await persist(db,{...retry,target,ids:['f','p','e','v']})
    check(writes===5,'checkpoint rewrote media')
    await persist(db,{code:'B',created:2,saved:{main:'p',extras:['e'],audio:'v',folder:'f'},photos:[],target})
    check((await readJob(db,'B')).saved.main==='p','receipt')
    const count=()=>req(db.transaction('media').objectStore('media').count())
    check(await count()===2,'cleanup')
    check((await readJob(db,'A')).ids[2]==='audio','old job missing')
    await removeJob(db,'A')
    check(await count()===0,'leftover data')
    const remaining = await queued(db)
    check(remaining.length === 1 && remaining[0].saved.main === 'p', 'lost receipt')
    db.close()
    return 'PASS ' + (name === 'WebKit' ? 'v2 File import' : 'old File migration') + ' + photo and audio + 4MB image + reload + retry + atomic cleanup'
  },name))
 } finally {await browser.close()}
}

async function main() {
  await run('WebKit', webkit, process.env.QUEUE_WEBKIT_PATH)
  await run('Chromium', chromium, process.env.QUEUE_CHROMIUM_PATH)
}
main().catch(error => {
  console.error(error)
  process.exitCode = 1
})
