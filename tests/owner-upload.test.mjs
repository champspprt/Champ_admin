import test from 'node:test'
import assert from 'node:assert/strict'
import { existingDestination, beginBatch, finishBatch } from '../lib/quick-upload/google.ts'
import {
  relaySync,
  ownerDestination,
  OwnerUnavailable,
  chunkSize,
} from '../lib/quick-upload/relay.ts'
import { open, seal, lifetime } from '../lib/quick-upload/session.ts'

const target = { account: 'owner@example.test', root: 'folder', sheet: 'sheet' }
const ids = ['product', 'photo', 'audio']
const code = 'ACS-TEST-123ABC'
const headers = ['Product ID', 'Edit Image', 'Extra Images', 'Voice', 'Status']

test('owner grant outlives a browser cookie, while part tickets expire after an hour', (t) => {
  const now = Date.now()
  const secret = 'test-only'
  const saved = seal('refresh', secret, 'owner-origin-client', null)
  const ticket = seal('upload', secret, 'operator-version', 3600)
  assert.equal(open(saved, secret, 'operator-version'), null)
  assert.equal(open(ticket, secret, 'operator-version'), 'upload')
  t.mock.method(Date, 'now', () => now + 3601000)
  assert.equal(open(ticket, secret, 'operator-version'), null)
  Date.now.mock.mockImplementation(() => now + (lifetime + 1) * 1000)
  assert.equal(open(saved, secret, 'owner-origin-client'), 'refresh')
})

test('a missing owner grant leaves the queue local without calling browser Google APIs', async (t) => {
  t.mock.method(globalThis, 'fetch', (url, init) => {
    assert.equal(url, '/api/admin/quick-upload')
    assert.deepEqual(JSON.parse(init.body), { action: 'status' })
    return Response.json({ error: 'Reconnect' }, { status: 503 })
  })
  await assert.rejects(ownerDestination(), OwnerUnavailable)
})

test('a queued item cannot switch owner, folder or spreadsheet', async (t) => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected request'))
  for (const change of [{ account: 'different' }, { root: 'other' }, { sheet: 'other' }]) {
    await assert.rejects(
      relaySync({ ...target, ...change }, { target, ids }, assert.fail),
      /Different upload/,
    )
  }
})

test('owner setup only reads the existing private files and verifies the inbox', async (t) => {
  let header = headers
  t.mock.method(globalThis, 'fetch', (url, init) => {
    assert.equal(init.method, undefined)
    const path = decodeURIComponent(new URL(url).pathname)
    if (path.endsWith('/about')) return Response.json({ user: { emailAddress: target.account } })
    if (path.endsWith('/folder') || path.endsWith('/sheet'))
      return Response.json({
        ownedByMe: true,
        shared: false,
        mimeType:
          'application/vnd.google-apps.' + (path.endsWith('/folder') ? 'folder' : 'spreadsheet'),
      })
    assert.equal(path, "/v4/spreadsheets/sheet/values/'ACS Uploads'!A1:E1")
    return Response.json({ values: [header] })
  })
  assert.deepEqual(await existingDestination('token', 'folder', 'sheet'), target)
  header = ['Product ID', 'Name']
  await assert.rejects(existingDestination('token', 'folder', 'sheet'), /headers/)
})

test('relay checkpoints IDs before sending bytes and reuses them after interruption', async (t) => {
  const photos = [new File([new Uint8Array(chunkSize + 10)], 'large.jpg', { type: 'image/jpeg' })]
  const voice = new File(['audio'], 'voice.webm', { type: 'audio/webm;codecs=opus' })
  let job = { code, photos, voice }
  const actions = []
  const saved = { main: 'main', extras: [], audio: 'audio', folder: 'folder' }
  let first = true
  t.mock.method(globalThis, 'fetch', (url, init) => {
    assert.equal(url, '/api/admin/quick-upload')
    if (init.headers['X-ACS-Part']) {
      const { ticket, offset } = JSON.parse(init.headers['X-ACS-Part'])
      actions.push([ticket, offset, init.body.size])
      if (ticket === 'voice' && first) {
        first = false
        return Response.json({ error: 'Interrupted' }, { status: 502 })
      }
      return Response.json({ ok: true })
    }
    const body = JSON.parse(init.body)
    actions.push(body.action)
    assert.equal(body.sheet, target.sheet)
    assert.equal(body.files[1].type, 'audio/webm')
    if (body.action === 'reserve') return Response.json({ ids })
    assert.deepEqual(job.ids, ids)
    assert.deepEqual(body.ids, ids)
    if (body.action === 'begin')
      return Response.json({ tickets: [first ? 'photo' : null, 'voice'] })
    return Response.json({ saved })
  })
  await assert.rejects(
    relaySync(target, job, async (next) => {
      job = next
    }),
    /Interrupted/,
  )
  assert.deepEqual(job.target, target)
  assert.deepEqual(await relaySync(target, job, assert.fail), saved)
  assert.deepEqual(actions, [
    'reserve',
    'begin',
    ['photo', 0, chunkSize],
    ['photo', chunkSize, 10],
    ['voice', 0, 5],
    'begin',
    ['voice', 0, 5],
    'finish',
  ])
})

test('a lost confirmation reuses Drive files and preserves a reviewed row', async (t) => {
  const batch = {
    ids,
    code,
    files: [
      { type: 'image/jpeg', size: 3 },
      { type: 'audio/mp4', size: 4 },
    ],
  }
  const folder = {
    id: 'product',
    name: code,
    mimeType: 'application/vnd.google-apps.folder',
    parents: ['folder'],
  }
  const photo = { name: 'main.jpg', mimeType: 'image/jpeg', parents: ['product'], size: '3' }
  const audio = { name: 'voice.m4a', mimeType: 'audio/mp4', parents: ['product'], size: '4' }
  const files = { product: folder, photo }
  const rows = [headers]
  t.mock.method(globalThis, 'fetch', (url, init) => {
    const path = decodeURIComponent(new URL(url).pathname)
    if (path === '/drive/v3/files') return Response.json({}, { status: 409 })
    if (path.startsWith('/drive/v3/files/')) {
      const file = files[path.split('/').pop()]
      return file
        ? Response.json({ ...file, ownedByMe: true, shared: false })
        : Response.json({}, { status: 404 })
    }
    if (path.endsWith(':append')) {
      rows.push(JSON.parse(init.body).values[0])
      throw Error('Lost confirmation')
    }
    if (path.endsWith('A:A')) return Response.json({ values: rows.map((r) => [r[0]]) })
    if (path.endsWith('A1:E1')) return Response.json({ values: [headers] })
    assert.ok(path.endsWith('A2:E2'))
    return Response.json({ values: [rows[1]] })
  })
  await assert.rejects(finishBatch('token', target, batch), /Missing media/)
  assert.equal(rows.length, 1)
  files.audio = audio
  assert.deepEqual(await beginBatch('token', target, batch), [null, null])
  await assert.rejects(finishBatch('token', target, batch), /Drive files verified/)
  rows[1][4] = 'REVIEWED'
  const saved = await finishBatch('token', target, batch)
  assert.equal(rows.length, 2)
  assert.deepEqual(rows[1], [code, saved.main, '', saved.audio, 'REVIEWED'])
  rows[1][4] = ''
  await assert.rejects(finishBatch('token', target, batch), /ACS Uploads row/)
  rows[1][4] = 'REVIEWED'
  rows.push([...rows[1]])
  await assert.rejects(finishBatch('token', target, batch), /ACS Uploads row/)
  rows.pop()
  photo.parents = ['other']
  await assert.rejects(finishBatch('token', target, batch), /conflict/)
})
