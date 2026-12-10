import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { deliverDrive, preflightDrive } from './drive.mjs'

const folderId = 'synthetic-folder'
const driveId = 'synthetic-drive'
const file = 'synthetic-report'
const readers = ['operator@example.test', 'collector@example.test']
const day = '2026-12-09'
const key = 'opa-001-khata-' + day
const report = { daily: { newInstalls: 0 }, weekly: [], monthly: [] }
const bytes = Buffer.from(JSON.stringify(report) + '\n')

function setup(overrides = {}) {
  const calls = []
  const permissions = readers.map((name, i) => ({ role: i ? 'writer' : 'organizer', type: 'user', emailAddress: name }))
  const readback = { id: file, name: key + '.json', driveId, parents: [folderId], mimeType: 'application/json',
    trashed: false, isAppAuthorized: true, appProperties: { 'opa-day': key }, capabilities: { canEdit: true } }
  const folder = { id: folderId, driveId, mimeType: 'application/vnd.google-apps.folder',
    trashed: false, capabilities: { canAddChildren: true } }
  async function request(url, options = {}) {
    const parsed = new URL(url)
    assert.equal(parsed.origin, 'https://www.googleapis.com')
    const p = parsed.pathname
    const q = parsed.searchParams
    calls.push([p, options, q])
    const mocked = overrides.intercept?.(p, options, calls)
    if (mocked) return mocked
    const ok = data => ({ status: 'OK', data })
    if (p === '/drive/v3/drives/' + driveId) return ok({ id: driveId, restrictions: { driveMembersOnly: true } })
    if (p.endsWith('/permissions')) {
      assert.equal(q.get('supportsAllDrives'), 'true')
      assert.equal(q.get('includePermissionsForView'), 'published')
      return ok({ permissions })
    }
    if (p === '/drive/v3/files/' + folderId) return ok(folder)
    if (p === '/drive/v3/files/' + file) return ok(q.get('alt') === 'media' ? (overrides.bytes ?? bytes) : readback)
    if (p === '/drive/v3/files') {
      assert.equal(q.get('driveId'), driveId)
      assert.equal(q.get('corpora'), 'drive')
      assert.match(q.get('q'), /'synthetic-folder' in parents/)
      assert.match(q.get('q'), /'opa-001-khata-2026-12-09'/)
      return ok({ files: overrides.existing?.map(row => ({ ...readback, ...row })) ?? [] })
    }
    if (p.startsWith('/upload/drive/v3/files')) return ok({ id: file })
    throw new Error('Unexpected fixture request')
  }
  const preflight = () => preflightDrive({ request, folderId, approvedReaders: readers })
  const deliver = destination => deliverDrive({ request, destination, report, day })
  const uploads = () => calls.filter(([path]) => path.startsWith('/upload/'))
  return { calls, preflight, deliver, uploads, request }
}

test('creates only in a checked Shared Drive; reads permissions and exact report bytes', async () => {
  const f = setup()
  const d = await f.preflight()
  assert.deepEqual(d, { status: 'PRIVATE_DESTINATION_VERIFIED' })
  assert.deepEqual(await f.deliver(d), { status: 'VERIFIED' })
  assert.equal(f.uploads().length, 1)
  const [p, options] = f.uploads()[0]
  assert.equal(p, '/upload/drive/v3/files')
  assert.equal(options.method, 'POST')
  assert.equal(options.retry, false)
  assert.match(options.headers['content-type'], /^multipart\/related; boundary=orbis-/)
  const body = options.body.toString('utf8')
  assert.match(body, /"parents":\["synthetic-folder"\]/)
  assert.ok(body.includes(JSON.stringify(report)))
  assert.equal(f.calls.filter(([path]) => path === '/drive/v3/files/' + driveId + '/permissions').length, 2)
  assert.equal(f.calls.filter(([path]) => path === '/drive/v3/files/' + file + '/permissions').length, 1)
  assert.ok(f.calls.some(([path, opt, q]) => path === '/drive/v3/files/' + file && opt.format === 'bytes' && q.get('alt') === 'media'))
})

test('updates only the verified app-owned day file and never supplies parents on patch', async () => {
  const f = setup({ existing: [{}] })
  await f.deliver(await f.preflight())
  assert.equal(f.uploads().length, 1)
  const [p, options] = f.uploads()[0]
  assert.equal(p, '/upload/drive/v3/files/' + file)
  assert.equal(options.method, 'PATCH')
  assert.equal(options.retry, false)
  assert.ok(!options.body.toString().includes('"parents"'))
  assert.equal(f.calls.filter(([path]) => path === '/drive/v3/files/' + file + '/permissions').length, 2)
})

test('does not rewrite a matching day file, but still reads bytes', async () => {
  const f = setup({ existing: [{ sha256Checksum: createHash('sha256').update(bytes).digest('hex') }] })
  assert.deepEqual(await f.deliver(await f.preflight()), { status: 'VERIFIED' })
  assert.equal(f.uploads().length, 0)
  assert.ok(f.calls.some(([, opts]) => opts.format === 'bytes'))
})

