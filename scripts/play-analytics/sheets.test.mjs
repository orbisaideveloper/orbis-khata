import assert from 'node:assert/strict'
import { gunzipSync } from 'node:zlib'
import test from 'node:test'
import { preflightSheets, deliverSheets } from './sheets.mjs'

const id = 'private-synthetic-sheet'
const owner = 'owner@example.test'
const sa = 'orbis-play-analytics@orbis-play-analytics.iam.gserviceaccount.com'
const day = '2026-12-10'
const run = { reportDateIST: day, generatedAt: '2026-12-10T02:30:00Z', datasets: [
  { id: 'crashRate', source: 'PLAY_DEVELOPER_REPORTING', status: 'ZERO',
    rows: [{ date: '2026-12-09', metrics: { crashRate: 0 } }],
    sourceView: { rolling7: { from: '2026-12-03', through: '2026-12-09', observedDays: 1 },
      calendarMonths: [{ month: '2026-12', observedDays: 1 }] } },
  { id: 'ratings', source: 'PLAY_GCS_BULK', dimension: 'countryCode', status: 'OK',
    rows: [{ date: '2026-12-09', countryCode: 'IN', metrics: { dailyAverageRating: 4 } }] },
  { id: 'reviewStarCounts', source: 'PLAY_GCS_BULK', status: 'DENIED', rows: [] },
] }
const props = ['Dashboard', 'Daily Report', 'Weekly Report', 'Monthly Report', 'Installs', 'Countries', 'Versions',
  'Ratings', 'Android Vitals', 'Audit Log'].map(title => ({ properties: { title, sheetType: 'GRID', gridProperties: { rowCount: 1000, columnCount: 26 } } }))
const ok = data => ({ status: 'OK', data })
function harness({ file = {}, acl = {}, book = {}, ack = 'OK', persists = true, wrongRange = false, flip = 0 } = {}) {
  const ranges = new Map()
  const posts = []
  let preflights = 0
  const request = async (input, options = {}) => {
    const u = new URL(input)
    if (u.pathname.endsWith('/permissions')) {
      assert.equal(u.searchParams.get('includePermissionsForView'), 'published')
      return ok({ permissions: [{ emailAddress: owner, role: 'owner', type: 'user' },
        { emailAddress: sa, role: 'writer', type: 'user' }], ...acl })
    }
    if (u.hostname === 'www.googleapis.com') {
      preflights++
      return ok({ id, mimeType: 'application/vnd.google-apps.spreadsheet', trashed: false,
        writersCanShare: preflights === flip, capabilities: { canEdit: true, canShare: false }, ...file })
    }
    if (u.pathname.endsWith(':batchGet')) {
      assert.equal(u.searchParams.get('valueRenderOption'), 'FORMULA')
      return ok({ spreadsheetId: id, valueRanges: u.searchParams.getAll('ranges').map(range => {
        const rows = (ranges.get(range) ?? []).map(row => row.slice(0, row.findLastIndex(cell => cell !== '') + 1))
        const values = rows.slice(0, rows.findLastIndex(row => row.length > 0) + 1)
        return { range: wrongRange ? 'Other!A1' : range, majorDimension: 'ROWS', ...(values.length ? { values } : {}) }
      }) })
    }
    if (u.pathname.endsWith(':batchUpdate')) {
      posts.push(options)
      if (persists) for (const item of options.body.data) ranges.set(item.range, item.values)
      return { status: ack }
    }
    return ok({ spreadsheetId: id, properties: { timeZone: 'Asia/Kolkata' }, sheets: props, ...book })
  }
  const pre = () => preflightSheets({ spreadsheetId: id, approvedReaders: [owner, sa], request })
  return { pre, publish: (destination, report = run, date = day, runId = '') => deliverSheets({ request, destination, report, day: date, runId }), posts, ranges }
}

test('reject re-sharing, wrong workbook, uncertain or broad/published ACL', async () => {
  for (const params of [
    { file: { writersCanShare: true } }, { file: { writersCanShare: undefined } },
    { file: { capabilities: { canEdit: true, canShare: true } } }, { file: { driveId: 'wrong-drive' } },
    { book: { spreadsheetId: 'wrong' } }, { book: { sheets: [] } },
    { acl: { nextPageToken: 'unread' } },
    { acl: { permissions: [{ type: 'anyone', role: 'reader' }, { emailAddress: sa, role: 'writer', type: 'user' }] } },
    { acl: { permissions: [{ emailAddress: owner, role: 'owner', type: 'user', view: 'published' },
      { emailAddress: sa, role: 'writer', type: 'user' }] } },
  ]) {
    const h = harness(params)
    await assert.rejects(h.pre(), /SHEETS_/u)
    assert.equal(h.posts.length, 0)
  }
})

