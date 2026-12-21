import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { columns, draft } from '../lib/catalog.ts'

const source = readFileSync(new URL('../automation/CatalogSync.gs', import.meta.url), 'utf8')
const link = id => 'https://drive.google.com/file/d/' + id + '/view?usp=drivesdk'
const row = ['ACS-1', link('main'), link('extra'), 'Shirt', '', 'M', 'Shirts', 'Acme', 'Good', 'Blue', 'Test']
const brands = [{ id: 'b', name: 'ACME' }]
const categories = [{ id: 'c', name: 'shirts' }]
const toPlain = v => JSON.parse(JSON.stringify(v))

function fixture(items = [row]) {
  const state = { items, log: [], triggers: [], writes: [], journal: {}, products: [], photos: [],
    owner: 'owner@example.test', root: 'root', occupied: false, failure: '', locked: false }
  const credentials = {
    SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SECRET_KEY: 'sb_secret_testonly',
    CATALOG_ID: 'catalog', UPLOAD_ROOT_ID: 'root',
  }
  state.credentials = credentials
  let seq = 0
  const parent = obj => ({ hasNext: () => !!obj, next() { const next = obj; obj = null; return next } })
  const root = { isTrashed: () => false, getId: () => state.root }
  const folder = name => ({ isTrashed: () => false, getName: () => name, getParents: () => parent(root) })
  const sheet = {
    getLastRow: () => state.items.length + 1, getLastColumn: () => columns.length,
    getRange: () => ({ getValues: () => [columns, ...state.items] }),
  }
  const runtime = {
    console: { log: s => state.log.push(s), warn: s => state.log.push(s) },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'owner@example.test' }) },
    LockService: { getScriptLock: () => ({
      tryLock: () => { if (state.occupied || state.locked) return false; state.locked = true; return true },
      releaseLock: () => { state.locked = false },
    }) },
    Utilities: { getUuid: () => 'id' + (++seq) },
    PropertiesService: {
      getScriptProperties: () => ({ getProperty: k => credentials[k] }),
      getUserProperties: () => ({
        getProperties: () => ({...state.journal}), getProperty: k => state.journal[k],
        setProperty(k, v) { state.journal[k] = v },
      }),
    },
    DriveApp: { Access: { PRIVATE: 'private' }, getFileById: id => ({
      isTrashed: () => false, getOwner: () => ({ getEmail: () => state.owner }),
      getEditors: () => [], getSharingAccess: () => 'private',
      getParents: () => parent(folder(state.items.find(r => r[1] === link(id) || r[2] === link(id))?.[0])),
      getMimeType: () => id === 'voice' ? 'audio/mp4' : 'image/png',
      getSize: () => 100, getBlob: () => ({ id }),
    }) },
    SpreadsheetApp: { openById: id => ({
      getSheetByName: name => id === 'catalog' && name === 'Products' ? sheet : null,
    }) },
    ScriptApp: {
      getProjectTriggers: () => state.triggers.slice(),
      deleteTrigger: t => { state.triggers = state.triggers.filter(x => x !== t) },
      newTrigger: name => ({ timeBased: () => ({ everyMinutes: minutes => ({
        create: () => state.triggers.push({ getHandlerFunction: () => name, minutes }),
      }) }) }),
    },
    UrlFetchApp: { fetch(url, opt) {
      const u = new URL(url)
      assert.equal(u.origin, credentials.SUPABASE_URL)
      assert.equal(opt.headers.apikey, 'sb_secret_testonly')
      assert.equal(opt.followRedirects, false)
      let reply = []
      const table = u.pathname.split('/').pop()
      if (opt.method === 'get') {
        if (u.pathname === '/storage/v1/bucket/product-images') reply = {public: !state.privateBucket}
        else if (table === 'products') reply = state.products.filter(p => (u.searchParams.get('slug') || '').includes(p.slug))
        else if (table === 'product_images') reply = state.photos.filter(p => 'eq.' + p.product_id === u.searchParams.get('product_id'))
        else if (table === 'brands') reply = brands
        else if (table === 'categories') reply = categories
        else throw Error('Unexpected GET')
      } else {
        state.writes.push(u.pathname)
        if (table === 'products') state.products.push(JSON.parse(opt.payload))
        else if (table === 'product_images') state.photos.push(...JSON.parse(opt.payload))
        else assert.ok(u.pathname.startsWith('/storage/v1/object/product-images/products/'))
        if (state.failure === table) {
          state.failure = ''
          throw Error('lost response')
        }
      }
      return { getResponseCode: () => 200, getContentText: () => JSON.stringify(reply) }
    } },
  }
  vm.runInNewContext(source, runtime)
  return { state, runtime }
}

