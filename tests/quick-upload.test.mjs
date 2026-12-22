import { test } from 'node:test'
import assert from 'node:assert/strict'
import { syncJob, validFile, prepare, restoreDestination, destinationKey, MissingDestination } from '../lib/quick-upload/google.ts'
import { geminiPrompt } from '../lib/quick-upload/handoff.ts'

const account = 'admin@example.org'
const destination = { account, root: 'root', sheet: 'sheet' }
const sample = new File(['photo'], 'test.jpg', { type: 'image/jpeg' })

test('third-party accounts cannot pick up an interrupted upload', async (t) => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected network request'))
  const job = { target: destination, photos: [sample] }
  await assert.rejects(syncJob('test', { ...destination, account: 'other@example.org' }, job),
    /Reconnect the original/)
})

test('a shared folder stops setup before any writes', async (t) => {
  t.mock.method(globalThis, 'fetch', (url, options) => {
    assert.equal(options.method, undefined)
    return Response.json({ shared: true, ownedByMe: true, mimeType: 'application/vnd.google-apps.folder' })
  })
  await assert.rejects(prepare('test', account, 'shared-folder', 'sheet'), /unshared/)
})

test('only matching nonempty media can enter the queue', () => {
  assert.equal(validFile(sample, 'image'), true)
  assert.equal(validFile(sample, 'audio'), false)
  assert.equal(validFile(new File([], 'test.wav', { type: 'audio/wav' }), 'audio'), false)
  assert.equal(validFile(new File(['sound'], 'voice.m4a', { type: 'audio/mp4' }), 'audio'), true)
})

test('Gemini handoff matches the product ID, private media and existing Sheet', () => {
  const saved = {main:'main-url', extras:['one-url','two-url'], audio:'note-url', folder:'folder-url'}
  const job = {code:'ACS-123', target:destination, saved}
  const prompt = geminiPrompt(job)
  for (const ref of ['ACS-123','main-url','one-url','two-url','note-url','folder-url','/d/sheet/edit']) {
    assert.ok(prompt.includes(ref))
  }
  assert.match(prompt, /WAIT/)
  assert.match(prompt, /ACS Product Catalog → Products/)
  assert.match(prompt, /PENDING to READY in a separate final catalog write/)
  assert.match(prompt, /PROCESSED/)
  assert.doesNotMatch(prompt, /ACS Details/)
  assert.match(prompt, /only Status .* in ACS Uploads/)
  assert.match(prompt, /Never append a duplicate/)
  assert.throws(() => geminiPrompt({}), /Wait for Google sync/)
})

const uploads = ['Product ID', 'Edit Image', 'Extra Images', 'Voice', 'Status']
const details = ['Product ID', 'Edited Image', 'Name', 'Price INR', 'Size', 'Condition', 'Notes']

function mockSheets(t, headers = {}) {
  const changes = []
  t.mock.method(globalThis, 'fetch', (raw, options) => {
    const url = new URL(raw)
    const path = decodeURIComponent(url.pathname)
    const file = path.split('/').pop()
    if (path.startsWith('/drive/v3/files/')) {
      const suffix = file === 'root' ? 'folder' : 'spreadsheet'
      return Response.json({ id: file, ownedByMe: true, mimeType: 'application/vnd.google-apps.' + suffix })
    }
    if (options.method) {
      changes.push({ method: options.method, path, ...JSON.parse(options.body) })
      return Response.json({})
    }
    if (path.endsWith('/spreadsheets/sheet')) {
      return Response.json({ sheets: Object.keys(headers).map((title, sheetId) => ({
        properties: { title, sheetId },
      })) })
    }
    const title = file.split("'")[1]
    assert.ok(title in headers)
    return Response.json({ values: headers[title] ? [headers[title]] : [] })
  })
  return changes
}

test('setup creates a five-column inbox and an independent review tab', async (t) => {
  const changes = mockSheets(t)
  await prepare('test', account, 'root', 'sheet')
  const [tabs, inbox, review] = changes
  assert.deepEqual(tabs.requests.map(r => r.addSheet.properties.gridProperties.columnCount), [5, 7])
  assert.ok(inbox.path.endsWith("'ACS Uploads'!A1:E1"))
  assert.deepEqual(inbox.values, [uploads])
  assert.ok(review.path.endsWith("'ACS Details'!A1:G1"))
  assert.deepEqual(review.values, [details])
  assert.equal(changes.length, 3)
})

test('valid existing tabs are left intact', async (t) => {
  const changes = mockSheets(t, {'ACS Uploads':uploads, 'ACS Details':details})
  await prepare('test', account, 'root', 'sheet')
  assert.deepEqual(changes, [])
})

test('only the known legacy extra columns are hidden and no cells are deleted', async (t) => {
  const legacy = [...uploads, 'Folder', 'Created At', ...details.slice(1)]
  const changes = mockSheets(t, {'ACS Uploads':legacy, 'ACS Details':details})
  await prepare('test', account, 'root', 'sheet')
  assert.equal(changes.length, 1)
  assert.deepEqual(changes[0].requests, [{updateDimensionProperties: {
    range: {sheetId:0,dimension:'COLUMNS',startIndex:5,endIndex:13},
    properties:{hiddenByUser:true}, fields:'hiddenByUser',
  }}])
})

test('incompatible details tab prevents partial setup and preserves existing data', async (t) => {
  const changes = mockSheets(t, {'ACS Details':['Unrelated data']})
  await assert.rejects(prepare('test', account, 'root', 'sheet'), /ACS Details/)
  assert.deepEqual(changes, [])
})

test('reconnect remembers both IDs and isolates admin and Google accounts', () => {
  const key = destinationKey('admin', account)
  const store = { getItem: k => k === key ? JSON.stringify(destination) : null }
  assert.deepEqual(restoreDestination('admin', account, [], store), destination)
  assert.equal(restoreDestination('other', account, [], store), undefined)
  assert.equal(restoreDestination('admin', 'different@example.org', [], store), undefined)
})

test('legacy queue recovers a pending destination before a newer receipt', () => {
  const jobs = [{target: destination}, {target: {...destination, sheet: 'other'}, saved: {}}]
  const store = { getItem: () => null }
  assert.deepEqual(restoreDestination('admin', account, jobs, store), destination)
  assert.equal(restoreDestination('admin', account, jobs.slice(1), store).sheet, 'other')
})

test('a missing folder or sheet never triggers automatic creation', async t => {
  t.mock.method(globalThis, 'fetch', (raw, options) => {
    assert.equal(options.method, undefined)
    if (raw.includes('/files/root?')) return Response.json({ownedByMe:true, mimeType:'application/vnd.google-apps.folder'})
    return Response.json({files:[]})
  })
  await assert.rejects(prepare('test', account), MissingDestination)
  await assert.rejects(prepare('test', account, 'root'), MissingDestination)
})

test('lost access to a saved sheet does not search for or create a replacement', async t => {
  t.mock.method(globalThis, 'fetch', (raw, options) => {
    assert.equal(options.method, undefined)
    if (raw.includes('/files/root?')) return Response.json({ownedByMe:true, mimeType:'application/vnd.google-apps.folder'})
    assert.ok(raw.includes('/files/sheet?'))
    return Response.json({}, {status:404})
  })
  await assert.rejects(prepare('test', account, 'root', 'sheet'), {status:404})
})