test('one RAW atomic batch, readable zero vs no data, and full canonical daily archive', async () => {
  const h = harness()
  const dest = await h.pre()
  assert.deepEqual(await h.publish(dest), { status: 'VERIFIED' })
  assert.equal(h.posts.length, 1)
  assert.equal(h.posts[0].retry, false)
  assert.equal(h.posts[0].body.valueInputOption, 'RAW')
  assert.equal(h.ranges.get("'Dashboard'!B2:D8")[4][2], 'DIMENSION ONLY')
  assert.deepEqual(h.ranges.get("'Dashboard'!B2:D8")[5], [0, '2026-12-09', 'ZERO'])
  assert.equal(h.ranges.get("'Weekly Report'!A2:G201")[0][6], 'LATEST OBSERVATION')
  const [row] = h.ranges.get("'Daily Report'!I2:Z2")
  assert.match(row[1], /^[a-f0-9]{64}$/u)
  assert.deepEqual(JSON.parse(gunzipSync(Buffer.from(row.slice(3).join(''), 'base64'))).datasets, run.datasets)
  await h.publish(dest, { ...run, generatedAt: '2026-12-10T03:15:00Z' })
  assert.equal(h.posts.length, 1)
})

test('ambiguous write must match independent readback; never repeat the write', async () => {
  for (const [ack, persists] of [['TEMPORARY', true], ['TEMPORARY', false], ['INVALID_RESPONSE', true], ['INVALID_RESPONSE', false]]) {
    const h = harness({ ack, persists })
    const dest = await h.pre()
    if (persists) assert.deepEqual(await h.publish(dest), { status: 'VERIFIED' })
    else await assert.rejects(h.publish(dest), /WRITE_UNCONFIRMED/u)
    assert.equal(h.posts.length, 1)
  }
})

test('changed ACL before writing, occupied date slot, or malformed readback fails closed', async () => {
  const changed = harness({ flip: 3 })
  await assert.rejects(changed.publish(await changed.pre()), /RESHARING/u)
  assert.equal(changed.posts.length, 0)
  const occupied = harness()
  occupied.ranges.set("'Daily Report'!I2:Z2", [['unrelated data']])
  await assert.rejects(occupied.publish(await occupied.pre()), /ARCHIVE_COLLISION/u)
  assert.equal(occupied.posts.length, 0)
  const wrong = harness({ wrongRange: true })
  await assert.rejects(wrong.publish(await wrong.pre()), /READBACK_RANGE/u)
  assert.equal(wrong.posts.length, 0)
})

test('correction rewrites the same slot and next IST day uses a different row', async () => {
  const h = harness()
  const dest = await h.pre()
  await h.publish(dest)
  await h.publish(dest, { ...run, datasets: [] })
  await h.publish(dest, { ...run, reportDateIST: '2026-12-11' }, '2026-12-11')
  assert.equal(h.posts.length, 3)
  assert.equal(h.posts[0].body.data[0].range, h.posts[1].body.data[0].range)
  assert.equal(h.posts[2].body.data[0].range, "'Daily Report'!I3:Z3")
  await assert.rejects(h.publish(dest, { ...run, reportDateIST: '2026-12-09' }, '2026-12-09'), /REPORT_OR_DATE_INVALID/u)
})

test('permission list omission, duplicate, second writer, and pending owner fail closed', async () => {
  const alice = { emailAddress: owner, role: 'owner', type: 'user' }
  const reporter = { emailAddress: sa, role: 'writer', type: 'user' }
  for (const permissions of [undefined, [alice, alice], [{ ...alice, role: 'writer' }, reporter],
    [{ ...alice, pendingOwner: true }, reporter], [{ ...alice, type: 'group' }, reporter]]) {
    await assert.rejects(harness({ acl: { permissions } }).pre(), /ACL/u)
  }
})

test('readback with ACL changed after commit is not certified', async () => {
  const h = harness({ flip: 4 })
  await assert.rejects(h.publish(await h.pre()), /RESHARING/u)
  assert.equal(h.posts.length, 1)
})

test('preflight destination is not transferable or forgeable', async () => {
  const h = harness()
  await assert.rejects(h.publish({}), /PREFLIGHT_REQUIRED/u)
  await assert.rejects(harness().publish(await h.pre()), /PREFLIGHT_REQUIRED/u)
  assert.equal(h.posts.length, 0)
})

test('oversize, invalid metric and definitive API denial are not success', async () => {
  const h = harness({ ack: 'DENIED', persists: false })
  const dest = await h.pre()
  await assert.rejects(h.publish(dest, { ...run, extra: 'x'.repeat(8 * 1024 * 1024) }), /TOO_LARGE/u)
  await assert.rejects(h.publish(dest, { ...run, datasets: [{ id: 'bad', rows: [{ metrics: { value: 'not numeric' } }] }] }), /METRIC_INVALID/u)
  assert.equal(h.posts.length, 0)
  await assert.rejects(h.publish(dest), /WRITE_REJECTED/u)
  assert.equal(h.posts.length, 1)
})

