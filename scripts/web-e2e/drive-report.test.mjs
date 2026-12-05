import { equal, match, rejects } from 'node:assert/strict'
import { test } from 'node:test'
import { archiveReport } from './drive-report.mjs'

const bytes = Buffer.from('{"synthetic":true}')
const input = { bytes, token: 'fixture-guide', sha: 'a'.repeat(40), runId: '12', attempt: '1' }

test('uploads into the pinned folder and checks actual readback', async () => {
  const requests = []
  const result = await archiveReport({ ...input, fetchImpl: async (url, options) => {
    requests.push(url)
    equal(options.redirect, 'error')
    equal(options.headers.authorization, 'Bearer fixture-guide')
    if (requests.length === 1) return Response.json({ files: [] })
    if (requests.length === 2) {
      match(options.body.toString(), /1IqkWtLawMmsfvLVWZz_ewwMirYE92ssu/u)
      return Response.json({ id: 'fixture-id' })
    }
    return new Response(bytes)
  } })
  equal(result.url, 'https://drive.google.com/file/d/fixture-id/view')
  equal(requests.length, 3)
})

test('does not duplicate an existing verified file and rejects a bad checksum', async () => {
  let requests = 0
  await rejects(archiveReport({ ...input, fetchImpl: async () => ++requests === 1
    ? Response.json({ files: [{ id: 'fixture-id' }] }) : new Response('invalid') }), /checksum/)
  equal(requests, 2)
})

test('fails closed without credentials', async () => {
  await rejects(archiveReport({ ...input, token: '' }), /requires a short-lived bearer/)
})
