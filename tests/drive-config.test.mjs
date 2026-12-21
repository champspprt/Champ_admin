import assert from 'node:assert/strict'
import test from 'node:test'
import { uploadConfig } from '../lib/quick-upload/config.ts'
import { beginBatch, finishBatch, checkDestination } from '../lib/quick-upload/google.ts'

const single = {
  ADMIN_EMAIL: ' Me@example.org ',
  GOOGLE_CLIENT_ID: 'test',
  GOOGLE_CLIENT_SECRET: 'secret',
  SUPABASE_SERVICE_ROLE_KEY: 'role',
}
test('a single admin can manage Drive without duplicating the email in production', () => {
  assert.deepEqual(uploadConfig(single), { owner: 'me@example.org', deviceOnly: false, issue: '' })
  assert.equal(
    uploadConfig({
      ...single,
      ADMIN_EMAIL: ' me@example.org, Me@example.org ,',
      ACS_UPLOAD_OWNER_EMAIL: ' ',
    }).owner,
    'me@example.org',
  )
  assert.equal(uploadConfig({ ...single, SUPABASE_SERVICE_ROLE_KEY: '' }).deviceOnly, true)
})
test('multi-admin uploads require a designated, allowed owner and shared storage', () => {
  const multi = { ...single, ADMIN_EMAIL: 'me@example.org,staff@example.org' }
  assert.equal(uploadConfig(multi).owner, undefined)
  assert.match(uploadConfig(multi).issue, /ACS_UPLOAD_OWNER_EMAIL/)
  assert.equal(
    uploadConfig({ ...multi, ACS_UPLOAD_OWNER_EMAIL: 'other@example.org' }).owner,
    undefined,
  )
  const explicit = { ...multi, ACS_UPLOAD_OWNER_EMAIL: ' STAFF@example.org ' }
  assert.equal(uploadConfig(explicit).owner, 'staff@example.org')
  assert.match(uploadConfig({ ...explicit, SUPABASE_SERVICE_ROLE_KEY: '' }).issue, /SERVICE_ROLE/)
  assert.equal(
    uploadConfig({ ...single, ACS_UPLOAD_OWNER_EMAIL: 'other@example.org' }).owner,
    undefined,
  )
})
test('an invalid configuration identifies the setting without exposing its value', () => {
  for (const field of ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET']) {
    const result = uploadConfig({ ...single, [field]: '' })
    assert.ok(result.issue.includes(field))
    assert.equal(result.issue.includes('secret'), false)
  }
  assert.match(uploadConfig({ ...single, ACS_UPLOAD_SHEET_ID: 'file' }).issue, /together/)
  assert.match(
    uploadConfig({
      ...single,
      ACS_UPLOAD_SHEET_ID: 'https://example.org',
      ACS_UPLOAD_FOLDER_ID: 'root',
    }).issue,
    /without URLs/,
  )
})
const target = { sheet: 'sheet', root: 'root', account: 'drive@example.org' }
const headers = ['Product ID', 'Edit Image', 'Extra Images', 'Voice', 'Status']
test('destination failures identify a missing folder or inaccessible sheet', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', () => Response.json({}, { status: 404 }))
  await assert.rejects(checkDestination('token', target), /folder/)
  fetch.mock.mockImplementation((url) =>
    url.includes('/values/')
      ? Response.json({}, { status: 403 })
      : Response.json({
          ownedByMe: true,
          shared: false,
          mimeType:
            'application/vnd.google-apps.' + (url.includes('/root?') ? 'folder' : 'spreadsheet'),
        }),
  )
  await assert.rejects(checkDestination('token', target), /Sheets access denied/)
})
test('resume a photo-only partial upload by sending only the iPhone voice and confirming both links', async (t) => {
  const batch = {
    ids: ['folder', 'photo', 'audio'],
    code: 'ACS-TEST-123456',
    files: [
      { type: 'image/jpeg', size: 12 },
      { type: 'audio/x-m4a', size: 24 },
    ],
  }
  const rows = [headers]
  const files = {
    folder: { name: batch.code, mimeType: 'application/vnd.google-apps.folder', parents: ['root'] },
    photo: { name: 'main.jpg', mimeType: 'image/jpeg', size: '12', parents: ['folder'] },
  }
  const sent = []
  const session = 'https://www.googleapis.com/upload/drive/v3/files?upload_id=audio'
  t.mock.method(globalThis, 'fetch', (url, init) => {
    const path = decodeURIComponent(new URL(url).pathname)
    if (path.startsWith('/drive/v3/files/')) {
      const f = files[path.split('/').pop()]
      return f
        ? Response.json({ ...f, ownedByMe: true, shared: false })
        : Response.json({}, { status: 404 })
    }
    if (path === '/upload/drive/v3/files') {
      sent.push(JSON.parse(init.body).name)
      return new Response(null, { headers: { location: session } })
    }
    if (path.endsWith('A1:E1')) return Response.json({ values: [headers] })
    if (path.endsWith('A:A')) return Response.json({ values: rows.map((r) => [r[0]]) })
    if (path.endsWith(':append')) {
      rows.push(JSON.parse(init.body).values[0])
      return Response.json({})
    }
    assert.ok(path.endsWith('A2:E2'))
    return Response.json({ values: [rows[1]] })
  })
  assert.deepEqual(await beginBatch('token', target, batch), [null, session])
  assert.deepEqual(sent, ['voice.m4a'])
  await assert.rejects(finishBatch('token', target, batch), /Missing media/)
  assert.equal(rows.length, 1)
  files.audio = { name: 'voice.m4a', mimeType: 'audio/mp4', size: '24', parents: ['folder'] }
  const saved = await finishBatch('token', target, batch)
  await finishBatch('token', target, batch)
  assert.deepEqual(rows, [headers, [batch.code, saved.main, '', saved.audio, 'NEW']])
})
