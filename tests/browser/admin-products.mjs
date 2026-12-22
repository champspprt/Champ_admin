// Run from the project root with Playwright and QUEUE_CHROMIUM_PATH or QUEUE_WEBKIT_PATH.
// The real React controls run against synthetic products and a deferred, in-page API.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'

const { chromium, webkit } = createRequire(import.meta.url)('playwright')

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
  })) add(id, readFileSync('node_modules/' + name + '.production.js', 'utf8'))

  js += `
    window.process = { env: {} }
    modules['lucide-react'] = new Proxy({}, { get: () => () => null })
    modules.sonner = { toast: { success: () => {}, error: () => {} } }
    modules['next/navigation'] = { useRouter: () => ({ refresh: () => {} }) }
    modules['next/link'] = { default: 'a' }
    modules['@/components/CatalogImage'] = { default: 'img' }
    modules['@/lib/storefront'] = { storefront: '' }
    window.requests = []
    window.confirm = () => true
    window.fetch = async (url, options) => {
      const data = options.body && JSON.parse(options.body)
      requests.push([url, options.method, data])
      if (options.method === 'PATCH' && (url.endsWith('/bulk') || data.status === 'reserved')) {
        return new Promise(resolve => window.rejectChange = () => resolve({ ok: false }))
      }
      return { ok: true }
    }
  `
  for (const name of ['useProductActions.ts', 'InventoryList.tsx', 'AdminDashboardClient.tsx']) {
    add('./' + name.split('.')[0], ts.transpileModule(readFileSync('components/admin/' + name, 'utf8'), {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText)
  }
  return js + `
    const root = modules['react-dom/client'].createRoot(document.body)
    window.mount = name => root.render(modules.react.createElement(modules['./' + name].default, {
      initialProducts: [
        { id: 'a', title: 'Apple', slug: 'apple', status: 'draft', price: 99 },
        { id: 'b', title: 'Berry', slug: 'berry', status: 'available', price: 199 },
      ],
      waitlist: [], currencySymbol: '₹'
    }))
    mount('InventoryList')
  `
}

async function test(engine, executablePath) {
  const browser = await engine.launch({ executablePath })
  try {
    const page = await browser.newPage()
    page.setDefaultTimeout(30000)
    page.on('pageerror', error => console.error(error))
    await page.addScriptTag({ content: bundle() })
    const apple = page.getByLabel('Status for Apple')
    const berry = page.getByLabel('Status for Berry')
    const all = page.getByLabel('Select all drops')
    const search = page.getByLabel('Search drops')
    const bar = page.locator('[aria-label="Bulk actions"]')

    await page.getByText('Table', { exact: true }).click()
    await page.getByLabel('Select Apple').check()
    await search.fill('berry')
    assert.equal(await all.isChecked(), false)
    assert.equal(await bar.getByText('Delete').isDisabled(), true)
    await all.check()
    await page.getByRole('button', { name: /^draft/i }).click()
    assert.equal(await bar.getByText('Delete').isDisabled(), true)
    await search.fill('')
    await all.check()
    await page.getByRole('button', { name: /^all/i }).click()
    assert.equal(await page.getByLabel('Select Apple').isChecked(), false)

    // A failed bulk request must leave an unrelated successful update intact.
    await page.getByLabel('Select Apple').check()
    await bar.getByText('Available').click()
    assert.equal(await apple.isDisabled(), true)
    assert.equal(await page.getByLabel('Select Apple').isDisabled(), true)
    assert.equal(await page.getByTitle('Delete drop').first().isDisabled(), true)
    await berry.selectOption('sold')
    await page.evaluate(() => window.rejectChange())
    await page.waitForFunction(() => document.querySelector('#tbl-status-a').value === 'draft')
    assert.equal(await berry.inputValue(), 'sold')
    await search.fill('berry')
    await all.check()
    await bar.getByText('Delete').click()
    await berry.waitFor({ state: 'detached' })
    assert.deepEqual(await page.evaluate(() => window.requests), [
      ['/api/admin/products/bulk', 'PATCH', { ids: ['a'], status: 'available' }],
      ['/api/admin/products/b', 'PATCH', { status: 'sold' }],
      ['/api/admin/products/bulk', 'DELETE', { ids: ['b'] }],
    ])

    // Dashboard and grid must block a second write until the first one settles.
    for (const component of ['AdminDashboardClient', 'InventoryList']) {
      await page.evaluate(name => window.mount(name), component)
      await page.locator(component === 'InventoryList' ? '#grid-status-a' : '#dash-status-a').waitFor()
      await apple.selectOption('reserved')
      assert.equal(await apple.isDisabled(), true)
      assert.equal(await berry.isDisabled(), false)
      await page.evaluate(() => window.rejectChange())
      await page.waitForFunction(() => document.querySelector('select').value === 'draft')
      await apple.selectOption('sold')
      assert.equal(await apple.inputValue(), 'sold')
    }
    console.log(engine.name(), 'PASS selection, delete targets, concurrent updates, rollback and retry')
  } finally {
    await browser.close()
  }
}

if (process.env.QUEUE_WEBKIT_PATH) await test(webkit, process.env.QUEUE_WEBKIT_PATH)
if (process.env.QUEUE_CHROMIUM_PATH || !process.env.QUEUE_WEBKIT_PATH) {
  await test(chromium, process.env.QUEUE_CHROMIUM_PATH)
}
