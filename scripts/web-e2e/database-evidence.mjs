import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const path = process.argv[2] ?? 'web-db-reports'
const registration = JSON.parse(readFileSync(new URL('./database-cases.json', import.meta.url), 'utf8'))
const report = JSON.parse(readFileSync(resolve(path, 'database.json'), 'utf8'))
const rows = report.testResults.flatMap(entry => entry.assertionResults)
const executed = new Map(rows.map(row => [row.title, row.status]))
if (rows.length !== registration.length || executed.size !== rows.length ||
    registration.some(row => executed.get(row.title) !== 'passed') || !report.success) {
  throw new Error('Registered PostgreSQL cases must execute and pass exactly once')
}
const reconciliation = readFileSync(resolve(path, 'reconciliation.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line))
const browser = reconciliation.find(row => row.kind === 'browser-database')
const accounting = reconciliation.find(row => row.kind === 'seeded-accounting')
const started = reconciliation.find(row => row.kind === 'seed-started')
const seed = Number(process.env.KHATA_ACCOUNTING_SEED ?? '20261205')
const size = process.env.KHATA_NIGHTLY_ACCOUNTING === '1' ? 96 : 24
if (reconciliation.length !== 3 || !browser || !accounting || !started || started.seed !== seed || started.size !== size ||
    accounting.seed !== seed || accounting.size !== size) throw new Error('Missing exact browser/seed reconciliation evidence')
function matchingTotals(expected, actual) {
  const keys = new Set([...Object.keys(expected), ...Object.keys(actual)])
  return [...keys].every(key => (expected[key] ?? '0') === (actual[key] ?? '0'))
}
if (!matchingTotals(browser.expected, browser.actual) ||
    !matchingTotals(accounting.expected, accounting.actual) ||
    !matchingTotals(accounting.periodExpected, accounting.periodActual)) throw new Error('Persisted totals do not reconcile')
writeFileSync(resolve(path, 'database-evidence.json'), JSON.stringify({
  cases: registration.map(row => ({ ...row, status: executed.get(row.title) })), reconciliation,
}, null, 2) + '\n')