test('rendered view cap is explicit and the dated private archive retains all rows', async () => {
  const h = harness()
  const many = { ...run, datasets: [{ id: 'installsByVersion', source: 'PLAY_GCS_BULK', dimension: 'versionCode', status: 'OK',
    rows: Array.from({ length: 250 }, (_, versionCode) => ({ date: '2026-12-09', versionCode, metrics: { dailyDeviceInstalls: versionCode } })) }] }
  await h.publish(await h.pre(), many)
  assert.match(h.ranges.get("'Versions'!A2:F201").at(-1)[0], /VIEW CAPPED/u)
  const row = h.ranges.get("'Daily Report'!I2:Z2")[0]
  assert.equal(JSON.parse(gunzipSync(Buffer.from(row.slice(3).join(''), 'base64'))).datasets[0].rows.length, 250)
})

test('provider IST zone aliases are accepted and unrelated or missing zones fail before any write', async () => {
  for (const timeZone of ['Asia/Kolkata', 'Asia/Calcutta']) {
    const h = harness({ book: { properties: { timeZone } } })
    assert.equal((await h.publish(await h.pre())).status, 'VERIFIED')
  }
  for (const timeZone of ['Asia/Dhaka', 'IST', 'Etc/GMT-5', undefined]) {
    const h = harness({ book: { properties: { timeZone } } })
    await assert.rejects(h.pre(), /WORKBOOK_UNVERIFIED/u)
    assert.equal(h.posts.length, 0)
  }
})

test('same-day no-op reads every projection; stale or formula-backed cells are repaired in one batch', async () => {
  const h = harness()
  const dest = await h.pre()
  await h.publish(dest, run, day, '123')
  const next = { ...run, generatedAt: '2026-12-10T03:15:00.000Z' }
  await h.publish(dest, next, day, '456')
  assert.equal(h.posts.length, 1)
  assert.equal(h.ranges.get("'Audit Log'!A2:F201")[0][1], '123')
  h.ranges.get("'Dashboard'!B2:D8")[5][0] = '=0'
  await h.publish(dest, next, day, '456')
  assert.equal(h.posts.length, 2)
  assert.equal(h.posts[1].retry, false)
  assert.equal(h.ranges.get("'Dashboard'!B2:D8")[5][0], 0)
  assert.equal(h.ranges.get("'Audit Log'!A2:F201")[0][1], '456')
})

test('observations use each metric/date and dimension; unavailable monthly reports stay separate', async () => {
  const h = harness()
  const dataset = { id: 'installsByCountry', dimension: 'countryCode', source: 'PLAY_GCS_BULK', status: 'OK' }
  const data = { ...run, datasets: [
    { ...dataset, month: '2026-12', rows: [
      { date: '2026-12-06', countryCode: 'IN', metrics: { dailyDeviceInstalls: 5, dailyUserUninstalls: 0 } },
      { date: '2026-12-01', countryCode: 'IN', metrics: { dailyDeviceInstalls: 2 } },
      { date: '2026-12-09', countryCode: 'IN', metrics: { dailyDeviceInstalls: 7 } },
      { date: '2026-12-08', countryCode: 'UK', metrics: { dailyDeviceInstalls: 9 } },
    ] },
    { ...dataset, month: '2026-11', rows: [{ date: '2026-11-30', countryCode: 'IN', metrics: { dailyUserUninstalls: 1 } }] },
    { id: 'ratingsByVersion', source: 'PLAY_GCS_BULK', month: '2026-11', status: 'DENIED', rows: [] },
    { id: 'ratingsByVersion', source: 'PLAY_GCS_BULK', month: '2026-12', status: 'DELAYED', rows: [] },
  ] }
  await h.publish(await h.pre(), data)
  const weekly = h.ranges.get("'Weekly Report'!A2:G201")
  assert.deepEqual(weekly.find(row => row[2] === 'installsByCountry / dailyUserUninstalls / IN'),
    ['2026-11-30', '2026-12-06', 'installsByCountry / dailyUserUninstalls / IN', 0, 'count', 2, 'LATEST OBSERVATION'])
  const monthly = h.ranges.get("'Monthly Report'!A2:F201")
  assert.deepEqual(monthly.find(row => row[0] === '2026-12' && row[1] === 'installsByCountry / dailyDeviceInstalls / IN'),
    ['2026-12', 'installsByCountry / dailyDeviceInstalls / IN', 7, 'count', 3, 'LATEST OBSERVATION 2026-12-09'])
  const statuses = h.ranges.get("'Daily Report'!A2:G201")
  assert.deepEqual(statuses.filter(row => row[2].startsWith('ratingsByVersion')).map(row => [row[2], row[5]]),
    [['ratingsByVersion / 2026-11', 'DENIED'], ['ratingsByVersion / 2026-12', 'DELAYED']])
  assert.deepEqual(h.ranges.get("'Dashboard'!B2:D8")[0], ['', '', 'DIMENSION ONLY'])
})
