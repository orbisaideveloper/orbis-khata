import { isPlayBucket } from './bucket.mjs'
import { pathToFileURL } from 'node:url'
import { collectSources } from './sources.mjs'
import { preflightSheets, deliverSheets } from './sheets.mjs'
import { requestWith } from './transport.mjs'

const subject = 'orbisaideveloper/orbis-khata/.github/workflows/play-analytics.yml@refs/heads/main'
const serviceAccount = 'orbis-play-analytics@orbis-play-analytics.iam.gserviceaccount.com'

export function configOf(env) {
  const { OPA_ENABLED, OPA_WIF_REVIEWED, OPA_BUCKET, OPA_SPREADSHEET, OPA_READERS } = env
  if (OPA_ENABLED !== 'true') return { enabled: false }
  if (env.GITHUB_ACTIONS !== 'true' || env.GITHUB_REPOSITORY_ID !== '1370801123' ||
      env.GITHUB_REPOSITORY_OWNER_ID !== '300326162' || env.GITHUB_REF !== 'refs/heads/main' ||
      env.GITHUB_WORKFLOW_REF !== subject || !['schedule', 'workflow_dispatch'].includes(env.GITHUB_EVENT_NAME)) {
    throw Error('OPA_UNTRUSTED_CONTEXT')
  }
  if (OPA_WIF_REVIEWED !== 'true') throw Error('OPA_WIF_REVIEW_REQUIRED')
  if (!isPlayBucket(OPA_BUCKET) ||
      !/^[A-Za-z0-9_-]{10,128}$/u.test(OPA_SPREADSHEET ?? '')) throw Error('OPA_DESTINATION_CONFIG_REQUIRED')
  const approvedReaders = (OPA_READERS ?? '').split(',').map(item => item.trim().toLowerCase()).filter(Boolean)
  if (approvedReaders.length < 2 || approvedReaders.length > 6 ||
      new Set(approvedReaders).size !== approvedReaders.length || !approvedReaders.includes(serviceAccount) ||
      approvedReaders.some(item => !/^[A-Za-z0-9_.+\-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/u.test(item))) {
    throw Error('OPA_READER_ALLOWLIST_REQUIRED')
  }
  return { enabled: true, bucket: OPA_BUCKET, spreadsheetId: OPA_SPREADSHEET, approvedReaders }
}

const istDate = now => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(now)
const dayOffset = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10)
function sourceView(dataset) {
  const dates = [...new Set(dataset.rows?.map(row => row.date) ?? [])].sort()
  if (!dates.length) return { latestAvailable: null, rolling7: null, calendarMonths: [] }
  const latest = dates.at(-1)
  const start = dayOffset(latest, -6)
  const months = [...new Set(dates.map(date => date.slice(0, 7)))]
  return {
    latestAvailable: latest,
    rolling7: { from: start, through: latest, observedDays: dates.filter(date => date >= start).length },
    calendarMonths: months.map(month => ({
      month, observedDays: dates.filter(date => date.startsWith(month)).length,
    })),
  }
}

// A different provider row or metric order is not a new observation.
function normalizedDataset(dataset) {
  const rows = dataset.rows?.map(row => ({
    ...row, metrics: Object.fromEntries(Object.entries(row.metrics ?? {}).sort(([a], [b]) => a.localeCompare(b, 'en'))),
  })).sort((a, b) => a.date.localeCompare(b.date, 'en') ||
    String(a[dataset.dimension] ?? '').localeCompare(String(b[dataset.dimension] ?? ''), 'en'))
  return { ...dataset, ...(rows ? { rows } : {}), sourceView: sourceView({ rows }) }
}

export function reportOf(result, now) {
  return { schema: 1, reportDateIST: istDate(now), ...result,
    datasets: result.datasets.map(normalizedDataset),
    interpretation: 'Use dated source rows for rolling-week and monthly trends. Never sum unique counts, cumulative values, or rates. Provider weighted rates remain provider values. Empty or delayed rows are not zero. Rolling windows are anchored to each source’s latest observation, not to the report date.' }
}

export async function runAnalytics({ env, checkOnly = false, fetcher = fetch, now = new Date(),
  collect = collectSources, preflight = preflightSheets, deliver = deliverSheets }) {
  let config
  try { config = configOf(env) } catch (error) { return error.message }
  if (!config.enabled) return 'OPA_DISABLED'
  if (checkOnly) return 'OPA_CONFIG_VALID'
  if (!env.OPA_TOKEN || !env.OPA_SHEETS_TOKEN) return 'OPA_AUTH_MISSING'
  let destination, report
  const started = Date.now()
  const budget = () => Math.max(0, 235_000 - (Date.now() - started))
  let sheetsRequest
  try {
    sheetsRequest = requestWith({ token: env.OPA_SHEETS_TOKEN, fetcher, purpose: 'sheets', destinationId: config.spreadsheetId, budgetMs: budget() })
    destination = await preflight({ spreadsheetId: config.spreadsheetId, approvedReaders: config.approvedReaders,
      request: sheetsRequest, runId: env.GITHUB_RUN_ID })
  } catch { return 'OPA_PRIVATE_PREFLIGHT_FAILED' }
  if (!destination) return 'OPA_PRIVATE_PREFLIGHT_FAILED'
  try {
    report = reportOf(await collect({ bucket: config.bucket, now,
      request: requestWith({ token: env.OPA_TOKEN, fetcher, budgetMs: Math.max(0, budget() - 32_000) }) }), now)
  } catch { return 'OPA_COLLECTION_FAILED' }
  const hasData = Array.isArray(report.datasets) && report.datasets.some(item => item.rows?.length)
  try {
    const result = await deliver({ destination, report, day: report.reportDateIST,
      request: sheetsRequest, runId: env.GITHUB_RUN_ID })
    if (result?.status !== 'VERIFIED') return 'OPA_PRIVATE_DELIVERY_UNVERIFIED'
  } catch { return 'OPA_PRIVATE_DELIVERY_UNVERIFIED' }
  if (!hasData) return 'OPA_PRIVATE_STATUS_VERIFIED_NO_DATA'
  return report.datasets.some(item => !['OK', 'ZERO'].includes(item.status))
    ? 'OPA_PRIVATE_REPORT_VERIFIED_WITH_GAPS' : 'OPA_PRIVATE_REPORT_VERIFIED'
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let status = 'OPA_RUN_FAILED'
  try { status = await runAnalytics({ env: process.env, checkOnly: process.argv[2] === '--check-config' }) } catch {}
  // Never log analytics, file identifiers, remote error details or token material.
  console.log(status)
  if (!['OPA_DISABLED', 'OPA_CONFIG_VALID', 'OPA_PRIVATE_REPORT_VERIFIED', 'OPA_PRIVATE_REPORT_VERIFIED_WITH_GAPS'].includes(status)) process.exitCode = 1
}
