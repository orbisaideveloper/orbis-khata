import test from 'node:test'
import assert from 'node:assert/strict'
import { probeBulkMetadata } from './probe.mjs'

const config = { bucket: 'pubsite_prod_12345678', token: 'synthetic-token', reviewed: 'true' }
const run = (body, status = 403) => probeBulkMetadata({
  ...config, request: async () => new Response(body, { status }),
})

test('reads only the fixed object metadata with one GET, no media or redirects', async () => {
  let count = 0
  const result = await probeBulkMetadata({
    ...config, request: async (uri, options) => {
      count++
      const url = new URL(uri)
      assert.equal(url.origin, 'https://storage.googleapis.com')
      assert.equal(decodeURIComponent(url.pathname),
        '/storage/v1/b/pubsite_prod_12345678/o/stats/store_performance/store_performance_com.orbisaideveloper.khata_202611_country.csv')
      assert.equal(url.search, '?fields=size')
      assert.equal(options.method, 'GET')
      assert.equal(options.redirect, 'error')
      assert.equal(options.headers.authorization, 'Bearer synthetic-token')
      assert.ok(options.signal instanceof AbortSignal)
      return new Response('{"size":"123"}')
    },
  })
  assert.equal(count, 1)
  assert.deepEqual(result, { status: 200, reason: 'OBJECT_METADATA_OK' })
})

test('fails closed without reviewed WIF, an approved bucket format, or a token', async () => {
  for (const overrides of [{ reviewed: 'false' }, { bucket: 'attacker.invalid' }, { token: '' }]) {
    let called = false
    const result = await probeBulkMetadata({ ...config, ...overrides, request: async () => { called = true } })
    assert.equal(called, false)
    assert.deepEqual(result, { status: 0, reason: 'CONFIG_INVALID' })
  }
})

test('reports only fixed categories for Google errors, never payloads', async () => {
  const wrap = reason => JSON.stringify({ error: { details: [{ reason, metadata: { private: 'never print' } }] } })
  for (const [input, expected] of [
    ['USER_PROJECT_DENIED', 'CONSUMER_PROJECT_DENIED'],
    ['SERVICE_DISABLED', 'API_DISABLED'],
    ['ACCESS_TOKEN_SCOPE_INSUFFICIENT', 'SCOPE_DENIED'],
    ['PRIVATE_BUCKET_IDENTIFIER', 'DENIED_UNCLASSIFIED'],
  ]) assert.deepEqual(await run(wrap(input)), { status: 403, reason: expected })
  assert.deepEqual(await run('{"error":{"message":"private data needs storage.objects.get permission"}}'),
    { status: 403, reason: 'OBJECT_READ_DENIED' })
})

test('caps provider body and keeps malformed responses generic', async () => {
  assert.deepEqual(await run('x'.repeat(8193)), { status: 403, reason: 'DENIED_UNCLASSIFIED' })
  assert.deepEqual(await run('not JSON'), { status: 403, reason: 'DENIED_UNCLASSIFIED' })
})

test('keeps authorization, missing object and other failures distinct', async () => {
  assert.deepEqual(await run('private', 401), { status: 401, reason: 'AUTH_FAILED' })
  assert.deepEqual(await run('private', 404), { status: 404, reason: 'OBJECT_NOT_FOUND' })
  assert.deepEqual(await run('private', 503), { status: 503, reason: 'UNEXPECTED_STATUS' })
  let count = 0
  const failed = await probeBulkMetadata({ ...config, request: async () => {
    count++
    throw Error('private error')
  } })
  assert.equal(count, 1)
  assert.deepEqual(failed, { status: 0, reason: 'REQUEST_FAILED' })
})

test('does not certify a 200 that does not contain object metadata', async () => {
  for (const body of ['private', '{}', '{"size":"data"}']) {
    assert.deepEqual(await run(body, 200), { status: 200, reason: 'INVALID_METADATA' })
  }
})
