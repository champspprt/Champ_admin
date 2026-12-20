import { test } from 'node:test'
import assert from 'node:assert/strict'
import { syncJob, validFile, prepare } from '../lib/quick-upload/google.ts'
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
  assert.match(prompt, /Never append a duplicate/)
  assert.throws(() => geminiPrompt({}), /Wait for Google sync/)
})
