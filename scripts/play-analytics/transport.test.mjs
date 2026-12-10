import assert from 'node:assert/strict'
import test from 'node:test'
import { requestWith } from './transport.mjs'

const report = 'https://playdeveloperreporting.googleapis.com/v1beta1/apps/com.orbisaideveloper.khata/crashRateMetricSet:query'
const privateDrive = 'https://www.googleapis.com/upload/drive/v3/files'
const sheetId = 'synthetic-workbook'
const target = 'https://sheets.googleapis.com/v4/spreadsheets/' + sheetId + '/values:batchUpdate'
test('only scoped hosts and endpoints receive the credential, with no redirect following', async () => {
  let calls = 0
  const request = requestWith({ token: 'synthetic-token', fetcher: async (url, options) => {
    calls++
    assert.equal(url.href, report)
    assert.equal(options.headers.get('authorization'), 'Bearer synthetic-token')
    assert.equal(options.redirect, 'error')
    assert.equal(options.method, 'POST')
    return Response.json({ rows: [] })
  } })
  for (const url of ['https://example.test/', 'https://www.googleapis.com/gmail/v1/users/me',
    'https://playdeveloperreporting.googleapis.com/v1beta1/apps/com.other/crashRateMetricSet:query']) {
    assert.deepEqual(await request(url), { status: 'INVALID_RESPONSE' })
  }
  assert.deepEqual(await request(report, { method: 'POST', body: {} }), { status: 'OK', data: { rows: [] } })
  assert.equal(calls, 1)
})

test('rate limits retry scoped reads within bounds, permission failures and writes never retry', async () => {
  const statuses = [429, 503, 200, 403]
  const waits = []
  const request = requestWith({ token: 'synthetic-token', pause: async ms => { waits.push(ms) },
    fetcher: async () => new Response('{"private":"synthetic-marker"}', { status: statuses.shift(), headers: { 'retry-after': '999999' } }) })
  assert.equal((await request(report, { method: 'POST', retry: true })).status, 'OK')
  assert.deepEqual(waits, [3000, 3000])
  assert.deepEqual(await request(report), { status: 'DENIED' })
  assert.deepEqual(await request(privateDrive, { method: 'POST', retry: true, body: '{}' }), { status: 'INVALID_RESPONSE' })
  let writes = 0
  const drive = requestWith({ token: 'synthetic-drive-token', purpose: 'sheets', destinationId: sheetId,
    fetcher: async () => { writes++; return new Response('sensitive', { status: 503 }) } })
  assert.deepEqual(await drive(report), { status: 'INVALID_RESPONSE' })
  assert.deepEqual(await drive('https://www.googleapis.com/drive/v3/files/synthetic/permissions',
    { method: 'POST', body: '{}' }), { status: 'INVALID_RESPONSE' })
  assert.deepEqual(await drive(target, { method: 'POST', retry: true, body: '{}' }), { status: 'TEMPORARY' })
  for (const denied of [privateDrive, target.replace(sheetId, 'other-workbook'),
    target.replace('batchUpdate', 'append'), target + '?anything=1',
    'https://www.googleapis.com/drive/v3/files/' + sheetId + '?alt=media']) {
    assert.deepEqual(await drive(denied, { method: 'POST', body: {} }), { status: 'INVALID_RESPONSE' })
  }
  assert.equal(writes, 1)
  assert.deepEqual(statuses, [])
})

test('oversized responses and invalid JSON disclose neither response body nor exception', async () => {
  const request = requestWith({ token: 'synthetic-token', fetcher: async () => new Response('private response marker') })
  assert.deepEqual(await request(report, { maxBytes: 5 }), { status: 'INVALID_RESPONSE' })
  assert.deepEqual(await request(report), { status: 'INVALID_RESPONSE' })
})

test('only bounded Play bucket variants reach Google Storage with the read credential', async () => {
  let calls = 0
  const base = 'https://storage.googleapis.com/storage/v1/b/'
  const request = requestWith({ token: 'synthetic', fetcher: async (_url, options) => {
    calls++
    assert.equal(options.method, 'GET')
    return new Response('synthetic')
  } })
  for (const bucket of ['pubsite_prod_0123456789', 'pubsite_prod_rev_0123456789']) {
    assert.equal((await request(base + bucket + '/o/file.csv?alt=media', { format: 'bytes' })).status, 'OK')
  }
  for (const bucket of ['another_bucket', 'pubsite_prod_x0123456789', 'pubsite_prod_0123456789%2fother',
    'pubsite_prod_1', 'pubsite_prod_' + '1'.repeat(33)]) {
    assert.deepEqual(await request(base + bucket + '/o/file.csv?alt=media'), { status: 'INVALID_RESPONSE' })
  }
  assert.equal(calls, 2)
})