test('preview is read only and the row mapper matches the existing manual importer', () => {
  const { runtime, state } = fixture()
  for (const price of ['', '₹1,499.50', 'bad', '0', 399]) {
    const cells = row.slice()
    cells[4] = String(price)
    const expected = draft(cells, brands, categories)
    const actual = runtime.parseDraft_(cells, brands, categories)
    assert.deepEqual(toPlain(actual.product), expected.product)
    assert.deepEqual(toPlain(actual.files), expected.files)
  }
  runtime.previewCatalog()
  assert.deepEqual(state.writes, [])
  assert.deepEqual(state.journal, {})
  assert.match(state.log.join(' '), /999/)
})

test('single trigger, ordered photos, deduplication and no edits to live products', () => {
  const { state, runtime } = fixture()
  runtime.installCatalogSync()
  assert.equal(state.products.length, 1)
  assert.equal(state.products[0].status, 'draft')
  assert.equal(state.products[0].price, 999)
  assert.deepEqual(state.photos.map(x => [x.is_primary, x.sort_order]), [[true, 0], [false, 1]])
  state.products[0].status = 'available'
  runtime.installCatalogSync()
  assert.equal(state.triggers.length, 1)
  assert.equal(state.triggers[0].minutes, 15)
  assert.equal(state.writes.length, 4)
  assert.equal(state.products[0].status, 'available')
  runtime.stopCatalogSync()
  assert.deepEqual(state.triggers, [])
  assert.ok(!JSON.stringify([state.log, state.journal]).includes('sb_secret'))
})

test('resumes the same draft after an ambiguous insert or image write', () => {
  for (const failure of ['products', 'product_images']) {
    const { state, runtime } = fixture()
    state.failure = failure
    runtime.syncCatalog()
    assert.match(state.log.join(' '), /No response/)
    runtime.syncCatalog()
    assert.equal(state.products.length, 1)
    assert.equal(state.photos.length, 2)
    assert.equal(state.writes.length, 4)
    assert.match(state.log.join(' '), /draft confirmed/)
  }
})

test('wrong folders, voice files, missing photos, duplicate IDs and concurrent runs cannot write', () => {
  for (const variant of ['occupied', 'root', 'audio', 'missing', 'repeated', 'existing']) {
    const { state, runtime } = fixture()
    if (variant === 'occupied') state.occupied = true
    if (variant === 'root') state.root = 'unrelated'
    if (variant === 'audio') state.items = [['ACS-1', link('voice')]]
    if (variant === 'missing') state.items = [['ACS-1']]
    if (variant === 'repeated') state.items.push(['acs-1', link('main')])
    if (variant === 'existing') state.products.push({slug:'catalog-acs-1', status:'available'})
    runtime.syncCatalog()
    assert.deepEqual(state.writes, [], variant)
  }
})

test('invalid project URL or wrong sheet owner stops installation before data transfer', () => {
  const { state, runtime } = fixture()
  state.owner = 'other@example.test'
  assert.throws(() => runtime.installCatalogSync(), /private catalog/)
  state.credentials.SUPABASE_URL = 'https://example.supabase.co.evil.test'
  assert.throws(() => runtime.installCatalogSync(), /project URL/)
  assert.equal(state.locked, false)
  assert.deepEqual(state.triggers, [])
  assert.deepEqual(state.writes, [])
})

test('a batch of five cannot starve rows after inaccessible files', () => {
  const { state, runtime } = fixture(Array.from({length: 7}, (_, i) => ['SKU-' + i, link('pic' + i)]))
  state.root = 'unrelated'
  runtime.syncCatalog()
  state.root = 'root'
  runtime.syncCatalog()
  assert.ok(state.products.some(item => item.slug === 'catalog-sku-5'))
  runtime.syncCatalog()
  assert.equal(state.products.length, 7)
})

test('a private or incorrectly configured bucket stops the trigger before any writes', () => {
  const { state, runtime } = fixture()
  state.privateBucket = true
  assert.throws(() => runtime.installCatalogSync(), /public image URLs/)
  assert.deepEqual(state.triggers, [])
  assert.deepEqual(state.writes, [])
})
