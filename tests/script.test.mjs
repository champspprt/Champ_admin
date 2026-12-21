import { test } from 'node:test'
import assert from 'node:assert/strict'
import fixture from './script-fixture.mjs'
import { relaySync, chunkSize } from '../lib/quick-upload/relay.ts'
import { uploadName } from '../lib/quick-upload/google.ts'
import { scriptConfig, callScript } from '../lib/quick-upload/script.ts'
const target = { account: 'owner@example.test', root: 'root', sheet: 'sheet' }
const files = [
  { type: 'image/jpeg', size: 100 },
  { type: 'image/png', size: 200 },
  { type: 'audio/mp4', size: 20 },
].map((f, i) => ({ ...f, name: uploadName(f.type, i) }))
const job = { code: 'ACS-ABC-012345', ...target, files, ids: ['folder', 'main', 'extra', 'voice'] }
const start = { ...job, action: 'begin' }
const end = { ...job, action: 'finish' }
test('web app rejects unsigned, stale and misdirected writes before creating folders', () => {
  const s = fixture('test')
  assert.equal(s.post('{}').error, 'signature')
  assert.equal(s.send({ ...start, time: 0 }).error, 'signature')
  assert.equal(s.send({ ...start, sheet: 'other' }).error, 'destination')
  assert.equal(s.folders.size, 0)
  assert.deepEqual(s.send({ action: 'status' }).target, target)
})
test('upload retries reuse IDs, skip completed files and preserve reviewed rows', () => {
  const s = fixture('test')
  const { sessions } = s.send(start)
  const ids = sessions.map((url) => new URL(url).searchParams.get('upload_id'))
  s.put(ids[0], 100)
  assert.equal(s.send(end).error, 'missing')
  assert.equal(s.rows.length, 1)
  assert.deepEqual(s.send(start).sessions, [null, ...sessions.slice(1)])
  s.put(ids[1], 200)
  s.put(ids[2], 20)
  const { saved } = s.send(end)
  assert.deepEqual(s.rows[1], [job.code, saved.main, saved.extras[0], saved.audio, 'NEW'])
  s.rows[1][4] = 'REVIEWED'
  assert.deepEqual(s.send(start).sessions, [null, null, null])
  assert.deepEqual(s.send(end).saved, saved)
  assert.equal(s.rows.length, 2)
  assert.equal(s.rows[1][4], 'REVIEWED')
  assert.equal(s.folders.size, 1)
  assert.equal(s.files.size, 3)
})
test('wrong size and incompatible inbox do not append rows', () => {
  const s = fixture('test')
  s.send(start)
  s.put([...s.pending.keys()][0], 1)
  assert.equal(s.send(end).error, 'conflict')
  s.rows[0][1] = 'Edited image'
  assert.equal(s.send(start).error, 'headers')
  assert.equal(s.rows.length, 1)
})
test('pending media without a target is checkpointed and split below Vercel limits', async (t) => {
  const calls = []
  const photo = new File([new Uint8Array(2 * chunkSize + 13)], 'test.jpg', { type: 'image/jpeg' })
  let bound
  const media = { code: job.code, photos: [photo] }
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, '/api/admin/quick-upload')
    assert.ok(bound)
    if (typeof options.body === 'string') {
      const { action } = JSON.parse(options.body)
      if (action === 'reserve') return Response.json({ ids: ['folder', 'main'] })
      if (action === 'begin') return Response.json({ tickets: ['test'] })
      return Response.json({ saved: { main: 'OK' } })
    }
    calls.push([JSON.parse(options.headers['X-ACS-Part']).offset, options.body.size])
    return Response.json({ ok: true })
  })
  const saved = await relaySync(target, media, async (data) => {
    bound = data
  })
  assert.equal(saved.main, 'OK')
  assert.equal(bound.target, target)
  assert.deepEqual(calls, [
    [0, chunkSize],
    [chunkSize, chunkSize],
    [2 * chunkSize, 13],
  ])
  await assert.rejects(
    relaySync(target, { ...media, target: { ...target, root: 'different' } }, () => {}),
    /Different upload/,
  )
})

const url = 'https://script.google.com/macros/s/deployment/exec'
const secret = 'test-only'.repeat(6)
test('script mode needs no OAuth credentials, checks both settings and pins as a pair', () => {
  assert.equal(scriptConfig({}), null)
  const config = { ACS_SCRIPT_URL: url, ACS_SCRIPT_SECRET: secret }
  assert.equal(scriptConfig(config).url, url)
  for (const override of [
    { ACS_SCRIPT_URL: url.replace('/exec', '/dev') },
    { ACS_SCRIPT_URL: 'https://example.com/macros/s/id/exec' },
    { ACS_SCRIPT_SECRET: '' }, { ACS_SCRIPT_URL: '' }, { ACS_UPLOAD_FOLDER_ID: 'folder' },
  ]) assert.ok(scriptConfig({ ...config, ...override }).issue)
})

test('signed requests follow only the one-time Google content redirect and reject bad keys', async t => {
  const s = fixture(secret)
  let location = 'https://script.googleusercontent.com/macros/echo?mock'
  let result
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    if (String(input) === url) {
      assert.equal(options.redirect, 'manual')
      assert.equal(options.body.includes(secret), false)
      result = s.post(options.body)
      return Response.redirect(location, 302)
    }
    assert.equal(new URL(input).origin, 'https://script.googleusercontent.com')
    assert.equal(options.body, undefined)
    return Response.json(result)
  })
  const status = { action: 'status' }
  assert.deepEqual(await callScript(url, secret, status), { target })
  await assert.rejects(callScript(url, 'wrong', status), /ACS_SCRIPT_SECRET/)
  location = 'https://accounts.google.com/login'
  await assert.rejects(callScript(url, secret, status), /Anyone/)
})

test('limited upload owner, normalized phone audio and no changes on ID conflict', () => {
  const s = fixture(secret)
  const { ids } = s.send({ ...start, action: 'reserve' })
  assert.equal(ids.length, 4)
  assert.equal(s.folders.size, 0)
  s.send({ ...start, ids })
  assert.equal(s.send(start).error, 'conflict')
  for (const [i, file] of files.entries()) s.put(ids[i+1], file.size)
  s.files.get(ids[3]).getMimeType = () => 'audio/x-m4a'
  assert.ok(s.send({ ...end, ids }).saved.audio)
  s.root.getSharingAccess = () => 2
  assert.equal(s.send({ action: 'status' }).error, 'private')
  assert.equal(s.rows.length, 2)
})
