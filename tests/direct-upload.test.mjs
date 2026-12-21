import assert from 'node:assert/strict'
import test from 'node:test'
import { directDestination, syncJob } from '../lib/quick-upload/google.ts'
import { ownerDestination, OwnerUnavailable } from '../lib/quick-upload/relay.ts'

const target = { root: 'folder', sheet: 'sheet', account: 'owner@example.test' }
const code = 'ACS-TEST-123456'
const photo = new File(['photo'], 'main.jpg', { type: 'image/jpeg' })
const voice = new File(['voice'], 'note.m4a', { type: 'audio/x-m4a' })
const job = { code, photos: [photo], voice, ids: ['product', 'main', 'voice'], target }
const columns = ['Product ID', 'Edit Image', 'Extra Images', 'Voice', 'Status']
const folder = 'application/vnd.google-apps.folder'
const spreadsheet = 'application/vnd.google-apps.spreadsheet'

test('a lost status response is retried once, a one-use sign-in code is never replayed', async (t) => {
  const calls = []
  t.mock.method(globalThis, 'fetch', (_, init) => {
    calls.push(JSON.parse(init.body).action)
    if (calls.length === 2) return Response.json({ target })
    throw TypeError('Load failed')
  })
  assert.deepEqual(await ownerDestination(), target)
  await assert.rejects(ownerDestination('once'), /No reply from ACS Admin/)
  await assert.rejects(ownerDestination(), OwnerUnavailable)
  assert.deepEqual(calls, ['status', 'status', 'connect', 'status', 'status'])
})

test('direct recovery never guesses a new destination or writes to the wrong account', async (t) => {
  let account = target.account
  t.mock.method(globalThis, 'fetch', (raw, init) => {
    assert.equal(init.method, undefined)
    const path = decodeURIComponent(new URL(raw).pathname)
    if (path.endsWith('/about')) return Response.json({ user: { emailAddress: account } })
    if (path.endsWith('/folder') || path.endsWith('/sheet'))
      return Response.json({ ownedByMe: true, mimeType: path.endsWith('/sheet') ? spreadsheet : folder })
    assert.ok(path.endsWith('A1:E1'))
    return Response.json({ values: [columns] })
  })
  assert.deepEqual(await directDestination('token', {}, [job]), target)
  await assert.rejects(directDestination('token', target, [job, {
    ...job, target: { ...target, sheet: 'other' },
  }]), /original Google account/)
  account = 'wrong@example.test'
  await assert.rejects(directDestination('token', target, [job]), /original Google account/)
  await assert.rejects(syncJob('token', target, { ...job, target: undefined }, assert.fail), /destination/)
})

test('direct mode reuses the photo, sends the iPhone voice once and recovers a lost sheet response', async (t) => {
  const stored = {
    folder: { mimeType: folder }, sheet: { mimeType: spreadsheet },
    product: { name: code, mimeType: folder, parents: ['folder'] },
    main: { name: 'main.jpg', mimeType: 'image/jpeg', size: '5', parents: ['product'] },
  }
  const rows = [columns]
  const writes = []
  t.mock.method(globalThis, 'fetch', async (raw, init) => {
    const url = new URL(raw)
    const path = decodeURIComponent(url.pathname)
    assert.equal(init.headers.Authorization, 'Bearer temporary')
    assert.ok(['www.googleapis.com', 'sheets.googleapis.com'].includes(url.hostname))
    if (init.method) writes.push(path)
    if (path.startsWith('/drive/v3/files/')) {
      const file = stored[path.split('/').pop()]
      return file ? Response.json({ ...file, ownedByMe: true }) : Response.json({}, { status: 404 })
    }
    if (path === '/upload/drive/v3/files') {
      assert.equal(url.searchParams.get('uploadType'), 'multipart')
      const boundary = init.headers['Content-Type'].split('boundary=')[1]
      const parts = (await init.body.text()).split('--' + boundary)
      const meta = JSON.parse(parts[1].split('\r\n\r\n')[1])
      assert.equal(meta.id, 'voice')
      assert.equal(meta.name, 'voice.m4a')
      assert.equal(parts[2], '\r\nContent-Type: audio/x-m4a\r\n\r\nvoice\r\n')
      stored.voice = { ...meta, mimeType: 'audio/mp4', size: '5' }
      return Response.json({})
    }
    if (path.endsWith('A1:E1')) return Response.json({ values: [columns] })
    if (path.endsWith('A:A')) return Response.json({ values: rows.map(r => [r[0]]) })
    if (path.endsWith(':append')) {
      rows.push(JSON.parse(init.body).values[0])
      throw TypeError('Load failed')
    }
    assert.ok(path.endsWith('A2:E2'))
    return Response.json({ values: [rows[1]] })
  })
  await assert.rejects(syncJob('temporary', target, job, assert.fail), /Drive files verified/)
  const receipt = await syncJob('temporary', target, job, assert.fail)
  assert.equal(writes.length, 2)
  assert.equal(rows.length, 2)
  assert.deepEqual(rows[1], [code, receipt.main, '', receipt.audio, 'NEW'])
  assert.ok(receipt.audio.endsWith('/voice/view'))
  assert.ok(receipt.main.endsWith('/main/view'))
})
