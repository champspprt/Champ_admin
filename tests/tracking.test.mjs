import { test } from 'node:test'
import assert from 'node:assert/strict'
import { track } from '../lib/quick-upload/tracking.ts'
import { transferWithRetry, delays } from '../lib/quick-upload/transfer.ts'
import { relaySync, Interrupted } from '../lib/quick-upload/relay.ts'
import fixture from './script-fixture.mjs'

const code = 'ACS-MXXJ22XR-28D878'
const upload = { code, photos: 2, voice: true, status: 'NEW' }
const item = { code, cover: true, title: 'Shirt' }
const product = { id: 'one', slug: 'catalog-' + code.toLowerCase(), title: 'Shirt', status: 'draft' }
const job = { code, photos: [new File(['abc'], 'a.jpg', { type: 'image/jpeg' })], created: 123 }
const saved = { ...job, saved: { main: 'photo', extras: [], audio: '', folder: 'folder' } }
const snapshot = { sheet: 'sheet', uploads: [upload], catalog: [], products: [] }

test('one ID from queued upload to published listing, without inventing a review', () => {
  const stage = (changes, records = [saved]) => {
    const result = track({ ...snapshot, ...changes }, records)
    assert.equal(result.length, 1)
    return result[0].stage
  }
  assert.equal(stage({ uploads: [] }, [job]), 'queued')
  assert.equal(stage({ uploads: null }), 'uploaded')
  assert.equal(stage({}), 'new')
  assert.equal(stage({ uploads: [{ ...upload, status: 'PROCESSING' }] }), 'processing')
  assert.equal(stage({ uploads: [{ ...upload, status: 'PROCESSED' }] }), 'reviewed')
  assert.equal(stage({ uploads: [{ ...upload, status: 'REVIEWED' }] }), 'reviewed')
  assert.equal(stage({ catalog: [item] }), 'catalog')
  for (const status of ['draft', 'available', 'reserved', 'sold', 'archived']) {
    assert.equal(stage({ products: [{ ...product, status }], catalog: [item] }), status)
  }
  assert.equal(stage({ uploads: null, products: [product] }, []), 'draft')
})

test('missing rows, duplicates and partial catalogs surface as attention items', () => {
  assert.equal(track({ ...snapshot, uploads: [] }, [saved])[0].stage, 'issue')
  assert.equal(track({ ...snapshot, uploads: [upload, upload] }, [saved])[0].stage, 'issue')
  assert.equal(track({ ...snapshot, catalog: [item, item] }, [])[0].stage, 'issue')
  assert.equal(track({ ...snapshot, catalog: [{ ...item, cover: false }] }, [])[0].stage, 'issue')
  assert.equal(track(snapshot, [{ ...job, error: 'Local file missing' }])[0].stage, 'issue')
  assert.equal(track(snapshot, [{ ...saved, target: { sheet: 'other' } }])[0].stage, 'issue')
  const separate = { ...product, slug: 'catalog-different-id' }
  assert.equal(track({ ...snapshot, catalog: [item], products: [separate] }, []).length, 2)
})

test('signed tracking reads only the configured private sheets without writing or returning file links', () => {
  const s = fixture('secret')
  s.rows.push([code, 'photo', 'extra', 'voice', 'NEW'], ['other', 'photo', '', '', 'REVIEWED'])
  const before = JSON.stringify(s.rows)
  const request = { action: 'tracking', sheet: 'arbitrary', catalog: 'arbitrary' }
  assert.equal(s.post('{}').error, 'signature')
  assert.equal(s.send({ ...request, time: 0 }).error, 'signature')
  const response = s.send(request)
  assert.equal(response.target.sheet, 'sheet')
  assert.deepEqual(response.uploads, [upload, { code: 'other', photos: 1, voice: false, status: 'REVIEWED' }])
  assert.equal(response.catalog, null)
  s.props.ACS_CATALOG_SHEET_ID = 'catalog'
  const open = s.services.SpreadsheetApp.openById
  const sheet = {
    getLastColumn: () => 3, getLastRow: () => 2,
    getRange: () => ({ getValues: () => [
      ['Product Name', 'Main Image (Edited)', 'Product ID'], ['Shirt', 'private-url', code],
    ] }),
  }
  s.services.SpreadsheetApp.openById = id => id === 'catalog' ? { getSheetByName: () => sheet } : open(id)
  assert.deepEqual(s.send(request).catalog, [item])
  const get = s.services.DriveApp.getFileById
  s.services.DriveApp.getFileById = id => id === 'catalog' ? { ...get(id), getViewers: () => ['other'] } : get(id)
  assert.equal(s.send(request).catalogError, true)
  assert.equal(s.send(request).uploads.length, 2)
  assert.equal(JSON.stringify(s.rows), before)
  assert.equal(s.files.size + s.folders.size, 0)
})

test('bounded retries use the saved IDs, pause offline, support cancel and skip permanent failures', async t => {
  const events = new EventTarget()
  const browser = Object.assign(events, { setTimeout, clearTimeout })
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const originalNetwork = Object.getOwnPropertyDescriptor(navigator, 'onLine')
  Object.defineProperty(globalThis, 'window', { configurable: true, value: browser })
  Object.defineProperty(navigator, 'onLine', { configurable: true, writable: true, value: false })
  t.after(() => {
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow)
    else delete globalThis.window
    if (originalNetwork) Object.defineProperty(navigator, 'onLine', originalNetwork)
    else delete navigator.onLine
  })
  let attempts = 0
  const controller = new AbortController()
  const send = async (current, save) => {
    attempts++
    if (attempts === 1) await save({ ...current, ids: ['folder', 'main'] })
    else assert.deepEqual(current.ids, ['folder', 'main'])
    throw new Interrupted('No reply')
  }
  const retryable = error => error instanceof Interrupted
  const run = transferWithRetry(job, send, async () => {}, state => {
    if (!state.retry) return
    state.retry.now()
    if (!navigator.onLine) {
      assert.equal(attempts, 1)
      navigator.onLine = true
      browser.dispatchEvent(new Event('online'))
    }
  }, retryable, controller.signal)
  await assert.rejects(run, /No reply/)
  assert.equal(attempts, 1 + delays.length)
  await assert.rejects(transferWithRetry(job, async () => { throw Error('Invalid destination') },
    assert.fail, state => assert.ok(!state.retry), retryable, controller.signal), /Invalid destination/)
  attempts = 0
  await assert.rejects(transferWithRetry(job, send, async () => {}, state => {
    if (state.retry) controller.abort()
  }, retryable, controller.signal), { name: 'AbortError' })
  assert.equal(attempts, 1)
})

test('auth and explicit configuration failures are never automatically replayed', async t => {
  const target = { account: 'admin', root: 'root', sheet: 'sheet' }
  for (const [status, retryable, expected] of [[403, undefined, false], [502, false, false], [429, undefined, true]]) {
    const mock = t.mock.method(globalThis, 'fetch', async () =>
      Response.json({ error: 'Unavailable', retryable }, { status }))
    await assert.rejects(relaySync(target, { ...job, target }, assert.fail), error =>
      (error instanceof Interrupted) === expected)
    mock.mock.restore()
  }
})
