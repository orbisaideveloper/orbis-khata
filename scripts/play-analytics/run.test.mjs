import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { configOf, reportOf, runAnalytics } from './run.mjs'

const env = {
  OPA_ENABLED: 'true', OPA_WIF_REVIEWED: 'true',
  OPA_BUCKET: 'pubsite_prod_rev_0123456789', OPA_SPREADSHEET: 'synthetic-sheet-id',
  OPA_READERS: 'sample@example.test,orbis-play-analytics@orbis-play-analytics.iam.gserviceaccount.com',
  OPA_TOKEN: 'synthetic-play-token', OPA_SHEETS_TOKEN: 'synthetic-drive-token',
  GITHUB_ACTIONS: 'true', GITHUB_REPOSITORY_ID: '1370801123', GITHUB_REPOSITORY_OWNER_ID: '300326162',
  GITHUB_REF: 'refs/heads/main', GITHUB_EVENT_NAME: 'workflow_dispatch',
  GITHUB_WORKFLOW_REF: 'orbisaideveloper/orbis-khata/.github/workflows/play-analytics.yml@refs/heads/main',
}

test('activation and repository/owner/main/workflow/event pinning is fail-closed', () => {
  assert.deepEqual(configOf({}), { enabled: false })
  assert.throws(() => configOf({ ...env, OPA_WIF_REVIEWED: 'false' }), /OPA_WIF_REVIEW_REQUIRED/)
  assert.equal(configOf({ ...env, GITHUB_EVENT_NAME: 'schedule' }).enabled, true)
  for (const [key, value] of [
    ['GITHUB_REPOSITORY_ID', '123'], ['GITHUB_REPOSITORY_OWNER_ID', '123'],
    ['GITHUB_REF', 'refs/heads/branch'], ['GITHUB_EVENT_NAME', 'pull_request_target'],
    ['GITHUB_EVENT_NAME', 'pull_request'], ['GITHUB_WORKFLOW_REF', 'another-workflow'],
  ]) assert.throws(() => configOf({ ...env, [key]: value }), /OPA_UNTRUSTED_CONTEXT/)
  assert.throws(() => configOf({ ...env, OPA_SPREADSHEET: '' }), /OPA_DESTINATION_CONFIG_REQUIRED/)
  assert.throws(() => configOf({ ...env, OPA_READERS: 'sample@example.test' }), /OPA_READER_ALLOWLIST_REQUIRED/)
})

test('report remains honest about missing days, calendars, zero values and lag', () => {
  const data = { datasets: [
    { id: 'synthetic', status: 'OK', rows: [{ date: '2026-10-30', metrics: { distinctUsers: 5 } },
      { date: '2026-11-02', metrics: { distinctUsers: 0 } }, { date: '2026-11-03', metrics: { distinctUsers: 7 } }] },
    { id: 'pending', status: 'DELAYED', rows: [] },
  ] }
  const report = reportOf(data, new Date('2026-11-10T20:00:00Z'))
  assert.equal(report.reportDateIST, '2026-11-11')
  assert.deepEqual(report.datasets[0].sourceView, { latestAvailable: '2026-11-03',
    rolling7: { from: '2026-10-28', through: '2026-11-03', observedDays: 3 },
    calendarMonths: [{ month: '2026-10', observedDays: 1 }, { month: '2026-11', observedDays: 2 }] })
  assert.equal(report.datasets[0].rows[1].metrics.distinctUsers, 0)
  assert.equal(report.datasets[1].sourceView.latestAvailable, null)
})

