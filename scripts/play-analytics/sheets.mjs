import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'

const sha = data => createHash('sha256').update(data).digest('hex')
const idPattern = /^[A-Za-z0-9_-]{10,128}$/u
const email = /^[A-Za-z0-9_.+\-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/u
const service = 'orbis-play-analytics@orbis-play-analytics.iam.gserviceaccount.com'
const istZones = new Set(['Asia/Kolkata', 'Asia/Calcutta'])
const epoch = Date.parse('2026-12-10T00:00:00Z')
const width = { 'Daily Report': 7, 'Weekly Report': 7, 'Monthly Report': 6, Installs: 7,
  Countries: 6, Versions: 6, Ratings: 6, 'Android Vitals': 7, 'Audit Log': 6 }
const viewRows = 200
const lastArchiveRow = 1000
const archiveWidth = 18
const contexts = new WeakMap()
const blocks = (code) => { throw Error('SHEETS_' + code) }
const route = (host, path, args = []) => {
  const url = new URL(path, 'https://' + host)
  for (const [key, value] of args) url.searchParams.append(key, value)
  return url.toString()
}
const drive = (id, suffix, args) => route('www.googleapis.com', '/drive/v3/files/' + id + suffix, args)
const sheet = (id, suffix, args) => route('sheets.googleapis.com', '/v4/spreadsheets/' + id + suffix, args)
async function read(request, url, options) {
  const r = await request(url, options)
  if (r?.status !== 'OK') blocks('READ_UNVERIFIED')
  return r.data
}

async function acl({ request, id, allowed }) {
  const file = await read(request, drive(id, '', [['fields', 'id,mimeType,driveId,trashed,writersCanShare,capabilities(canEdit,canShare)']]))
  if (file?.id !== id || file.mimeType !== 'application/vnd.google-apps.spreadsheet' ||
      file.trashed !== false || file.driveId || file.writersCanShare !== false ||
      file.capabilities?.canEdit !== true || file.capabilities?.canShare !== false) blocks('RESHARING_OR_TARGET_UNVERIFIED')
  const access = await read(request, drive(id, '/permissions', [
    ['pageSize', '100'], ['includePermissionsForView', 'published'],
    ['fields', 'nextPageToken,permissions(type,emailAddress,role,deleted,pendingOwner,view)'],
  ]))
  if (access?.nextPageToken || !Array.isArray(access?.permissions) || access.permissions.length !== allowed.size) blocks('ACL_INCOMPLETE')
  const roles = new Map()
  for (const p of access.permissions) {
    const name = typeof p?.emailAddress === 'string' ? p.emailAddress.toLowerCase() : ''
    if (!allowed.has(name) || roles.has(name) || p.type !== 'user' || p.deleted || p.pendingOwner || p.view ||
        (name === service ? p.role !== 'writer' : !['owner', 'reader'].includes(p.role))) blocks('ACL_UNSAFE')
    roles.set(name, p.role)
  }
  if (roles.get(service) !== 'writer' || [...roles.values()].filter(role => role === 'owner').length !== 1) blocks('OWNER_UNVERIFIED')
}

export async function preflightSheets({ request, spreadsheetId: id, approvedReaders }) {
  if (!idPattern.test(id ?? '') || typeof request !== 'function' || !Array.isArray(approvedReaders) ||
      approvedReaders.length < 2 || approvedReaders.length > 6 ||
      approvedReaders.some(name => typeof name !== 'string' || !email.test(name))) blocks('CONFIG_INVALID')
  const allowed = new Set(approvedReaders.map(name => name.toLowerCase()))
  if (allowed.size !== approvedReaders.length || !allowed.has(service)) blocks('CONFIG_INVALID')
  const state = { request, id, allowed }
  await acl(state)
  const book = await read(request, sheet(id, '', [['fields', 'spreadsheetId,properties(timeZone),sheets(properties(sheetId,title,sheetType,gridProperties))']]))
  if (book?.spreadsheetId !== id || !istZones.has(book.properties?.timeZone) || !Array.isArray(book.sheets)) blocks('WORKBOOK_UNVERIFIED')
  const tabs = new Map(book.sheets.map(t => [t.properties?.title, t.properties]))
  if (tabs.get('Dashboard')?.sheetType !== 'GRID' || !(tabs.get('Dashboard').gridProperties?.rowCount >= 8) ||
      !(tabs.get('Dashboard').gridProperties?.columnCount >= 4)) blocks('GRID_UNVERIFIED')
  for (const name of Object.keys(width)) {
    if (tabs.get(name)?.sheetType !== 'GRID' ||
        !(tabs.get(name).gridProperties?.rowCount >= (name === 'Daily Report' ? lastArchiveRow : viewRows + 1)) ||
        !(tabs.get(name).gridProperties?.columnCount >= (name === 'Daily Report' ? 26 : width[name]))) blocks('GRID_UNVERIFIED')
  }
  const dest = Object.freeze({})
  contexts.set(dest, state)
  return dest
}

function archive(report, day) {
  const ms = typeof day === 'string' && /^\d{4}-\d\d-\d\d$/u.test(day) ? Date.parse(day + 'T00:00:00Z') : NaN
  const row = 2 + (ms - epoch) / 86_400_000
  if (!Number.isInteger(row) || row < 2 || row > lastArchiveRow || day !== new Date(ms).toISOString().slice(0, 10) ||
      report?.reportDateIST !== day || !Array.isArray(report.datasets)) blocks('REPORT_OR_DATE_INVALID')
  // A repeated run with identical daily data is a no-op even if it started later.
  const { generatedAt: _timestamp, ...stable } = report
  const json = JSON.stringify(stable)
  if (Buffer.byteLength(json) > 8 * 1024 * 1024) blocks('REPORT_TOO_LARGE')
  const zipped = gzipSync(json).toString('base64')
  const chunks = zipped.match(/.{1,40000}/gu) ?? []
  if (chunks.length > archiveWidth - 3) blocks('REPORT_TOO_LARGE')
  return { range: "'Daily Report'!I" + row + ':Z' + row, values: [[day, sha(json), 'OPA-R2:GZIP:1', ...chunks,
    ...Array(archiveWidth - 3 - chunks.length).fill('')]] }
}

const unit = (key, dataset) => {
  if (/rating/i.test(key)) return 'rating (1–5)'
  if (/MemoryUsage/u.test(key)) return 'provider unit'
  if (/Rate|Percentage/u.test(key)) return 'ratio'
  return dataset.source ? 'count' : ''
}
function pushRow(views, name, row, key) {
  const map = views.get(name)
  if (!map.has(key)) map.set(key, row)
}
function recordWindows(views, series, label, u) {
  const points = [...series.entries()].sort(([a], [b]) => a.localeCompare(b))
  const [latest, value] = points.at(-1)
  const start = new Date(Date.parse(latest + 'T00:00:00Z') - 6 * 86_400_000).toISOString().slice(0, 10)
  pushRow(views, 'Weekly Report', [start, latest, label, value, u, points.filter(([day]) => day >= start).length], label)
  const months = new Map()
  for (const [day, observed] of points) {
    const month = day.slice(0, 7)
    months.set(month, { day, observed, count: (months.get(month)?.count ?? 0) + 1 })
  }
  for (const [month, entry] of months) {
    pushRow(views, 'Monthly Report', [month, label, entry.observed, u, entry.count, 'LATEST OBSERVATION ' + entry.day],
      JSON.stringify([month, label]))
  }
}

const dashboardMetrics = [
  ['dailyUserInstalls', 'dailyDeviceInstalls'], ['dailyUserUninstalls', 'dailyDeviceUninstalls'],
  ['storeListingAcquisitions'], ['installsOnActiveDevices'], ['dailyAverageRating'], ['crashRate'], ['anrRate'],
]
function dashboard(report) {
  return dashboardMetrics.map(aliases => {
    let best
    let dimensional = false
    for (const ds of report.datasets) for (const row of ds.rows ?? []) {
      const key = aliases.find(k => typeof row.metrics?.[k] === 'number')
      if (!key) continue
      if (ds.dimension || row.countryCode !== undefined || row.versionCode !== undefined) {
        dimensional = true
        continue
      }
      if (!best || row.date > best.date) best = { value: row.metrics[key], date: row.date, status: ds.status }
    }
    return best ? [best.value, best.date, best.status] : ['', '', dimensional ? 'DIMENSION ONLY' : 'NOT AVAILABLE']
  })
}
function projections(report, runId) {
  const views = new Map(Object.keys(width).map(name => [name, new Map()]))
  const metricGroups = new Map()
  for (const ds of report.datasets) {
    for (const point of ds.rows ?? []) {
      for (const [metric, value] of Object.entries(point.metrics ?? {})) {
        if (typeof value !== 'number' || !Number.isFinite(value)) blocks('METRIC_INVALID')
        const dim = ds.dimension ?? (point.countryCode !== undefined ? 'countryCode' : point.versionCode !== undefined ? 'versionCode' : '')
        const axis = dim ? point[dim] : ''
        const label = [ds.id, metric, axis].filter(v => v !== '').join(' / ')
        const u = unit(metric, ds)
        const key = JSON.stringify([point.date, label])
        const named = [point.date, metric, dim, axis ?? '', value, u, ds.status]
        if (dim === 'countryCode') pushRow(views, 'Countries', [point.date, axis, label, value, u, ds.status], key)
        if (dim === 'versionCode') pushRow(views, 'Versions', [point.date, axis, label, value, u, ds.status], key)
        if (/install|acquisition/i.test(ds.id)) pushRow(views, 'Installs', named, key)
        if (/rating|review/i.test(ds.id)) pushRow(views, 'Ratings', [point.date, label, /^stars[1-5]$/u.test(metric) ? Number(metric.slice(-1)) : '', value, u, ds.status], key)
        if (ds.source === 'PLAY_DEVELOPER_REPORTING' || /crash|anr/i.test(ds.id)) pushRow(views, 'Android Vitals', named, key)
        pushRow(views, 'Daily Report', [point.date, ds.source, label, value, u, ds.status, runId], key)
        if (!metricGroups.has(label)) metricGroups.set(label, { series: new Map(), u })
        metricGroups.get(label).series.set(point.date, value)
      }
    }
    const slice = ds.month ? ds.id + ' / ' + ds.month : ds.id
    if (!(ds.rows?.length)) pushRow(views, 'Daily Report', [report.reportDateIST, ds.source, slice, '', '', ds.status, runId], 'status:' + slice)
    pushRow(views, 'Audit Log', [report.generatedAt, runId, slice, ds.status, ds.rows?.length ?? 0, 'Private daily snapshot'], slice)
  }
  for (const [label, { series, u }] of metricGroups) recordWindows(views, series, label, u)
  const viewsData = Object.entries(width).map(([name, columns]) => {
    const rows = [...views.get(name).values()].sort((a, b) => String(b[0]).localeCompare(String(a[0])))
    if (name === 'Weekly Report') for (const row of rows) row.push('LATEST OBSERVATION')
    if (rows.length > viewRows) rows.splice(viewRows - 1, Infinity, ['VIEW CAPPED: full private daily archive in Daily Report columns I:Z'])
    const values = Array.from({ length: viewRows }, (_, i) => Array.from({ length: columns }, (_, j) => rows[i]?.[j] ?? ''))
    return { range: "'" + name + "'!A2:" + String.fromCharCode(64 + columns) + (viewRows + 1), values }
  })
  return [{ range: "'Dashboard'!B2:D8", values: dashboard(report) }, ...viewsData]
}

async function verifyRanges(state, blocksToRead) {
  const result = await read(state.request, sheet(state.id, '/values:batchGet', [
    // Managed cells are RAW literals; do not mistake an equal-looking formula for a verified value.
    ['valueRenderOption', 'FORMULA'],
    ...blocksToRead.map(b => ['ranges', b.range]),
  ]), { maxBytes: 2 * 1024 * 1024 })
  if (result?.spreadsheetId !== state.id || !Array.isArray(result.valueRanges) ||
      result.valueRanges.length !== blocksToRead.length) blocks('READBACK_TARGET')
  return result.valueRanges.map((range, i) => {
    if (range?.range?.replaceAll("'", '') !== blocksToRead[i].range.replaceAll("'", '') ||
        (range.values !== undefined && (!Array.isArray(range.values) || range.values.some(r => !Array.isArray(r))))) blocks('READBACK_RANGE')
    return range.values ?? []
  })
}
const equal = (actual, expected) => actual.length <= expected.length &&
  expected.every((row, i) => (actual[i]?.length ?? 0) <= row.length &&
    row.every((value, j) => (actual[i]?.[j] ?? '') === value))

async function verifiedNoOp(state, data, report) {
  const actual = await verifyRanges(state, data)
  if (data.every((block, i) => equal(actual[i], block.values))) return true
  // An otherwise identical scheduled retry can have a different run ID and
  // timestamp. Verify the previous projections using their own audit metadata.
  const auditIndex = data.findIndex(block => block.range.startsWith("'Audit Log'!"))
  const [generatedAt, runId = ''] = actual[auditIndex][0] ?? []
  if (typeof generatedAt !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/u.test(generatedAt) ||
      !Number.isFinite(Date.parse(generatedAt)) || typeof runId !== 'string' || !/^\d{0,20}$/u.test(runId)) return false
  const expected = [data[0], ...projections({ ...report, generatedAt }, runId)]
  return expected.every((block, i) => equal(actual[i], block.values))
}

export async function deliverSheets({ request, destination, report, day, runId = '' }) {
  const state = contexts.get(destination)
  if (!state || state.request !== request) blocks('PREFLIGHT_REQUIRED')
  const backup = archive(report, day)
  await acl(state)
  const [prior] = await verifyRanges(state, [backup])
  if (prior.length && (prior[0]?.[0] !== day || prior[0]?.[2] !== 'OPA-R2:GZIP:1')) blocks('ARCHIVE_COLLISION')
  const data = [backup, ...projections(report, /^\d{1,20}$/u.test(runId) ? runId : '')]
  if (equal(prior, backup.values) && await verifiedNoOp(state, data, report)) {
    await acl(state)
    return { status: 'VERIFIED' }
  }
  const body = { valueInputOption: 'RAW', data }
  if (Buffer.byteLength(JSON.stringify(body)) > 1024 * 1024) blocks('WRITE_TOO_LARGE')
  await acl(state)
  // No repost after an ambiguous response; independent GET resolves the write.
  const ack = await request(sheet(state.id, '/values:batchUpdate'), { method: 'POST', body, retry: false })
  if (!['OK', 'TEMPORARY', 'INVALID_RESPONSE'].includes(ack?.status)) blocks('WRITE_REJECTED')
  await acl(state)
  const received = await verifyRanges(state, data)
  if (!data.every((block, i) => equal(received[i], block.values))) blocks('WRITE_UNCONFIRMED')
  return { status: 'VERIFIED' }
}
