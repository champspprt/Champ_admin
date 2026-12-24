import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import vm from 'node:vm'
import ts from 'typescript'
import fixture from './script-fixture.mjs'
import * as google from '../lib/quick-upload/google.ts'
import * as relay from '../lib/quick-upload/relay.ts'
import * as session from '../lib/quick-upload/session.ts'
import * as script from '../lib/quick-upload/script.ts'

const origin = 'https://admin.example.test'
const endpoint = 'https://script.google.com/macros/s/test/exec'
const secret = 'route-test-only'.repeat(4)
const source = readFileSync(new URL('../app/api/admin/quick-upload/route.ts', import.meta.url), 'utf8')
const code = ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS,
  target: ts.ScriptTarget.ES2022}}).outputText
const native = createRequire(import.meta.url)

function setup(t) {
  const s = fixture(secret)
  const env = { ACS_SCRIPT_URL: endpoint, ACS_SCRIPT_SECRET: secret }
  const state = { user: null, puts: 0, dropReceipt: false }
  const mocks = {
    'next/server': {NextResponse: Response},
    '@/lib/auth': {getAdminUser: async () => state.user},
    '@/lib/quick-upload/owner': {ownerStore: assert.fail, SetupError: class extends Error {}},
    '@/lib/quick-upload/config': {uploadConfig: assert.fail},
    '@/lib/quick-upload/google': google,
    '@/lib/quick-upload/session': session,
    '@/lib/quick-upload/relay': relay,
    '@/lib/quick-upload/script': script,
    '@/lib/quick-upload/pipeline': {detectDeviceLabel: () => 'Test', recordPipelineEvent: async () => {}},
  }
  const exports = {}
  const request = async (url, options) => {
    if (url === '/api/admin/quick-upload') {
      const req = new Request(origin + url, options)
      req.nextUrl = new URL(req.url)
      req.headers.set('origin', origin)
      const response = await exports.POST(req)
      const body = await response.clone().text()
      assert.ok(!body.includes(secret) && !body.includes('upload_id='))
      return response
    }
    if (url === endpoint) {
      const result = s.post(options.body)
      if (state.dropReceipt && result.saved) throw Error('Lost confirmation')
      return Response.json(result)
    }
    const drive = new URL(url)
    assert.equal(drive.origin, 'https://www.googleapis.com')
    assert.equal(options.method, 'PUT')
    state.puts++
    s.put(drive.searchParams.get('upload_id'), options.body.byteLength)
    return new Response(null, {status: 200})
  }
  t.mock.method(globalThis, 'fetch', request)
  vm.runInNewContext(code, { exports, process: {env}, URL, AbortSignal, fetch: request,
    require: name => mocks[name] || native(name) })
  return { state, s, env }
}

test('admin-only script relay handles photos, voice and lost Sheet acknowledgement without OAuth', async t => {
  const { state, s, env } = setup(t)
  await assert.rejects(relay.ownerDestination(), /Admin session expired/)
  state.user = {id: 'staff'}
  await assert.rejects(relay.ownerDestination('oauth'), /Apps Script/)
  env.ACS_UPLOAD_FOLDER_ID = 'other'
  env.ACS_UPLOAD_SHEET_ID = 'sheet'
  await assert.rejects(relay.ownerDestination(), /original upload folder/)
  env.ACS_UPLOAD_FOLDER_ID = 'root'
  const dest = await relay.ownerDestination()
  const photo = new File(['jpeg'], 'a.jpg', {type: 'image/jpeg'})
  const voice = new File(['audio'], 'b.m4a', {type: 'audio/mp4'})
  let job = {code: 'ACS-ABC-123456', photos: [photo], voice}
  state.dropReceipt = true
  await assert.rejects(relay.relaySync(dest, job, async item => { job = item }), /Apps Script/)
  assert.equal(s.rows.length, 2)
  assert.ok(job.ids)
  state.dropReceipt = false
  const saved = await relay.relaySync(dest, job, assert.fail)
  assert.deepEqual(s.rows[1], [job.code, saved.main, '', saved.audio, 'NEW'])
  assert.equal(state.puts, 2)
  assert.equal(s.rows.length, 2)

  const next = await relay.relaySync(dest, {code: 'ACS-ABC-123457', photos: [photo]}, async () => {})
  assert.equal(next.audio, '')
  assert.equal(s.rows.length, 3)
  assert.equal(state.puts, 3)
})
