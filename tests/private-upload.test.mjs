import { test } from 'node:test'
import assert from 'node:assert/strict'
import { privateSync, productCode } from '../lib/quick-upload/private.ts'

const job = {
  code: 'ACS-TEST-123ABC',
  privateUpload: true,
  photos: [
    new File(['main'], 'a.jpg', { type: 'image/jpeg' }),
    new File(['extra'], 'b.jpg', { type: 'image/jpeg' }),
  ],
  voice: new File(['audio'], 'voice.webm', { type: 'audio/webm;codecs=opus' }),
}

test('private uploads reject pinned Drive items and unsafe product paths', async (t) => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected request'))
  for (const extra of [{ ids: ['id'] }, { target: { sheet: 'sheet' } }]) {
    await assert.rejects(privateSync({ ...job, ...extra }), /assigned to Drive/)
  }
  assert.equal(productCode.test(job.code), true)
  for (const value of ['../private', 'ACS-TEST-123ABC/main', 'ACS-TEST-123ABC?x'])
    assert.equal(productCode.test(value), false)
})

test('private retry sends only missing files and retains no signed URLs', async (t) => {
  const actions = []
  t.mock.method(globalThis, 'fetch', (url, init) => {
    if (init.method === 'PUT') {
      assert.equal(url, 'https://storage.example.test/upload?token=private')
      assert.equal(init.credentials, 'omit')
      assert.equal(init.headers['x-upsert'], 'false')
      assert.equal(init.headers['Content-Type'], 'audio/webm')
      actions.push('voice')
      return Response.json({})
    }
    assert.equal(url, '/api/admin/quick-upload/private')
    const payload = JSON.parse(init.body)
    assert.equal(payload.code, job.code)
    assert.equal(payload.files.length, 3)
    actions.push(payload.action)
    return Response.json(
      payload.action === 'begin'
        ? { urls: [null, null, 'https://storage.example.test/upload?token=private'] }
        : { names: ['main.jpg', 'extra-01.jpg', 'voice.webm'] },
    )
  })
  const receipt = await privateSync(job)
  assert.deepEqual(actions, ['begin', 'voice', 'finish'])
  assert.deepEqual(receipt, {
    folder: '/admin/quick-upload/files?code=' + job.code,
    main: 'main.jpg',
    extras: ['extra-01.jpg'],
    audio: 'voice.webm',
  })
})

test('an incomplete upload never returns a success receipt', async (t) => {
  t.mock.method(globalThis, 'fetch', (url, init) => {
    return JSON.parse(init.body).action === 'begin'
      ? Response.json({ urls: [null, null, null] })
      : Response.json({ error: 'Missing files' }, { status: 503 })
  })
  await assert.rejects(privateSync(job), /Missing files/)
})