test('private preflight must pass before retrieval; unavailable data never becomes success', async () => {
  let networkOrCollect = 0
  const prohibited = async () => { networkOrCollect++; throw Error('synthetic private input') }
  assert.equal(await runAnalytics({ env, checkOnly: true, preflight: prohibited }), 'OPA_CONFIG_VALID')
  assert.equal(await runAnalytics({ env, preflight: async () => { throw Error('sensitive denial') },
    collect: prohibited, fetcher: prohibited }), 'OPA_PRIVATE_PREFLIGHT_FAILED')
  assert.equal(await runAnalytics({ env, preflight: async () => ({}),
    collect: async () => ({ datasets: [{ id: 'synthetic', status: 'DENIED', rows: [] }] }),
    deliver: async ({ report }) => {
      assert.deepEqual(report.datasets.map(item => item.status), ['DENIED'])
      assert.equal(report.datasets[0].rows.length, 0)
      return { status: 'VERIFIED' }
    } }), 'OPA_PRIVATE_STATUS_VERIFIED_NO_DATA')
  assert.equal(networkOrCollect, 0)
})

test('readback uses same verified Sheets transport and keeps partial per-source state', async () => {
  let bound, dest
  assert.equal(await runAnalytics({ env,
    preflight: async ({ request }) => { bound = request; dest = {}; return dest },
    collect: async () => ({ datasets: [{ status: 'ZERO', rows: [{ date: '2026-12-01', metrics: { n: 0 } }] },
      { status: 'UNSUPPORTED', rows: [] }] }),
    deliver: async ({ request, destination, report }) => {
      assert.equal(request, bound)
      assert.equal(destination, dest)
      assert.equal(report.datasets[0].rows[0].metrics.n, 0)
      return { status: 'VERIFIED' }
    },
  }), 'OPA_PRIVATE_REPORT_VERIFIED_WITH_GAPS')
})

test('workflow admits only trusted event/ref and never writes reports to Actions', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/play-analytics.yml', import.meta.url), 'utf8')
  assert.match(workflow, /cron: '30 2 \* \* \*'/u)
  assert.match(workflow, /github\.repository_id == '1370801123'/u)
  assert.match(workflow, /github\.workflow_ref == /u)
  assert.match(workflow, /cancel-in-progress: false/u)
  assert.match(workflow, /access_token_lifetime: 300s/u)
  assert.match(workflow, /create_credentials_file: false/u)
  assert.match(workflow, /auth\/spreadsheets,https:\/\/www.googleapis.com\/auth\/drive.metadata.readonly/u)
  assert.doesNotMatch(workflow, /auth\/drive(?:\.file|\.readonly)?(?:[, ]|$)/mu)
  assert.doesNotMatch(workflow, /(?:pull_request_target:|upload-artifact|GITHUB_STEP_SUMMARY|credentials_json|actions\/cache)/u)
})

test('runtime accepts both Play Console bucket formats without accepting lookalikes', () => {
  for (const name of ['pubsite_prod_0123456789', 'pubsite_prod_rev_0123456789']) {
    assert.equal(configOf({ ...env, OPA_BUCKET: name }).bucket, name)
  }
  for (const name of ['pubsite_prod_1', 'pubsite_prod_rev_bogus', 'pubsite_prod_0123456789/other',
    'gs://pubsite_prod_0123456789', 'pubsite_prod_' + '1'.repeat(33)]) {
    assert.throws(() => configOf({ ...env, OPA_BUCKET: name }), { message: 'OPA_DESTINATION_CONFIG_REQUIRED' })
  }
})

test('equivalent provider row and metric ordering produces the same stable daily data', () => {
  const now = new Date('2026-12-10T02:30:00Z')
  const dataset = { id: 'installsByCountry', dimension: 'countryCode' }
  const inRow = { date: '2026-12-09', countryCode: 'IN', metrics: { installs: 7, active: 11 } }
  const ukRow = { date: '2026-12-09', countryCode: 'UK', metrics: { active: 0 } }
  const report = rows => JSON.stringify(reportOf({ datasets: [{ ...dataset, rows }] }, now))
  assert.equal(report([inRow, ukRow]), report([ukRow, { ...inRow, metrics: { active: 11, installs: 7 } }]))
  assert.notEqual(report([inRow, ukRow]), report([ukRow, { ...inRow, metrics: { active: 12, installs: 7 } }]))
})
