import { fullAppCoverage } from './coverage-manifest'
import { ledgerRows } from '../accounting/ledger-model'
import type { Report, Voucher } from '../accounting/model'
import { khataProjection } from '../customer-view/relay/source'
import type { Entry } from '../daily-ledger/journal'
import { dailyChecks, dailyFixture } from './daily-synthetic'
import { emptyPartyDetails } from '../demo/master-model'
import { runLotterySyntheticQuality } from './lottery-synthetic'
import type { SyntheticCheck } from './relay-synthetic'

const company = '11111111-1111-4111-8111-111111111111'
const party = '22222222-2222-4222-8222-222222222222'
const day = '2026-12-19'
const scope = { module: 'khata' as const, company, party, companyName: 'Fixture book', partyName: 'Fixture party' }
const fields = { party_id: party, party_name: scope.partyName, effective_date: day, note: 'Fixture only', reversed: false }
export type FixtureRecords = { book: Report; daily: Entry[] }

function fixtureRecords(seed: number): FixtureRecords {
  const selected = { ...emptyPartyDetails, id: party, company, name: scope.partyName, kind: 'customer' as const, receivable: String(205100 + 2 * seed), payable: '0' }
  const sale: Voucher = { ...fields, id: 'old-bill', kind: 'sale', reference: 'B19', amount_minor: String(255100 + 3 * seed), debit_account: 'receivable', credit_account: 'sales' }
  const receipt: Voucher = { ...fields, id: 'old-receipt', kind: 'receipt', reference: 'R19', amount_minor: String(50000 + seed), debit_account: 'cash', credit_account: 'receivable' }
  return { book: { entries: [sale, receipt], parties: [selected], balances: {}, ledger_balances: {}, count: 2, as_of: day }, daily: dailyFixture(seed) }
}

function reopenLedger(records: FixtureRecords, seed: number): SyntheticCheck[] {
  // Preserve a persisted JSON book roundtrip (including JSON format semantics).
  const serializedBook = JSON.stringify(records.book)
  const restored: Report = JSON.parse(serializedBook)
  const after = ledgerRows(restored, day)
  return [
    { field: 'Khata canonical stored book', expected: 'MATCH', actual: JSON.stringify(restored) === JSON.stringify(fixtureRecords(seed).book) ? 'MATCH' : 'CHANGED' },
    { field: 'old voucher IDs', expected: 'old-bill,old-receipt', actual: after.rows.map(row => row.id).join(',') },
    { field: 'bills paise', expected: String(255100 + 3 * seed), actual: String(after.bills) },
    { field: 'receipts paise', expected: String(50000 + seed), actual: String(after.payments) },
    { field: 'closing paise', expected: String(205100 + 2 * seed), actual: String(after.closing) },
  ]
}

function customerProjection(records: FixtureRecords, seed: number): SyntheticCheck[] {
  const snapshot = {
    companies: [{ id: company, name: scope.companyName }],
    parties: records.book.parties.map(row => ({ ...emptyPartyDetails, ...row, company })),
    entries: [
      ...records.book.entries.map(row => ({ ...row, company })),
      { ...records.book.entries[0], company, id: 'foreign-bill', party_id: '33333333-3333-4333-8333-333333333333' },
    ],
    expenses: [],
  }
  const output = khataProjection(snapshot, scope)
  return [
    { field: 'selected party', expected: party, actual: output.scope.party },
    { field: 'same two voucher origins', expected: 'old-bill:receivable,old-receipt:receivable', actual: output.rows.map(row => row.id).sort((left, right) => left.localeCompare(right, 'en')).join(',') },
    { field: 'shared balance paise', expected: String(205100 + 2 * seed), actual: String(output.rows.reduce((sum, row) => sum + BigInt(row.amount), 0n)) },
  ]
}

const cases = [
  ['khata.ledger.fixture-reopen', reopenLedger],
  ['khata.customer.fixture-projection', customerProjection],
  ['daily-ledger.wallet-budget-dues.fixture', (records: FixtureRecords, seed: number) => dailyChecks(records.daily, seed)],
] as const

const unverified = [
  'signed-upgrade-with-persisted-accounting',
  'physical-offline-save-and-reopen',
  'pdf-render-and-share',
  'approved-hosted-link-receive-and-ack',
  'khata-masters-inventory-and-voucher-corrections',
  'daily-ledger-physical-storage-and-all-controls',
  'backup-preview-and-restore',
  'all-enabled-module-regressions',
  'actual-database-durable-save-and-independent-readback',
  'security-tenant-denial-and-rollback',
] as const

export async function runKhataFullSynthetic(signal?: AbortSignal, progress?: (complete: number, planned: number) => void, seed = 0, saved?: FixtureRecords) {
  if (!Number.isInteger(seed) || seed < 0 || seed > 10000) throw new Error('QA_FIXTURE_SEED_INVALID')
  const records = saved ?? fixtureRecords(seed)
  let last = 0
  let lotteryTotal = 0
  const lottery = await runLotterySyntheticQuality(signal, (complete, planned) => {
    last = complete
    lotteryTotal = planned
    progress?.(complete, planned + cases.length)
  }, seed)
  const khata = cases.map(([id, run]) => {
    if (signal?.aborted) return { id, verdict: 'NOT_RUN' as const, checks: [] }
    try {
      const checks = run(records, seed)
      return { id, verdict: checks.length && checks.every(check => check.actual === check.expected) ? 'PASS' as const : 'FAIL' as const, checks }
    } catch {
      return { id, verdict: 'FAIL' as const, checks: [{ field: 'fixture execution', expected: 'completed', actual: 'fixture error' }] }
    } finally {
      progress?.(++last, lotteryTotal + cases.length)
    }
  })
  let fixtureStatus: 'CANCELLED' | 'PASS' | 'FAIL' = 'FAIL'
  if (signal?.aborted || lottery.status === 'CANCELLED') fixtureStatus = 'CANCELLED'
  else if (lottery.status === 'PASS' && khata.every(row => row.verdict === 'PASS')) fixtureStatus = 'PASS'
  const coverage = fullAppCoverage()
  return {
    schema: 4,
    coverage,
    scope: 'khata-lottery-daily-ledger-fixtures',
    seed,
    records,
    fixtureStatus,
    acceptance: fixtureStatus === 'FAIL' || coverage.mappingGate === 'FAIL' ? 'FAIL' : 'INCOMPLETE',
    results: [...lottery.results, ...khata],
    acceptanceChecks: unverified.map(id => ({ id, verdict: 'NOT_RUN' as const })),
  }
}
