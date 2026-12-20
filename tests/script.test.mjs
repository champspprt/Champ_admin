import { test } from 'node:test'
import assert from 'node:assert/strict'
import fixture from './script-fixture.mjs'
import { scriptSync, chunkSize, uploadName } from '../lib/quick-upload/script.ts'
const target = { account: 'owner@example.test', root: 'root', sheet: 'sheet' }
const files = [
  { type: 'image/jpeg', size: 100 },
  { type: 'image/png', size: 200 },
  { type: 'audio/mp4', size: 20 },
].map((f, i) => ({ ...f, name: uploadName(f.type, i) }))
const job = { code: 'ACS-ABC-012345', ...target, files }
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
  assert.deepEqual(s.send(start).saved, saved)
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
      if (action === 'begin') return Response.json({ tickets: ['test'] })
      return Response.json({ saved: { main: 'OK' } })
    }
    calls.push([JSON.parse(options.headers['X-ACS-Part']).offset, options.body.size])
    return Response.json({ ok: true })
  })
  const saved = await scriptSync(target, media, async (data) => {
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
    scriptSync(target, { ...media, target: { ...target, root: 'different' } }, () => {}),
    /Different upload/,
  )
})
