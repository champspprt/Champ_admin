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
  for (const name of ['google', 'queue', 'transfer', 'relay', 'handoff', 'Capture', 'QuickUpload']) {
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
    const reports = []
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
    await page.exposeFunction('checkProgress', report => reports.push(report))
    await page.evaluate(() => {
      new MutationObserver(() => {
        const bars = [...document.querySelectorAll('[role=progressbar]')]
        if (bars.length) window.checkProgress(bars.map(b => [b.getAttribute('aria-label'), b.getAttribute('aria-valuenow')]))
      }).observe(document.body, { subtree:true, childList:true, attributes:true })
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
    // Even when the phone cannot write to IndexedDB, reconnecting should
    // start the transfer without a tap or a new product ID.
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
      window.dispatchEvent(new Event('offline'))
    })
    await page.getByText('Offline', { exact: true }).waitFor()
    await page.getByText('Next product',{exact:true}).click()
    await page.getByText('Waiting for a connection.', { exact: false }).waitFor()
    assert.equal(actions.filter(a=>a.action === 'reserve').length,0)
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
      window.dispatchEvent(new Event('online'))
    })
    await page.getByText('Lost acknowledgement').waitFor()
    assert.equal(await page.locator('audio').count(), 1)
    assert.equal(await page.getByText('1 / 12').count(), 1)
    // No manual retry. The first response was lost after the data reached Drive.
    await page.getByText('Saved to Drive & Sheets',{exact:false}).waitFor()
    assert.equal(await page.locator('audio').count(),0)
    assert.equal(actions.filter(a=>a.action === 'reserve').length,1)
    assert.equal(new Set(actions.filter(a=>a.code).map(a=>a.code)).size,1)
    assert.ok(reports.some(r => r[0][0] === 'Photo 1' && r[0][1] === '100' && r[1][0] === 'Voice note' && r[1][1] === '100'))
    assert.equal(actions.filter(a=>a.action === 'finish').length,2)
    assert.deepEqual(media,['photo-data','voice-data'])
    console.log(engine.name(), 'PASS offline resume, storage failure, progress, voice/photo bytes, lost reply and automatic single-ID retry')
  } finally {
    server.close()
    await browser.close()
  }
}

const js = bundle()
run(webkit,process.env.QUEUE_WEBKIT_PATH,js)
  .then(()=>run(chromium,process.env.QUEUE_CHROMIUM_PATH,js))
  .catch(error=>{console.error(error);process.exitCode=1})
