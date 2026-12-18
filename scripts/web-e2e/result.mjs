import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const { GITHUB_SHA, GITHUB_REF_NAME, GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT,
  GITHUB_EVENT_NAME, BROWSER_RESULT, DATABASE_RESULT, KHATA_ACCOUNTING_SEED } = process.env
const runUrl = `https://github.com/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}`
const productionFile = 'evidence/database/khata-production.json'
const production = existsSync(productionFile) ? JSON.parse(readFileSync(productionFile, 'utf8')) : null
const productionPassed = production?.id === 'DB-KHATA-01' &&
  Object.keys(production.expected ?? {}).length === 2 &&
  ['cash', 'payable'].every(account => typeof production.expected[account] === 'string' &&
    production.expected[account] === production.posted?.[account] && production.reversed?.[account] === '0') &&
  production.stockMinor === '500000000'
const settlement = production?.settlement
const settlementPassed = settlement?.id === 'DB-KHATA-02' && settlement.persistedVouchers === 3 &&
  settlement.saleDate === '2025-12-31' && settlement.receiptDate === '2026-01-02' &&
  settlement.yearEnd?.cash === '0' && settlement.yearEnd?.receivable === '37035' &&
  settlement.partial?.cash === '13700' && settlement.partial?.receivable === '23335' &&
  settlement.reversed?.cash === '0' && settlement.reversed?.receivable === '37035'
const changedScopeFile = 'evidence/browser/change-scope.json'
const changedScope = existsSync(changedScopeFile) ? JSON.parse(readFileSync(changedScopeFile, 'utf8')) : null
const changePassed = GITHUB_EVENT_NAME === 'schedule' || (changedScope?.sha === GITHUB_SHA &&
  /^[a-f0-9]{40}$/u.test(changedScope?.base ?? '') && Array.isArray(changedScope?.errors) &&
  changedScope.errors.length === 0)
const relayFile = 'evidence/database/relay-policy.json'
const relay = existsSync(relayFile) ? JSON.parse(readFileSync(relayFile, 'utf8')) : null
const partySharingFile = 'evidence/database/party-sharing-policy.json'
const partySharing = existsSync(partySharingFile) ? JSON.parse(readFileSync(partySharingFile, 'utf8')) : null
const partySharingPassed = partySharing?.id === 'DB-PARTY-SHARING-01' && partySharing.passed === true &&
  ['ownerScope','recipientConsent','revocation','unchangedFinancialData','partyLifecycle'].every(key => partySharing[key] === true)
const sellerFile = 'evidence/database/lottery-row-storage.json'
const seller = existsSync(sellerFile) ? JSON.parse(readFileSync(sellerFile, 'utf8')) : null
const sellerPassed = seller?.id === 'DB-LOTTERY-SELLER-FINAL-01' && seller.passed === true &&
  ['draftNotPosted','replay','atomicCorrection','distinctReceipts','ownerScope'].every(key => seller[key] === true)
const passed = sellerPassed && partySharingPassed && relay?.id === 'DB-RELAY-01' && relay.passed === true && changePassed && settlementPassed && productionPassed && BROWSER_RESULT === 'success' && DATABASE_RESULT === 'success' &&
  existsSync('evidence/browser/evidence.json') && existsSync('evidence/database/database-evidence.json')
const report = {
  repository: GITHUB_REPOSITORY, sha: GITHUB_SHA, branch: GITHUB_REF_NAME,
  runId: GITHUB_RUN_ID, attempt: GITHUB_RUN_ATTEMPT, trigger: GITHUB_EVENT_NAME, runUrl,
  timeIST: new Intl.DateTimeFormat('en-IN', { dateStyle: 'long', timeStyle: 'long', timeZone: 'Asia/Kolkata' }).format(),
  gates: { registeredBrowser: BROWSER_RESULT, isolatedPostgreSQL: DATABASE_RESULT },
  changedScope, relay, partySharing, seller, browser: [], accounting: [], khataProduction: production, certification: passed ? 'isolated scope passed' : 'isolated scope failed',
}
const browserFile = 'evidence/browser/evidence.json'
if (existsSync(browserFile)) {
  const data = JSON.parse(readFileSync(browserFile, 'utf8'))
  if (data.sha !== GITHUB_SHA) throw new Error('Browser evidence SHA differs from the workflow SHA')
  report.browser = data.results
}
const accountingFile = 'evidence/database/database-evidence.json'
if (existsSync(accountingFile)) report.accounting = JSON.parse(readFileSync(accountingFile, 'utf8'))
report.accountingSeed = report.accounting.reconciliation?.find(row => row.kind === 'seed-started')?.seed ?? KHATA_ACCOUNTING_SEED ?? null
mkdirSync('manifest', { recursive: true })
writeFileSync('manifest/manifest.json', JSON.stringify(report, null, 2) + '\n')
const blocks = ['## Khata Full Web E2E', '', `- SHA: \`${GITHUB_SHA}\``, `- Run: ${runUrl}`,
  `- Time: ${report.timeIST}`, `- Status: ${report.certification}`, `- Browser: ${BROWSER_RESULT}`,
  `- Disposable PostgreSQL: ${DATABASE_RESULT}`, `- Khata production reconciliation: ${productionPassed ? 'pass' : 'failed or missing'}`, `- Settlement: ${settlementPassed ? 'pass' : 'failed or missing'}`, `- Seed: ${report.accountingSeed}`,
  `- Lottery party sharing: ${partySharingPassed ? 'pass' : 'failed or missing'}`,
  '- Managed Google, live financial writes and physical Android were outside this run.']
if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, blocks.join('\n') + '\n', { flag: 'a' })
if (!passed) {
  console.log(`::error title=Khata Web E2E failed::Browser=${BROWSER_RESULT}, database=${DATABASE_RESULT}, SHA=${GITHUB_SHA}, run=${runUrl}. See artifact and job status for missing or failed evidence.`)
  process.exitCode = 1
}
