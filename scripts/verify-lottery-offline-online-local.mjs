/**
 * Reproducible LOCAL evidence for separate offline and online paths.
 * Uses only disposable SQLite, in-memory transport fixtures and PGlite.
 * Does not contact any server or prove a signed APK, an actual network, or release readiness.
 */
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
const root = fileURLToPath(new URL('..', import.meta.url))
const jobs = [
  ['OFFLINE + LOCAL REOPEN', ['node_modules/vitest/vitest.mjs', 'run', '--maxWorkers=1',
    'tests/lottery/native-recurring-sqlite.test.ts',
    'src/native-local/seller-posted-customer-statement.test.ts',
    'src/native-local/lottery-sync.test.ts']],
  ['RECONNECT AND UI FIXTURES', ['node_modules/vitest/vitest.mjs', 'run', '--maxWorkers=1',
    'src/quality-centre/lottery-synthetic.test.ts', 'src/quality-centre/QualityCentreEntry.test.tsx',
    'src/customer-view/relay/sync.test.ts', 'src/lottery/transport.test.ts']],
  ['SQL TRANSACTIONS / RECEIPTS', ['scripts/verify-lottery-rows.mjs']],
  ['SQL STATEMENT DELIVERY / ACCESS', ['scripts/verify-statement-relay.mjs']],
]
let failed = false
for (const [title, args] of jobs) {
  console.log('\n=== ' + title + ' ===')
  const result = spawnSync(process.execPath, args, { cwd:root, stdio:'inherit', timeout:180000 })
  if (result.status !== 0) {
    console.error('FAIL or unavailable in local runner: ' + title)
    failed = true
  }
}
console.log('\nLive isolated server and signed Android APK acceptance: NOT VERIFIED by this suite.')
process.exitCode = failed ? 1 : 0
