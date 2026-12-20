import test from 'node:test'
import assert from 'node:assert/strict'
import { open, seal, lifetime } from '../lib/quick-upload/session.ts'

test('remembered grants require the original admin, app and secret', () => {
  const value = seal('private-token', 'secret', 'admin-origin-client')
  assert.equal(open(value, 'secret', 'admin-origin-client'), 'private-token')
  assert.equal(open(value, 'secret', 'other'), null)
  assert.equal(open(value, 'rotated', 'admin-origin-client'), null)
  assert.equal(open(value.slice(4), 'secret', 'admin-origin-client'), null)
})
test('stored grants expire', (t) => {
  const now = Date.now()
  const value = seal('refresh', 's', 'a')
  t.mock.method(Date, 'now', () => now + (lifetime + 1) * 1000)
  assert.equal(open(value, 's', 'a'), null)
})