test('blocks My Drive and missing member-only restrictions', async () => {
  const my = setup({ intercept: p => p === '/drive/v3/files/' + folderId ?
    { status: 'OK', data: { id: folderId, mimeType: 'application/vnd.google-apps.folder', trashed: false, capabilities: { canAddChildren: true } } } : null })
  await assert.rejects(my.preflight(), /^Error: DRIVE_FOLDER_NOT_AUTHORIZED_SHARED_DRIVE$/)
  assert.equal(my.calls.length, 1)
  const open = setup({ intercept: p => p === '/drive/v3/drives/' + driveId ?
    { status: 'OK', data: { id: driveId, restrictions: { driveMembersOnly: false } } } : null })
  await assert.rejects(open.preflight(), /^Error: DRIVE_RESTRICTIONS_NOT_MEMBER_ONLY$/)
  assert.equal(open.uploads().length, 0)
})

test('blocks public, domain, group and unknown audience in the permissions response', async () => {
  for (const type of ['anyone', 'domain', 'group', 'unknown', 'user']) {
    const f = setup({ intercept: p => p === '/drive/v3/files/' + driveId + '/permissions' ?
      { status: 'OK', data: { permissions: [{ role: 'reader', type, emailAddress: 'not-approved@example.test' }] } } : null })
    await assert.rejects(f.preflight(), /^Error: DRIVE_ROOT_ACL_UNSAFE$/)
    assert.equal(f.uploads().length, 0)
  }
})

test('blocks a published permission even when its principal is allowlisted', async () => {
  const f = setup({ intercept: p => p === '/drive/v3/files/' + driveId + '/permissions' ?
    { status: 'OK', data: { permissions: [{ role: 'reader', type: 'user', emailAddress: readers[0], view: 'published' }] } } : null })
  await assert.rejects(f.preflight(), /^Error: DRIVE_ROOT_ACL_UNSAFE$/)
  assert.equal(f.uploads().length, 0)
})

test('blocks truncated pages, omitted grants and permissions that change during collection', async () => {
  for (const data of [{ permissions: [], nextPageToken: 'more' }, { permissions: [], nextPageToken: '' }, {}]) {
    const f = setup({ intercept: p => p.endsWith('/permissions') ? { status: 'OK', data } : null })
    await assert.rejects(f.preflight(), /^Error: DRIVE_ROOT_ACL_INCOMPLETE$/)
  }
  let passes = 0
  const f = setup({ intercept: p => p === '/drive/v3/files/' + folderId + '/permissions' && ++passes === 2 ?
    { status: 'OK', data: { permissions: [{ role: 'reader', type: 'anyone' }] } } : null })
  await assert.rejects(f.deliver(await f.preflight()), /^Error: DRIVE_FOLDER_ACL_UNSAFE$/)
  assert.equal(f.uploads().length, 0)
})

test('blocks duplicate day files, non-app files and unverified destinations', async () => {
  for (const [existing, err] of [[[{ id: 'first-file' }, { id: 'second-file' }], 'DRIVE_DAILY_LOOKUP_AMBIGUOUS'],
    [[{ isAppAuthorized: false }], 'DRIVE_DAILY_FILE_NOT_AUTHORIZED']]) {
    const f = setup({ existing })
    await assert.rejects(f.deliver(await f.preflight()), new RegExp('^Error: ' + err + '$'))
    assert.equal(f.uploads().length, 0)
  }
  const f = setup()
  await assert.rejects(f.deliver({ status: 'PRIVATE_DESTINATION_VERIFIED' }), /^Error: DRIVE_PREFLIGHT_REQUIRED$/)
  assert.equal(f.calls.length, 0)
})

test('response details cannot leak, and mismatched media is not reported as delivered', async () => {
  const f = setup({ intercept: p => p.startsWith('/upload/') ?
    { status: 'DENIED', data: { message: 'private token marker' } } : null })
  await assert.rejects(f.deliver(await f.preflight()), /^Error: DRIVE_UPLOAD_DENIED$/)
  assert.equal(f.uploads().length, 1)
  const readback = setup({ bytes: Buffer.from('not the document') })
  await assert.rejects(readback.deliver(await readback.preflight()), /^Error: DRIVE_READBACK_HASH_MISMATCH$/)
  assert.equal(readback.uploads().length, 1)
  const throws = setup({ intercept: p => { if (p.startsWith('/upload/')) throw new Error('private token marker') } })
  await assert.rejects(throws.deliver(await throws.preflight()), /^Error: DRIVE_UPLOAD_TEMPORARY$/)
  assert.equal(throws.uploads().length, 1)
})

test('rejects invalid day and oversized report without making a write', async () => {
  const f = setup()
  const d = await f.preflight()
  await assert.rejects(deliverDrive({ request: f.request, destination: d, report, day: '2026-02-30' }), /^Error: DRIVE_DAY_INVALID$/)
  await assert.rejects(deliverDrive({ request: f.request, destination: d, report: { data: 'x'.repeat(4 * 1024 * 1024) }, day }),
    /^Error: DRIVE_REPORT_TOO_LARGE$/)
  assert.equal(f.uploads().length, 0)
})
