// Run with Playwright from the project root, using the same browsers as quick-upload.cjs.
// Exercise the React form, IndexedDB and relay together. No real network or Google account.
const { chromium, webkit } = require('playwright')
const fs = require('node:fs')
const assert = require('node:assert/strict')
const http = require('node:http')
const ts = require('typescript')

function bundle() {
  let js = 'const modules = {}, require = key => modules[key];'
  function add(name, source) {
    js += '\n;(function(exports){\n' + source + '\n})(modules[' + JSON.stringify(name) + '] = {});'
  }
  for (const [id, name] of Object.entries({
    react: 'react/cjs/react',
    'react/jsx-runtime': 'react/cjs/react-jsx-runtime',
    scheduler: 'scheduler/cjs/scheduler',
    'react-dom': 'react-dom/cjs/react-dom',
    'react-dom/client': 'react-dom/cjs/react-dom-client',
  })) add(id, fs.readFileSync('node_modules/' + name + '.production.js', 'utf8'))
  js += `
    modules['lucide-react'] = new Proxy({}, {get:()=>()=>null})
    modules.sonner = {toast:{success:()=>{},error:()=>{}}}
    modules['./OwnerSettings'] = {default:()=>null}
    modules['next/image'] = {default:'img'}
  `
  for (const name of ['google', 'queue', 'relay', 'handoff', 'Capture', 'QuickUpload']) {
    const component = /^[A-Z]/.test(name)
    const file = component ? 'components/quick-upload/' + name + '.tsx' : 'lib/quick-upload/' + name + '.ts'
    add((component ? './' : '@/lib/quick-upload/') + name, ts.transpileModule(
      fs.readFileSync(file, 'utf8'), {
        compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
      },
    ).outputText)
  }
  return js + `
    modules['react-dom/client'].createRoot(document.body).render(
      modules.react.createElement(modules['./QuickUpload'].default, {
        owner: 'staff', setupIssue: '', settings: null,
      })
    )`
}

async function run(engine, executablePath, js) {
  const browser = await engine.launch({ executablePath, headless: true })
  const server = http.createServer()
  try {
    const page = await browser.newPage()
    page.setDefaultTimeout(60000)
    page.on('pageerror', error => console.error(error))
    const actions = []
    const media = []
    const target = { account: 'owner', root: 'root', sheet: 'sheet' }
    let loseReply = true
    // WebKit omits Blob bodies from intercepted requests. Receive the real bytes locally.
    server.on('request', async (request, response) => {
      if (request.method === 'GET') {
        response.setHeader('Content-Type', 'text/html')
        return response.end('<body></body>')
      }
      const chunks = []
      for await (const part of request) chunks.push(part)
      const body = Buffer.concat(chunks).toString()
      function reply(data, status = 200) {
        response.writeHead(status, { 'Content-Type': 'application/json' })
        response.end(JSON.stringify(data))
      }
      if (request.headers['x-acs-part']) {
        media.push(body)
        return reply({ok:true})
      }
      const data = JSON.parse(body)
      actions.push(data)
      if (data.action === 'status') return reply({target})
      if (data.action === 'reserve') return reply({ids:['folder','picture','sound']})
      if (data.action === 'begin') return reply({tickets:media.length ? [null,null] : ['p','v']})
      if (loseReply) {
        loseReply = false
        return reply({error:'Lost acknowledgement'}, 502)
      }
      return reply({saved:{main:'main',extras:[],audio:'audio',folder:'folder'}})
    })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    await page.goto('http://127.0.0.1:' + server.address().port)
    await page.evaluate(() => {
      const add = IDBObjectStore.prototype.add
      IDBObjectStore.prototype.add = function(...args) {
        if (this.name === 'media') throw new DOMException('Quota', 'QuotaExceededError')
        return add.apply(this,args)
      }
    })
    await page.addScriptTag({content: js})
    await page.getByText('Connected',{exact:true}).waitFor()
    await page.locator('input[aria-label="Choose product photos"]').setInputFiles({
      name:'photo.jpg', mimeType:'image/jpeg', buffer:Buffer.from('photo-data'),
    })
    await page.getByText('1 / 12').waitFor()
    await page.locator('input[aria-label="Choose voice file"]').setInputFiles({
      name:'audio.m4a', mimeType:'audio/mp4', buffer:Buffer.from('voice-data'),
    })
    await page.locator('audio').waitFor()
    await page.getByText('Next product',{exact:true}).click()
    await page.getByText('Lost acknowledgement').waitFor()
    assert.equal(await page.locator('audio').count(), 1)
    assert.equal(await page.getByText('1 / 12').count(), 1)
    await page.getByText('Retry upload',{exact:true}).click()
    await page.getByText('Saved to Drive & Sheets',{exact:false}).waitFor()
    assert.equal(await page.locator('audio').count(),0)
    assert.equal(actions.filter(a=>a.action === 'reserve').length,1)
    assert.equal(new Set(actions.filter(a=>a.code).map(a=>a.code)).size,1)
    assert.deepEqual(media,['photo-data','voice-data'])
    console.log(engine.name(), 'PASS storage failure, voice/photo bytes, lost reply and single-ID retry')
  } finally {
    server.close()
    await browser.close()
  }
}

const js = bundle()
run(webkit,process.env.QUEUE_WEBKIT_PATH,js)
  .then(()=>run(chromium,process.env.QUEUE_CHROMIUM_PATH,js))
  .catch(error=>{console.error(error);process.exitCode=1})
