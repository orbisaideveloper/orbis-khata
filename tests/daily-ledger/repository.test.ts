import { householdRemovalPlan, visibleHouseholdLedger } from '../../src/daily-ledger/household-removal'
// @vitest-environment node
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import fc from 'fast-check'
import type { SqlitePort } from '../../src/local-db/sqlite-repository'
import { createDailyLedgerDriveWorkflow } from '../../src/daily-ledger/drive-workflow'
import { budgets } from '../../src/daily-ledger/budget'
import { projectBusinessRows } from '../../src/daily-ledger/business-accounts'
import { exportDailyLedgerArchive, openDailyLedgerArchive, sha256 } from '../../src/daily-ledger/backup'
import { financialBackupCodec, generateFinancialBackupKey } from '../../src/sync/financial-backup'
import { today } from '../../src/accounting/model'
import { householdView } from '../../src/daily-ledger/household'
import { openDailyLedger } from '../../src/daily-ledger/repository'
import { openNativeCategoryMaster } from '../../src/daily-ledger/native-category-master'
import { monthlyReport } from '../../src/daily-ledger/monthly-report'
import { envelope, normalize, parseAmount, post, summarize, type Command } from '../../src/daily-ledger/journal'

const owner = '11111111-1111-7111-8111-111111111111'
const date = '2026-11-27'
const base = { version: 1, date, note: '' } as const
const cash = { ...base, id: '22222222-2222-4222-8222-222222222222', kind: 'income', wallet: 'cash', amountMinor: '10000' } as const
const transfer = () => ({ ...base, id: crypto.randomUUID(), kind: 'transfer', from: 'cash', to: 'bank', amountMinor: '2500' }) as const
const reversal = (originalId: string): Command => ({ ...base, id: crypto.randomUUID(), kind: 'reversal', originalId })
const codec = {
  async seal(value: string, aad: string) { return new TextEncoder().encode(JSON.stringify([aad, value])) },
  async unseal(value: Uint8Array, aad: string) {
    const [scope, body]: [string, string] = JSON.parse(new TextDecoder().decode(value))
    if (scope !== aad) throw new Error('WRONG_SCOPE')
    return body
  },
}
const noop = () => {}
let directory: string | undefined
let raw: DatabaseSync | undefined
afterEach(() => {
  vi.useRealTimers()
  raw?.close()
  if (directory) rmSync(directory, { recursive: true, force: true })
  raw = directory = undefined
})

function sqlite(path = ':memory:', intercept: (statement: string) => void = noop): SqlitePort {
  const sql = new DatabaseSync(path, { enableForeignKeyConstraints: true })
  raw = sql
  return {
    async run(statement, params = []) {
      intercept(statement)
      return { changes: Number(sql.prepare(statement).run(...params).changes) }
    },
    async get<T extends object>(statement: string, params: Parameters<SqlitePort['get']>[1] = []) {
      return sql.prepare(statement).get(...params) as T | undefined
    },
    async all<T extends object>(statement: string, params: Parameters<SqlitePort['all']>[1] = []) {
      return sql.prepare(statement).all(...params) as T[]
    },
    async transaction(action) {
      sql.exec('BEGIN')
      try {
        const value = await action()
        sql.exec('COMMIT')
        return value
      } catch (error) {
        sql.exec('ROLLBACK')
        throw error
      }
    },
  }
}

it('balances randomized income, expense and transfer postings in exact minor units', () => {
  fc.assert(fc.property(fc.integer({ min: 1, max: 999999999999 }), (amount) => {
    const amountMinor = String(amount)
    for (const input of [{ ...cash, amountMinor }, { ...cash, amountMinor, kind: 'expense' as const }, { ...transfer(), amountMinor }]) {
      const command = normalize(input)
      const entry = post(command)
      expect(entry.postings.map(row => row.id)).toEqual(envelope(owner, command).childIds)
      expect(entry.postings.reduce((sum, row) => sum + BigInt(row.delta), 0n)).toBe(0n)
    }
  }))
  expect(parseAmount('১০.১৫')).toBe('1015')
  expect(parseAmount('१२३.४५')).toBe('12345')
  expect(() => normalize({ ...cash, date: '2026-02-30' })).toThrow()
  expect(() => normalize({ ...cash, amountMinor: '0' })).toThrow()
  expect(() => normalize({ ...transfer(), to: 'cash' })).toThrow()
})

it('keeps transfers out of income and expense and compensates only once', async () => {
  const ledger = await openDailyLedger(sqlite(), codec, owner, noop)
  await ledger.save(cash)
  const original = transfer()
  await ledger.save(original)
  expect(summarize(await ledger.list(), date)).toEqual({
    balance: { cash: 7500n, bank: 2500n }, month: { income: 10000n, expense: 0n }, day: { income: 10000n, expense: 0n },
  })
  await ledger.save(reversal(original.id))
  await expect(ledger.save(reversal(original.id))).rejects.toThrow()
  expect(summarize(await ledger.list(), date).balance).toEqual({ cash: 10000n, bank: 0n })
  expect(await ledger.list()).toHaveLength(3)
})

it('rolls back both rows when the outbox or identity check fails mid-write', async () => {
  let authorized = true
  let diskFailure = true
  const db = sqlite(':memory:', statement => {
    if (!statement.startsWith('INSERT INTO personal_ledger_outbox_v1')) return
    if (diskFailure) throw new Error('DISK_FAILURE')
    authorized = false
  })
  const ledger = await openDailyLedger(db, codec, owner, () => {
    if (!authorized) throw new Error('ACTOR_CHANGED')
  })
  await expect(ledger.save(cash)).rejects.toThrow('DISK_FAILURE')
  diskFailure = false
  await expect(ledger.save(cash)).rejects.toThrow('ACTOR_CHANGED')
  expect(await db.get('SELECT count(*) AS count FROM personal_ledger_outbox_v1')).toMatchObject({ count: 0 })
  expect(await db.get('SELECT count(*) AS count FROM personal_ledger_journal_v1')).toMatchObject({ count: 0 })
})

it('survives restart and lost acknowledgement without duplicates; enforces owner isolation', async () => {
  directory = mkdtempSync(join(tmpdir(), 'orbis-ledger-'))
  const file = join(directory, 'synthetic.db')
  const old = await openDailyLedger(sqlite(file), codec, owner, noop)
  const saved = await old.save(cash)
  raw?.close()
  const db = sqlite(file)
  const recovered = await openDailyLedger(db, codec, owner, noop)
  expect(await recovered.save(cash)).toEqual(saved)
  await expect(recovered.save({ ...cash, amountMinor: '10001' })).rejects.toThrow('DAILY_RETRY_CONFLICT')
  const other = await openDailyLedger(db, codec, crypto.randomUUID(), noop)
  expect(await other.list()).toEqual([])
  await expect(other.save(reversal(cash.id))).rejects.toThrow('DAILY_REVERSAL_INVALID')
  expect(await recovered.list()).toEqual([saved])
  expect(await db.get('SELECT count(*) AS count FROM personal_ledger_outbox_v1')).toMatchObject({ count: 1 })
})

it('keeps plan revisions non-financial and attributes expense corrections to their period', async () => {
  const ledger = await openDailyLedger(sqlite(), codec, owner, noop)
  const plan = { ...base, kind: 'budget', date: '2026-11-01', category: 'food' } as const
  await ledger.save({ ...plan, id: crypto.randomUUID(), amountMinor: '500' })
  expect((await ledger.save({ ...plan, id: crypto.randomUUID(), amountMinor: '1000' })).postings).toEqual([])
  const expense = { ...base, kind: 'expense', category: 'food', wallet: 'cash' } as const
  await ledger.save({ ...expense, id: crypto.randomUUID(), date: '2026-10-03', amountMinor: '300' })
  const latest = { ...expense, id: crypto.randomUUID(), amountMinor: '1100' }
  await ledger.save(latest)
  expect(budgets(await ledger.list(), date)[0]).toMatchObject({
    category: 'food', limit: 1000n, actual: 1100n, previous: 300n, remaining: -100n,
  })
  await ledger.save(reversal(latest.id))
  const entries = await ledger.list()
  expect(budgets(entries, date)[0]).toMatchObject({ actual: 0n, previous: 300n, remaining: 1000n })
  expect(summarize(entries, date).balance.cash).toBe(-300n)
})

const person = (name: string) => ({ ...base, id: crypto.randomUUID(), kind: 'person', name }) as const
const bill = () => ({
  ...base, id: crypto.randomUUID(), kind: 'bill', billType: 'electricity', category: 'home',
  dueDate: '2026-11-30', amountMinor: '50000',
}) as const

it('tracks both loan directions per person without treating principal or repayments as income or expense', async () => {
  const ledger = await openDailyLedger(sqlite(), codec, owner, noop)
  const party = person('Synthetic person')
  const borrowed = { ...base, kind: 'borrow', id: crypto.randomUUID(), personId: party.id, wallet: 'cash', amountMinor: '50000' } as const
  const lent = { ...borrowed, kind: 'lend', id: crypto.randomUUID(), wallet: 'bank', amountMinor: '30000' } as const
  const payment = (obligationId: string, wallet: 'cash' | 'bank', amountMinor: string) => ({
    ...base, kind: 'loanRepay', id: crypto.randomUUID(), obligationId, wallet, amountMinor,
  }) as const
  await ledger.save(party)
  await ledger.save(borrowed)
  await ledger.save(lent)
  const repaid = payment(borrowed.id, 'cash', '20000')
  await ledger.save(repaid)
  await ledger.save(payment(lent.id, 'bank', '5000'))
  await expect(ledger.save(payment(lent.id, 'bank', '25001'))).rejects.toThrow('DAILY_SETTLEMENT_LIMIT')
  await expect(ledger.save(reversal(borrowed.id))).rejects.toThrow('DAILY_SETTLEMENT_EXISTS')
  const entries = await ledger.list()
  expect(householdView(entries, date).loans).toEqual(expect.arrayContaining([
    expect.objectContaining({ command: borrowed, paid: 20000n, reversed: false }),
    expect.objectContaining({ command: lent, paid: 5000n, reversed: false }),
  ]))
  expect(summarize(entries, date)).toEqual({
    balance: { cash: 30000n, bank: -25000n }, month: { income: 0n, expense: 0n }, day: { income: 0n, expense: 0n },
  })
  expect(budgets(entries, date).every(row => row.actual === 0n)).toBe(true)
  expect(entries.every(entry => entry.postings.reduce((sum, row) => sum + BigInt(row.delta), 0n) === 0n)).toBe(true)
  await ledger.save(reversal(repaid.id))
  await ledger.save(reversal(borrowed.id))
  expect(householdView(await ledger.list(), date).loans.find(row => row.command.id === borrowed.id)).toMatchObject({
    paid: 0n, reversed: true,
  })
})

it('keeps bill creation neutral and uses only actual partial payments and reversals in the budget', async () => {
  const ledger = await openDailyLedger(sqlite(), codec, owner, noop)
  const obligation = bill()
  const record = await ledger.save(obligation)
  expect(record.postings).toEqual([])
  expect(summarize(await ledger.list(), date).balance.cash).toBe(0n)
  const payment = { ...base, id: crypto.randomUUID(), kind: 'billPay', wallet: 'cash', obligationId: obligation.id,
    amountMinor: '20000' } as const
  const first = await ledger.save(payment)
  expect(await ledger.save(payment)).toEqual(first)
  await expect(ledger.save({ ...payment, id: crypto.randomUUID(), date: '2026-11-26' })).rejects.toThrow('DAILY_REFERENCE_INVALID')
  await expect(ledger.save({ ...payment, id: crypto.randomUUID(), amountMinor: '30001' })).rejects.toThrow('DAILY_SETTLEMENT_LIMIT')
  const settle = { ...payment, id: crypto.randomUUID(), amountMinor: '30000' } as const
  await ledger.save(settle)
  let entries = await ledger.list()
  expect(householdView(entries, date).billRows[0]).toMatchObject({ paid: 50000n })
  expect(budgets(entries, date).find(row => row.category === 'home')?.actual).toBe(50000n)
  expect(summarize(entries, date)).toMatchObject({ balance: { cash: -50000n }, month: { expense: 50000n } })
  await ledger.save(reversal(payment.id))
  entries = await ledger.list()
  expect(householdView(entries, date).billRows[0]).toMatchObject({ paid: 30000n })
  expect(budgets(entries, date).find(row => row.category === 'home')?.actual).toBe(30000n)
  expect(summarize(entries, date).month.expense).toBe(30000n)
})

it('rejects a backdated payment that would exceed principal before a later reversal', async () => {
  const ledger = await openDailyLedger(sqlite(), codec, owner, noop)
  const obligation = { ...bill(), date: '2026-11-01' }
  await ledger.save(obligation)
  const payment = { ...base, id: crypto.randomUUID(), date: '2026-11-04', kind: 'billPay', wallet: 'bank',
    obligationId: obligation.id, amountMinor: '50000' } as const
  await ledger.save(payment)
  await ledger.save({ ...reversal(payment.id), date: '2026-11-20' })
  await expect(ledger.save({ ...payment, id: crypto.randomUUID(), date: '2026-11-05' })).rejects.toThrow('DAILY_SETTLEMENT_LIMIT')
  await expect(ledger.save({ ...reversal(obligation.id), date: '2026-11-19' })).rejects.toThrow('DAILY_SETTLEMENT_EXISTS')
  await ledger.save({ ...payment, id: crypto.randomUUID(), date: '2026-11-20' })
  expect(householdView(await ledger.list(), '2026-11-21').billRows[0]).toMatchObject({ paid: 50000n })
})

it('commits a scoped bill payment only once after an outbox failure and restart', async () => {
  directory = mkdtempSync(join(tmpdir(), 'orbis-household-'))
  const path = join(directory, 'synthetic.db')
  let fail = false
  const db = sqlite(path, statement => {
    if (fail && statement.startsWith('INSERT INTO personal_ledger_outbox_v1')) throw new Error('INJECTED_DISK_FAILURE')
  })
  const ledger = await openDailyLedger(db, codec, owner, noop)
  const obligation = bill()
  await ledger.save(obligation)
  const payment = { ...base, id: crypto.randomUUID(), kind: 'billPay', obligationId: obligation.id,
    wallet: 'bank', amountMinor: '10000' } as const
  fail = true
  await expect(ledger.save(payment)).rejects.toThrow('INJECTED_DISK_FAILURE')
  expect(await ledger.list()).toHaveLength(1)
  raw?.close()
  const reopened = sqlite(path)
  const recovered = await openDailyLedger(reopened, codec, owner, noop)
  const newOwner = await openDailyLedger(reopened, codec, crypto.randomUUID(), noop)
  await expect(newOwner.save(payment)).rejects.toThrow('DAILY_REFERENCE_INVALID')
  const saved = await recovered.save(payment)
  expect(await recovered.save(payment)).toEqual(saved)
  await expect(recovered.save({ ...payment, amountMinor: '10001' })).rejects.toThrow('DAILY_RETRY_CONFLICT')
  expect(await recovered.list()).toHaveLength(2)
  expect(await reopened.get('SELECT count(*) AS count FROM personal_ledger_outbox_v1')).toMatchObject({ count: 2 })
  expect(await newOwner.list()).toEqual([])
})

it('prevents a second recurring occurrence even after the original is reversed', async () => {
  const day = today()
  const ledger = await openDailyLedger(sqlite(), codec, owner, noop)
  const series = { ...bill(), date: day, kind: 'billSeries', dueDate: day.slice(0, 7) + '-28' } as const
  const issue = { ...base, date: day, id: crypto.randomUUID(), kind: 'billOccurrence', seriesId: series.id } as const
  await ledger.save(series)
  const issued = await ledger.save(issue)
  expect(await ledger.save(issue)).toEqual(issued)
  await expect(ledger.save({ ...issue, id: crypto.randomUUID() })).rejects.toThrow('DAILY_OCCURRENCE_EXISTS')
  const cancelled = { ...reversal(issue.id), date: day }
  expect((await ledger.save(cancelled)).postings).toEqual([])
  expect((await ledger.save(cancelled)).postings).toEqual([])
  await expect(ledger.save({ ...issue, id: crypto.randomUUID() })).rejects.toThrow('DAILY_OCCURRENCE_EXISTS')
  expect(householdView(await ledger.list(), day).billRows[0]).toMatchObject({ reversed: true })
})

it('links a single corrected obligation to its reversal and rejects a replacement before the reversal date', async () => {
  const ledger = await openDailyLedger(sqlite(), codec, owner, noop)
  const old = { ...bill(), date: '2026-11-02' }
  const replacement = { ...old, id: crypto.randomUUID(), correctionOf: old.id, amountMinor: '49000' }
  await ledger.save(old)
  await expect(ledger.save(replacement)).rejects.toThrow('DAILY_CORRECTION_INVALID')
  await ledger.save({ ...reversal(old.id), date: '2026-11-10' })
  await expect(ledger.save(replacement)).rejects.toThrow('DAILY_CORRECTION_INVALID')
  const timely = { ...replacement, date: '2026-11-10' }
  expect((await ledger.save(timely)).command).toEqual(timely)
  expect((await ledger.save(timely)).command).toEqual(timely)
  await expect(ledger.save({ ...timely, id: crypto.randomUUID() })).rejects.toThrow('DAILY_CORRECTION_INVALID')
  expect(householdView(await ledger.list(), date).billRows.map(row => [row.command.id, row.reversed])).toEqual([
    [timely.id, false], [old.id, true],
  ])
  expect(summarize(await ledger.list(), date).balance.cash).toBe(0n)
})

const backupCipher = financialBackupCodec('orbis.khata.daily-ledger.backup.v1')

it('round-trips every financial lineage and durable outbox through encrypted SQLite recovery', async () => {
  directory = mkdtempSync(join(tmpdir(), 'orbis-ledger-backup-'))
  const sourcePath = join(directory, 'source.db')
  const destination = join(directory, 'destination.db')
  const source = await openDailyLedger(sqlite(sourcePath), codec, owner, noop)
  const day = today()
  const header = { ...base, date: day }
  const id = () => crypto.randomUUID()
  const samplePerson = { ...person('Synthetic backup person'), date: day }
  const loan = { ...header, id: id(), kind: 'lend', personId: samplePerson.id, wallet: 'cash', amountMinor: '5000' } as const
  const borrowed = { ...loan, id: id(), kind: 'borrow', wallet: 'bank', amountMinor: '7000' } as const
  const recurring = { ...bill(), date: day, kind: 'billSeries', dueDate: day.slice(0, 7) + '-28' } as const
  const issue = { ...header, id: id(), kind: 'billOccurrence', seriesId: recurring.id } as const
  const partial = { ...header, id: id(), kind: 'billPay', obligationId: issue.id, wallet: 'bank', amountMinor: '950' } as const
  const expense = { ...header, id: id(), kind: 'expense', category: 'food', wallet: 'cash', amountMinor: '101' } as const
  const initialBudget = { ...header, date: day.slice(0, 7) + '-01', id: id(), kind: 'budget',
    category: 'home', amountMinor: '9900' } as const
  const entries: Command[] = [
    { ...cash, date: day, note: 'Synthetic backup private note' },
    { ...transfer(), date: day },
    expense,
    { ...reversal(expense.id), date: day },
    initialBudget,
    { ...initialBudget, id: id(), amountMinor: '12000' },
    samplePerson, loan, borrowed,
    { ...header, id: id(), kind: 'loanRepay', obligationId: loan.id, wallet: 'bank', amountMinor: '2400' },
    { ...header, id: id(), kind: 'loanRepay', obligationId: borrowed.id, wallet: 'cash', amountMinor: '900' },
    { ...bill(), date: day, dueDate: day },
    recurring, issue, partial,
    { ...reversal(partial.id), date: day },
    { ...partial, id: id(), amountMinor: '700', correctionOf: partial.id },
  ]
  for (const command of entries) await source.save(command)
  const prior = await source.list()
  const key = generateFinancialBackupKey()
  const archive = await source.exportBackup(key)
  const verified = await source.verifyBackup(archive, key)
  expect(verified.scope).toEqual({ orbisIdentityId: owner, scopeKind: 'personal_ledger', scopeId: owner })
  expect(verified.snapshot).toMatchObject({ journalRows: entries.length, outboxRows: entries.length })
  expect(new TextDecoder().decode(archive)).not.toContain('Synthetic backup')
  expect(await source.exportBackup(key)).not.toEqual(archive)
  const originalPayload = await openDailyLedgerArchive(owner, archive, key)
  const driveEmail = 'ledger-integration@example.test'
  const versions: { id: string; size: string; createdTime: string }[] = []
  const copies = new Map<string, Uint8Array<ArrayBuffer>>()
  const drive = {
    accountEmail: async () => driveEmail,
    history: async () => [...versions],
    async latest(version: { id: string }) {
      const bytes = copies.get(version.id)
      if (!bytes) throw new Error('SYNTHETIC_MISSING_FILE')
      return bytes.slice()
    },
    async uploadPending(data: Uint8Array<ArrayBuffer>) {
      const file = { id: crypto.randomUUID(), size: String(data.byteLength), createdTime: new Date().toISOString() }
      copies.set(file.id, data.slice())
      versions.unshift(file)
      return file
    },
  }
  const useDrive = (ledger: typeof source) => createDailyLedgerDriveWorkflow({
    authorize: async () => noop,
    recovery: async () => ({
      email: driveEmail, key: Array.from(key, byte => byte.toString(16).padStart(2, '0')).join(''),
    }),
    connect: async () => drive,
    exportArchive: ledger.exportBackup,
    verifyArchive: ledger.verifyBackup,
    previewRestore: ledger.previewRestore,
    restoreArchive: ledger.restoreBackup,
  }, () => true)
  const sender = useDrive(source)
  expect(await sender.backup(false, noop)).toEqual(verified)
  expect(await sender.backup(true, noop)).toEqual(verified)
  expect(versions).toHaveLength(1)
  const uploadedCopy = copies.get(versions[0].id)!
  expect(uploadedCopy).not.toEqual(archive)
  expect(await openDailyLedgerArchive(owner, uploadedCopy, key)).toEqual(originalPayload)
  expect(originalPayload.rows.map(row => row.entry.command.id)).toEqual(entries.map(command => command.id))
  raw?.close()

  // The destination codec represents another hardware key with the same owner AAD contract.
  const anotherDevice = {
    async seal(value: string, aad: string) { return codec.seal(value, 'replacement:' + aad) },
    async unseal(value: Uint8Array, aad: string) { return codec.unseal(value, 'replacement:' + aad) },
  }
  const target = await openDailyLedger(sqlite(destination), anotherDevice, owner, noop)
  const receiver = useDrive(target)
  const history = await receiver.history()
  expect(history.files).toEqual(versions)
  expect(await receiver.preview(history.files[0].id, history.email)).toMatchObject({
    preview: { toRestore: entries.length, newerLocalRows: 0 },
  })
  expect(await target.list()).toEqual([])
  expect(await receiver.confirmRestore()).toEqual({ inserted: entries.length, alreadyPresent: 0 })
  const restored = await target.list()
  expect(restored).toEqual(prior)
  expect(summarize(restored, day)).toEqual(summarize(prior, day))
  expect(budgets(restored, day)).toEqual(budgets(prior, day))
  const household = householdView(restored, day)
  expect(household).toEqual(householdView(prior, day))
  expect(household.loans).toEqual(expect.arrayContaining([
    expect.objectContaining({ command: loan, paid: 2400n }),
    expect.objectContaining({ command: borrowed, paid: 900n }),
  ]))
  expect(household.billRows.find(row => row.command.id === issue.id)).toMatchObject({ paid: 700n, amountMinor: '50000' })
  const targetCopy = await openDailyLedgerArchive(owner, await target.exportBackup(key), key)
  expect(targetCopy.rows).toEqual(originalPayload.rows)
  expect(targetCopy.manifest).toEqual(verified)
  raw?.close()

  const reopened = await openDailyLedger(sqlite(destination), anotherDevice, owner, noop)
  expect(await reopened.restoreBackup(archive, key)).toEqual({ inserted: 0, alreadyPresent: entries.length })
  const last = entries.at(-1)!
  expect(await reopened.save(last)).toEqual(restored.find(entry => entry.command.id === last.id))
  expect(await reopened.list()).toEqual(prior)
})

it('preserves a valid prefix after an interrupted restore and appends missing rows exactly once', async () => {
  const key = generateFinancialBackupKey()
  let writes = 0
  const db = sqlite(':memory:', statement => {
    if (writes > 0 && statement.startsWith('INSERT INTO personal_ledger_outbox_v1') && ++writes === 3) {
      throw new Error('INJECTED_RESTORE_FAILURE')
    }
  })
  const ledger = await openDailyLedger(db, codec, owner, noop)
  await ledger.save(cash)
  const older = await ledger.exportBackup(key)
  const olderSnapshot = await openDailyLedgerArchive(owner, older, key)
  const next = [post(normalize(transfer())), post(normalize(transfer()))]
  // Build an archive representing an exact prefix followed by two valid journal/outbox pairs.
  const extra = await Promise.all(next.map(async entry => {
    const wire = JSON.stringify(envelope(owner, entry.command, entry.postings.length))
    return { entry, wire, digest: await sha256(wire) }
  }))
  const newer = await exportDailyLedgerArchive(owner, [...olderSnapshot.rows, ...extra], key)
  const before = await ledger.list()
  writes = 1
  await expect(ledger.restoreBackup(newer, key)).rejects.toThrow('INJECTED_RESTORE_FAILURE')
  expect(await ledger.list()).toEqual(before)
  expect(await db.get('SELECT count(*) AS total FROM personal_ledger_outbox_v1')).toEqual({ total: 1 })
  expect(await ledger.verifyBackup(older, key)).toEqual(olderSnapshot.manifest)
  writes = 0
  await expect(ledger.restoreBackup(newer, key)).resolves.toEqual({ inserted: 2, alreadyPresent: 1 })
  await expect(ledger.restoreBackup(older, key)).resolves.toEqual({ inserted: 0, alreadyPresent: 1 })
  const after = await ledger.list()
  expect(after).toHaveLength(3)
  const divergent = await exportDailyLedgerArchive(owner, [olderSnapshot.rows[0], extra[1]], key)
  await expect(ledger.restoreBackup(divergent, key)).rejects.toThrow('DAILY_BACKUP_HISTORY_CONFLICT')
  expect(await ledger.list()).toEqual(after)
})

it('rejects malformed, forged, truncated and wrong-key snapshots before touching data', async () => {
  const key = generateFinancialBackupKey()
  const db = sqlite()
  const ledger = await openDailyLedger(db, codec, owner, noop)
  await ledger.save(cash)
  const other = await openDailyLedger(db, codec, crypto.randomUUID(), noop)
  const valid = await ledger.exportBackup(key)
  const prior = await ledger.list()
  const { rows, manifest } = await openDailyLedgerArchive(owner, valid, key)
  const snapshot = { schemaVersion: 1, protocolVersion: 1, rows }
  const forge = (metadata: unknown, content: unknown) => backupCipher.encrypt(owner, { manifest: metadata, snapshot: content }, key)
  await expect(other.restoreBackup(valid, key)).rejects.toThrow('FINANCIAL_BACKUP_CONTENT_INVALID')
  await expect(ledger.restoreBackup(valid, generateFinancialBackupKey())).rejects.toThrow()
  const corrupt = valid.slice()
  corrupt[corrupt.length - 1] ^= 1
  await expect(ledger.restoreBackup(corrupt, key)).rejects.toThrow()
  await expect(ledger.restoreBackup(valid.slice(0, 10), key)).rejects.toThrow('FINANCIAL_BACKUP_ARCHIVE_INVALID')
  const wrongScope = await forge({ ...manifest, scope: { ...manifest.scope, scopeKind: 'company' } }, snapshot)
  await expect(ledger.restoreBackup(wrongScope, key)).rejects.toThrow('DAILY_BACKUP_MANIFEST_INVALID')
  for (const content of [{ ...snapshot, schemaVersion: 3 }, { ...snapshot, protocolVersion: 2 }]) {
    await expect(ledger.restoreBackup(await forge(manifest, content), key)).rejects.toThrow('DAILY_BACKUP_VERSION_UNSUPPORTED')
  }
  await expect(ledger.restoreBackup(await forge(manifest, { ...snapshot, schemaVersion: 2 }), key))
    .rejects.toThrow('DAILY_BACKUP_CATEGORY_INVALID')
  await expect(ledger.restoreBackup(await forge({ ...manifest, version: 2 }, snapshot), key))
    .rejects.toThrow('DAILY_BACKUP_VERSION_UNSUPPORTED')
  await expect(ledger.restoreBackup(await forge(manifest, { ...snapshot, rows: [] }), key))
    .rejects.toThrow('DAILY_BACKUP_MANIFEST_INVALID')

  async function withMatchingManifest(updated: typeof rows) {
    const payload = { ...snapshot, rows: updated }
    const json = JSON.stringify(payload)
    return forge({ ...manifest, snapshot: { sha256: await sha256(json), bytes: new TextEncoder().encode(json).byteLength,
      journalRows: updated.length, outboxRows: updated.length } }, payload)
  }
  const repeated = await withMatchingManifest([rows[0], rows[0]])
  await expect(ledger.restoreBackup(repeated, key)).rejects.toThrow('DAILY_BACKUP_DUPLICATE')
  const altered = await withMatchingManifest([{ ...rows[0], digest: '0'.repeat(64) }])
  await expect(ledger.restoreBackup(altered, key)).rejects.toThrow('DAILY_BACKUP_ROW_INVALID')
  const invalidPosting = await withMatchingManifest([{ ...rows[0], entry: { ...rows[0].entry, postings: [] } }])
  await expect(ledger.restoreBackup(invalidPosting, key)).rejects.toThrow('DAILY_BACKUP_ROW_INVALID')
  expect(await ledger.list()).toEqual(prior)
  expect(await other.list()).toEqual([])
  expect(await ledger.verifyBackup(valid, key)).toEqual(manifest)
})

it('refuses export when the journal and persisted outbox no longer reconcile', async () => {
  const key = generateFinancialBackupKey()
  const db = sqlite()
  const ledger = await openDailyLedger(db, codec, owner, noop)
  await ledger.save(cash)
  const valid = await ledger.exportBackup(key)
  await db.run('UPDATE personal_ledger_outbox_v1 SET digest=? WHERE owner=?', ['0'.repeat(64), owner])
  await expect(ledger.exportBackup(key)).rejects.toThrow('DAILY_BACKUP_ROW_INVALID')
  await db.run('DELETE FROM personal_ledger_outbox_v1 WHERE owner=?', [owner])
  await expect(ledger.exportBackup(key)).rejects.toThrow('DAILY_BACKUP_JOURNAL_OUTBOX_MISMATCH')
  expect(await ledger.verifyBackup(valid, key)).toMatchObject({ snapshot: { journalRows: 1, outboxRows: 1 } })
  expect(await ledger.list()).toHaveLength(1)
})

it('restores legacy and anchored series exactly while budgeting repayments by their real calendar dates', async () => {
  const source = await openDailyLedger(sqlite(), codec, owner, noop)
  const key = generateFinancialBackupKey()
  const dateIn = (day: string) => vi.setSystemTime(new Date(day + 'T12:00:00Z'))
  const id = () => crypto.randomUUID()
  const legacy = { ...bill(), kind: 'billSeries', date: '2027-01-01', dueDate: '2027-01-28' } as const
  const oldOccurrence = { ...base, id: id(), date: '2027-01-28', kind: 'billOccurrence', seriesId: legacy.id } as const
  dateIn(oldOccurrence.date)
  await source.save(legacy)
  await source.save(oldOccurrence)
  const legacyBytes = await source.exportBackup(key)
  const legacyRows = (await openDailyLedgerArchive(owner, legacyBytes, key)).rows
  expect(legacyRows[0].entry.command).not.toHaveProperty('anchorDay')
  const legacyCommand = { version: 1, id: legacy.id, date: legacy.date, note: legacy.note, kind: legacy.kind,
    amountMinor: legacy.amountMinor, billType: legacy.billType, category: legacy.category, dueDate: legacy.dueDate }
  const legacyWire = JSON.stringify({ protocolVersion: 1, scopeKind: 'personal_ledger', scopeId: owner,
    operationId: legacy.id, command: legacyCommand, childIds: [] })
  expect(legacyRows[0]).toMatchObject({ wire: legacyWire, digest: await sha256(legacyWire) })
  const anchor = { ...bill(), kind: 'billSeries', date: '2027-02-01', dueDate: '2027-02-28', anchorDay: 31 } as const
  await source.save(anchor)
  const dueDates = ['2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31']
  for (const day of dueDates) {
    dateIn(day)
    const occurrence = { ...base, id: id(), date: day, kind: 'billOccurrence', seriesId: anchor.id } as const
    const record = await source.save(occurrence)
    expect(record.postings).toEqual([])
    expect(await source.save(occurrence)).toEqual(record)
    expect(summarize(await source.list(), day).month.expense).toBe(0n)
    const payment = { ...base, id: id(), date: day, kind: 'billPay', obligationId: occurrence.id,
      wallet: 'cash', amountMinor: '2500' } as const
    await source.save(payment)
    expect(summarize(await source.list(), day).month.expense).toBe(2500n)
    expect(budgets(await source.list(), day).find(row => row.category === 'home')?.actual).toBe(2500n)
    if (day === '2027-04-30') {
      await source.save({ ...reversal(payment.id), date: day })
      await source.save({ ...reversal(occurrence.id), date: day })
      await expect(source.save({ ...occurrence, id: id() })).rejects.toThrow('DAILY_OCCURRENCE_EXISTS')
      expect(summarize(await source.list(), day).month.expense).toBe(0n)
    }
  }
  const referenceDay = '2027-05-31'
  const original = await source.list()
  const archive = await source.exportBackup(key)
  const decoded = await openDailyLedgerArchive(owner, archive, key)
  expect(decoded.rows.slice(0, legacyRows.length)).toEqual(legacyRows)
  raw?.close()
  const target = await openDailyLedger(sqlite(), codec, owner, noop)
  expect(await target.restoreBackup(legacyBytes, key)).toEqual({ inserted: 2, alreadyPresent: 0 })
  expect(await target.restoreBackup(archive, key)).toEqual({ inserted: original.length - 2, alreadyPresent: 2 })
  expect(await target.restoreBackup(archive, key)).toEqual({ inserted: 0, alreadyPresent: original.length })
  const recovered = await target.list()
  expect(recovered).toEqual(original)
  expect(householdView(recovered, referenceDay).billRows.map(row => row.dueDate)).toEqual([
    ...dueDates.slice().reverse(), '2027-01-28',
  ])
  expect(summarize(recovered, referenceDay)).toEqual(summarize(original, referenceDay))
  expect(budgets(recovered, referenceDay)).toEqual(budgets(original, referenceDay))
  expect(await openDailyLedgerArchive(owner, await target.exportBackup(key), key)).toEqual(decoded)
})

it('records opening cash and bank with provenance, linked corrections and exact encrypted restore', async () => {
  const ledger = await openDailyLedger(sqlite(), codec, owner, noop)
  const start = { ...base, id: crypto.randomUUID(), kind: 'opening', wallet: 'cash', amountMinor: '314159',
    note: '  Cash counted  ' } as const
  await expect(ledger.save({ ...start, note: ' ' })).rejects.toThrow('DAILY_OPENING_SOURCE_REQUIRED')
  const first = await ledger.save(start)
  expect(first.command.note).toBe('Cash counted')
  expect(first.postings).toEqual([
    { id: start.id + ':0', account: 'cash', delta: '314159' },
    { id: start.id + ':1', account: 'openingEquity', delta: '-314159' },
  ])
  expect(await ledger.save(start)).toEqual(first)
  await expect(ledger.save({ ...start, amountMinor: '1' })).rejects.toThrow('DAILY_RETRY_CONFLICT')
  await expect(ledger.save({ ...start, id: crypto.randomUUID() })).rejects.toThrow('DAILY_OPENING_EXISTS')
  const bank = { ...start, wallet: 'bank', id: crypto.randomUUID(), amountMinor: '501' } as const
  await ledger.save(bank)
  await ledger.save(reversal(start.id))
  await expect(ledger.save(reversal(start.id))).rejects.toThrow('DAILY_REVERSAL_INVALID')
  await expect(ledger.save({ ...start, id: crypto.randomUUID() })).rejects.toThrow('DAILY_CORRECTION_INVALID')
  await expect(ledger.save({ ...start, id: crypto.randomUUID(), correctionOf: bank.id })).rejects.toThrow('DAILY_CORRECTION_INVALID')
  const corrected = await ledger.save({ ...start, id: crypto.randomUUID(), correctionOf: start.id, amountMinor: '314150' })
  expect(corrected.command).toHaveProperty('correctionOf', start.id)
  const entries = await ledger.list()
  expect(summarize(entries, date)).toEqual({
    balance: { cash: 314150n, bank: 501n }, month: { income: 0n, expense: 0n }, day: { income: 0n, expense: 0n },
  })
  expect(budgets(entries, date).every(row => row.actual === 0n)).toBe(true)
  const key = generateFinancialBackupKey()
  const archive = await ledger.exportBackup(key)
  expect((await openDailyLedgerArchive(owner, archive, key)).rows.map(row => row.entry.command.id))
    .toEqual([start.id, bank.id, expect.any(String), corrected.command.id])
  raw?.close()
  const replacement = await openDailyLedger(sqlite(), codec, owner, noop)
  expect(await replacement.restoreBackup(archive, key)).toEqual({ inserted: 4, alreadyPresent: 0 })
  expect(await replacement.restoreBackup(archive, key)).toEqual({ inserted: 0, alreadyPresent: 4 })
  expect(await replacement.list()).toEqual(entries)
})

it('exports month-end daily totals, including backdated payments and later reversals only in their own period', async () => {
  const ledger = await openDailyLedger(sqlite(), codec, owner, noop)
  await ledger.save({ ...cash, date: '2028-01-31', amountMinor: '1100' })
  const bill = { ...base, id: crypto.randomUUID(), date: '2028-02-01', kind: 'bill', billType: 'gas',
    category: 'home', dueDate: '2028-02-29', amountMinor: '725' } as const
  await ledger.save(bill)
  const payment = { ...base, id: crypto.randomUUID(), date: '2028-02-29', kind: 'billPay',
    obligationId: bill.id, wallet: 'cash', amountMinor: '325' } as const
  await ledger.save(payment)
  await ledger.save({ ...reversal(payment.id), date: '2028-03-01' })
  const entries = await ledger.list()
  expect((await monthlyReport(entries, '2028-02-29').text()).split('\r\n').slice(1)).toEqual(['2028-02-29,-325,0,0,325', ''])
  expect((await monthlyReport(entries, '2028-03-01').text()).split('\r\n').slice(1)).toEqual(['2028-03-01,325,0,0,-325', ''])
  expect(budgets(entries, '2028-02-29').find(row => row.category === 'home')?.actual).toBe(325n)
})

it('restores opening dues, partial settlement and savings within an existing bank balance', async () => {
  const ledger = await openDailyLedger(sqlite(), codec, owner, noop)
  const bank = { ...base, id: crypto.randomUUID(), kind: 'opening', wallet: 'bank', amountMinor: '800000', note: 'Bank statement' } as const
  const person = { ...base, id: crypto.randomUUID(), kind: 'person', name: 'Asha' } as const
  const payable = { ...base, id: crypto.randomUUID(), kind: 'openingPayable', personId: person.id, amountMinor: '400000' } as const
  const receivable = { ...payable, id: crypto.randomUUID(), kind: 'openingReceivable', amountMinor: '200000' } as const
  const savings = { ...base, id: crypto.randomUUID(), kind: 'bankSavings', amountMinor: '300000' } as const
  await ledger.save({ ...bank, id: crypto.randomUUID(), wallet: 'cash', amountMinor: '100000' })
  await ledger.save(bank)
  await ledger.save(person)
  await expect(ledger.save({ ...payable, personId: crypto.randomUUID() })).rejects.toThrow('DAILY_REFERENCE_INVALID')
  expect((await ledger.save(payable)).postings.map(({ account, delta }) => [account, delta]))
    .toEqual([['openingEquity', '400000'], ['payable', '-400000']])
  expect((await ledger.save(receivable)).postings.map(({ account, delta }) => [account, delta]))
    .toEqual([['receivable', '200000'], ['openingEquity', '-200000']])
  expect(summarize(await ledger.list(), date).balance).toEqual({ cash: 100000n, bank: 800000n })
  await expect(ledger.save({ ...savings, amountMinor: '800001' })).rejects.toThrow('DAILY_SAVINGS_EXCEEDS_BANK')
  expect((await ledger.save(savings)).postings).toEqual([])

  const payment = { ...base, id: crypto.randomUUID(), kind: 'loanRepay', obligationId: payable.id,
    amountMinor: '100000', wallet: 'bank' } as const
  const paid = await ledger.save(payment)
  expect(await ledger.save(payment)).toEqual(paid)
  await expect(ledger.save({ ...payment, id: crypto.randomUUID(), amountMinor: '300001' })).rejects.toThrow('DAILY_SETTLEMENT_LIMIT')
  const collected = await ledger.save({ ...payment, id: crypto.randomUUID(), obligationId: receivable.id,
    amountMinor: '50000', wallet: 'cash' })
  expect(collected.postings.map(row => row.account)).toEqual(['cash', 'receivable'])
  await ledger.save(reversal(collected.command.id))
  await ledger.save({ ...savings, id: crypto.randomUUID(), amountMinor: '0' })

  const entries = await ledger.list()
  expect(summarize(entries, date)).toEqual({
    balance: { cash: 100000n, bank: 700000n }, month: { income: 0n, expense: 0n }, day: { income: 0n, expense: 0n },
  })
  const loans = householdView(entries, date).loans
  expect(loans.find(row => row.command.id === payable.id)?.paid).toBe(100000n)
  expect(loans.find(row => row.command.id === receivable.id)?.paid).toBe(0n)
  expect(budgets(entries, date).every(row => row.actual === 0n)).toBe(true)
  const key = generateFinancialBackupKey()
  const archive = await ledger.exportBackup(key)
  raw?.close()
  const replacement = await openDailyLedger(sqlite(), codec, owner, noop)
  expect(await replacement.restoreBackup(archive, key)).toEqual({ inserted: entries.length, alreadyPresent: 0 })
  expect(await replacement.list()).toEqual(entries)
})

it('links ordinary cash corrections and rejects a second or out-of-order replacement', async () => {
  const ledger = await openDailyLedger(sqlite(), codec, owner, noop)
  await ledger.save(cash)
  const replacement = { ...cash, id: crypto.randomUUID(), correctionOf: cash.id, amountMinor: '8000' }
  await expect(ledger.save(replacement)).rejects.toThrow('DAILY_CORRECTION_INVALID')
  await ledger.save(reversal(cash.id))
  await expect(ledger.save({ ...replacement, date: '2026-11-26' })).rejects.toThrow('DAILY_CORRECTION_INVALID')
  const saved = await ledger.save(replacement)
  expect(saved.command).toMatchObject({ correctionOf: cash.id })
  expect(await ledger.save(replacement)).toEqual(saved)
  await expect(ledger.save({ ...replacement, id: crypto.randomUUID() })).rejects.toThrow('DAILY_CORRECTION_INVALID')
  const moved = transfer()
  await ledger.save(moved)
  await ledger.save(reversal(moved.id))
  await ledger.save({ ...moved, id: crypto.randomUUID(), amountMinor: '500', correctionOf: moved.id })
  expect(summarize(await ledger.list(), date).balance).toEqual({ cash: 7500n, bank: 500n })
  const key = generateFinancialBackupKey()
  const archive = await ledger.exportBackup(key)
  expect((await openDailyLedgerArchive(owner, archive, key)).rows).toHaveLength(6)
})

it('commits a person and opening due together, with rollback and safe replay', async () => {
  let inserts = 0
  let fail = true
  const db = sqlite(':memory:', statement => {
    if (statement.includes('INSERT INTO personal_ledger_outbox') && ++inserts === 2 && fail) {
      throw new Error('INJECTED_OPENING_FAILURE')
    }
  })
  const ledger = await openDailyLedger(db, codec, owner, noop)
  const person = { ...base, id: crypto.randomUUID(), kind: 'person', name: 'Asha' } as const
  const due = { id: crypto.randomUUID(), kind: 'openingPayable', amountMinor: '400000' } as const
  const input = { person, due }
  await expect(ledger.savePersonOpening(input)).rejects.toThrow('INJECTED_OPENING_FAILURE')
  expect(await ledger.list()).toEqual([])
  fail = false
  await ledger.savePersonOpening(input)
  const reopened = await openDailyLedger(db, codec, owner, noop)
  await reopened.savePersonOpening(input)
  await expect(reopened.savePersonOpening({ person, due: { ...due, amountMinor: '500000' } }))
    .rejects.toThrow('DAILY_RETRY_CONFLICT')
  const entries = await reopened.list()
  expect(entries).toHaveLength(2)
  expect(summarize(entries, date).balance).toEqual({ cash: 0n, bank: 0n })
  expect(householdView(entries, date).loans[0]?.command.amountMinor).toBe('400000')
  const key = generateFinancialBackupKey()
  const archive = await reopened.exportBackup(key)
  const restored = await openDailyLedger(sqlite(), codec, owner, noop)
  await restored.restoreBackup(archive, key)
  expect(await restored.list()).toEqual(entries)
})

it('persists category identity and isolates the same ID between owners', async () => {
  const db = sqlite()
  const first = await openNativeCategoryMaster(db, owner, noop)
  const draft = { id: crypto.randomUUID(), name: 'Groceries', parentId: null, expectedRevision: 0, retire: false }
  await first.save(draft)
  const reopened = await openNativeCategoryMaster(db, owner, noop)
  await reopened.save({ ...draft, name: 'Food', expectedRevision: 1 })
  await expect(first.save({ ...draft, expectedRevision: 1 })).rejects.toThrow('DAILY_CATEGORY_CONFLICT')
  const other = await openNativeCategoryMaster(db, crypto.randomUUID(), noop)
  expect(await other.list()).toEqual([])
  await other.save({ ...draft, name: 'Other owner' })
  expect(await first.list()).toEqual([{ id: draft.id, parentId: null, name: 'Food', revision: 2, retired: false }])
})


it('backs up category IDs, renames and retired records with journal in one authenticated v2 archive', async () => {
  const originalDb = sqlite()
  const origin = await openDailyLedger(originalDb, codec, owner, noop)
  await origin.save(cash)
  const master = await openNativeCategoryMaster(originalDb, owner, noop)
  const parentId = crypto.randomUUID()
  const childId = crypto.randomUUID()
  await master.save({ id: parentId, name: 'Travel', parentId: null, expectedRevision: 0, retire: false })
  await master.save({ id: childId, name: 'Bus', parentId, expectedRevision: 0, retire: false })
  await master.save({ id: childId, name: 'Train', parentId, expectedRevision: 1, retire: false })
  await master.save({ id: childId, name: 'Train', parentId, expectedRevision: 2, retire: true })
  const categories = await master.list()
  const key = generateFinancialBackupKey()
  const archive = await origin.exportBackup(key)
  const decoded = await openDailyLedgerArchive(owner, archive, key)
  expect(decoded.categories).toEqual(categories)
  expect(decoded.manifest.snapshot.journalRows).toBe(1)
  const restoredDb = sqlite()
  const target = await openDailyLedger(restoredDb, codec, owner, noop)
  expect(await target.previewRestore(archive, key)).toMatchObject({
    toRestore: 1, toRestoreCategories: 2, newerLocalCategories: 0,
  })
  await target.restoreBackup(archive, key)
  expect(await (await openNativeCategoryMaster(restoredDb, owner, noop)).list()).toEqual(categories)
  expect(await target.list()).toEqual(await origin.list())
  await target.restoreBackup(archive, key)
  expect(await target.previewRestore(archive, key)).toMatchObject({ toRestore: 0, toRestoreCategories: 0 })
  const altered = await openNativeCategoryMaster(restoredDb, owner, noop)
  await altered.save({ id: parentId, name: 'Voyages', parentId: null, expectedRevision: 1, retire: false })
  await expect(target.restoreBackup(archive, key)).rejects.toThrow('DAILY_BACKUP_CATEGORY_CONFLICT')
  expect((await altered.list()).find(row => row.id === parentId)?.name).toBe('Voyages')
})

it('atomically binds a stable category ID to an income while preserving v1 journal, retry, rename and archive', async () => {
  const db = sqlite()
  const ledger = await openDailyLedger(db, codec, owner, noop)
  const categories = await openNativeCategoryMaster(db, owner, noop)
  const stableId = crypto.randomUUID()
  await categories.save({ id: stableId, name: 'Food', parentId: null, expectedRevision: 0, retire: false })
  const entry = { ...cash, id: crypto.randomUUID(), categoryLabel: 'Food' } as Command
  await ledger.saveCategorized(entry, stableId)
  await ledger.saveCategorized(entry, stableId)
  expect(await ledger.listCategoryAssignments()).toEqual([{ operationId: entry.id, categoryId: stableId }])
  expect(await ledger.list()).toHaveLength(1)
  await expect(ledger.saveCategorized(entry, crypto.randomUUID())).rejects.toThrow('DAILY_CATEGORY_REFERENCE_CONFLICT')
  await categories.save({ id: stableId, name: 'Groceries', parentId: null, expectedRevision: 1, retire: false })
  expect(await ledger.listCategoryAssignments()).toEqual([{ operationId: entry.id, categoryId: stableId }])
  const key = generateFinancialBackupKey()
  const archive = await ledger.exportBackup(key)
  const decoded = await openDailyLedgerArchive(owner, archive, key)
  expect(decoded.assignments).toEqual([{ operationId: entry.id, categoryId: stableId }])
  const target = await openDailyLedger(sqlite(), codec, owner, noop)
  expect(await target.previewRestore(archive, key)).toMatchObject({ toRestore: 1, toRestoreCategoryLinks: 1 })
  await target.restoreBackup(archive, key)
  expect(await target.listCategoryAssignments()).toEqual([{ operationId: entry.id, categoryId: stableId }])
  await target.restoreBackup(archive, key)
  expect(await target.list()).toHaveLength(1)
})

it('rolls back an invalid party correction and preserves the exact pair across reopen and retry', async () => {
  directory = mkdtempSync(join(tmpdir(), 'khata-party-correction-'))
  const path = join(directory, 'fixture.sqlite')
  const ledger = await openDailyLedger(sqlite(path), codec, owner, noop)
  const party = { ...base, kind: 'person', id: crypto.randomUUID(), name: 'Correction fixture' } as const
  const original = { ...base, kind: 'openingReceivable', id: crypto.randomUUID(), personId: party.id, amountMinor: '2400' } as const
  await ledger.save(party)
  await ledger.save(original)
  const before = await ledger.list()
  const undo = reversal(original.id)
  const replacement = { ...original, id: crypto.randomUUID(), amountMinor: '7600', correctionOf: original.id }
  await expect(ledger.savePartyCorrection({ reversal: undo, replacement: {
    ...replacement, personId: crypto.randomUUID(),
  } })).rejects.toThrow()
  expect(await ledger.list()).toEqual(before)
  const result = await ledger.savePartyCorrection({ reversal: undo, replacement })
  raw?.close()
  const reopened = await openDailyLedger(sqlite(path), codec, owner, noop)
  expect(await reopened.savePartyCorrection({ reversal: undo, replacement })).toEqual(result)
  const history = await reopened.list()
  expect(history.filter(row => [undo.id, replacement.id].includes(row.command.id))).toHaveLength(2)
  const household = householdView(history, date)
  expect(household.loans.filter(row => !row.reversed).map(row => row.command.amountMinor)).toEqual(['7600'])
})

it('rolls back a cash correction when the replacement category cannot be recorded', async () => {
  const db = sqlite()
  const ledger = await openDailyLedger(db, codec, owner, noop)
  const categories = await openNativeCategoryMaster(db, owner, noop)
  const categoryId = crypto.randomUUID()
  const categoryLabel = 'Fixture groceries'
  await categories.save({ id: categoryId, name: categoryLabel, parentId: null, expectedRevision: 0, retire: false })
  await ledger.save(cash)
  const expense = { ...base, id: crypto.randomUUID(), kind: 'expense', wallet: 'cash', amountMinor: '1000', categoryLabel } as const
  await ledger.saveCategorized(expense, categoryId)
  const undo = reversal(expense.id)
  const replacement = { ...expense, id: crypto.randomUUID(), correctionOf: expense.id, amountMinor: '2500' }
  const before = await ledger.list()
  await expect(ledger.savePartyCorrection({ reversal: undo, replacement, categoryId: crypto.randomUUID() }))
    .rejects.toThrow('DAILY_CATEGORY_REFERENCE_INVALID')
  expect(await ledger.list()).toEqual(before)
  const correction = { reversal: undo, replacement, categoryId }
  const result = await ledger.savePartyCorrection(correction)
  expect(await ledger.savePartyCorrection(correction)).toEqual(result)
  expect(await ledger.listCategoryAssignments()).toContainEqual({ operationId: replacement.id, categoryId })
  const projection = summarize(await ledger.list(), date)
  expect(projection.balance.cash).toBe(7500n)
  expect(projection.month.expense).toBe(2500n)
})

it('isolates business accounts, restores encrypted history and posts atomic corrections exactly once', async () => {
  const local = await openDailyLedger(sqlite(), codec, owner, noop)
  const other = await openDailyLedger(sqlite(), codec, crypto.randomUUID(), noop)
  const header = () => ({ ...base, id: crypto.randomUUID() })
  const party = { ...header(), kind: 'businessParty', name: 'Anu' } as const
  const category = { ...header(), kind: 'businessCategory', direction: 'receive', name: 'Orders' } as const
  const subcategory = { ...header(), kind: 'businessCategory', direction: 'receive', name: 'Local', parentId: category.id } as const
  const sale = { ...header(), kind: 'businessCash', direction: 'receive', partyId: party.id, categoryId: category.id,
    subcategoryId: subcategory.id, amountMinor: '9500', reference: 'INV-1' } as const
  await local.save(cash)
  await local.save(party)
  await local.save({ ...party, id: crypto.randomUUID(), detail: 'North' })
  await expect(local.save({ ...party, id: crypto.randomUUID(), name: ' ANU ' })).rejects.toThrow('DAILY_BUSINESS_DUPLICATE')
  await local.save(category)
  await local.save(subcategory)
  await expect(other.save(sale)).rejects.toThrow('DAILY_REFERENCE_INVALID')
  await expect(local.save({ ...sale, direction: 'payment' })).rejects.toThrow('DAILY_REFERENCE_INVALID')
  await expect(local.save({ ...sale, subcategoryId: category.id })).rejects.toThrow('DAILY_REFERENCE_INVALID')
  const first = await local.save(sale)
  expect(await local.save(sale)).toEqual(first)
  expect(first.postings.map(row => [row.account, row.delta])).toEqual([['cash', '9500'], ['income', '-9500']])
  const zero = { ...sale, id: crypto.randomUUID(), amountMinor: '0', date: '2026-11-25', correctionOf: sale.id }
  await expect(local.save(zero)).rejects.toThrow('DAILY_CORRECTION_INVALID')
  const cancellation = reversal(sale.id)
  const wrong = { ...zero, categoryId: crypto.randomUUID() }
  await expect(local.savePartyCorrection({ reversal: cancellation, replacement: wrong })).rejects.toThrow('DAILY_REFERENCE_INVALID')
  expect((await local.list()).some(row => row.command.id === cancellation.id)).toBe(false)
  const corrected = await local.savePartyCorrection({ reversal: cancellation, replacement: zero })
  expect(corrected.postings).toEqual([])
  expect(await local.savePartyCorrection({ reversal: cancellation, replacement: zero })).toEqual(corrected)
  await local.save({ ...reversal(zero.id), date: zero.date })
  expect(summarize(await local.list(), date).balance.cash).toBe(10000n)
  const key = generateFinancialBackupKey()
  const archive = await local.exportBackup(key)
  const restored = await openDailyLedger(sqlite(), codec, owner, noop)
  expect((await restored.restoreBackup(archive, key)).inserted).toBe((await local.list()).length)
  expect(await restored.list()).toEqual(await local.list())
  await expect(other.restoreBackup(archive, key)).rejects.toThrow()
})

const firstCatalogId = '9e24163d-6211-4be1-b7ab-66eb1d18fe17'
const nextCatalogId = '9e24163d-6211-4be1-b7ab-66eb1d18fe18'
const absentCatalogId = '9e24163d-6211-4be1-b7ab-66eb1d18fe19'
const catalogParent = { id:firstCatalogId, name:'Household', parentId:null, revision:1, retired:false }
const catalogChild = { ...catalogParent, id:nextCatalogId, name:'Groceries', parentId:firstCatalogId }

it.each([
  ['null record', [null]], ['non-UUID identity', [{...catalogParent,id:'bad'}]],
  ['non-string name', [{...catalogParent,name:7}]], ['empty name', [{...catalogParent,name:''}]],
  ['untrimmed name', [{...catalogParent,name:' Household '}]],
  ['non-NFC name', [{...catalogParent,name:'Cafe\u0301'}]],
  ['overlong name', [{...catalogParent,name:'a'.repeat(81)}]],
  ['control in name', [{...catalogParent,name:'Bill\u0000note'}]],
  ['non-UUID parent', [{...catalogChild,parentId:'wrong'}]],
  ['non-integer revision', [{...catalogParent,revision:1.5}]],
  ['zero revision', [{...catalogParent,revision:0}]],
  ['non-boolean retirement', [{...catalogParent,retired:'false'}]],
  ['duplicate stable ID', [catalogParent,{...catalogParent,name:'Same identity'}]],
  ['duplicate case-insensitive active sibling', [catalogParent,{...catalogParent,id:nextCatalogId,name:'HOUSEHOLD'}]],
  ['missing parent', [catalogChild]],
  ['retired parent with active child', [{...catalogParent,retired:true},catalogChild]],
  ['nested parent', [catalogParent,catalogChild,{...catalogChild,id:absentCatalogId,parentId:nextCatalogId,name:'Third level'}]],
] as const)('refuses authenticated v2 category metadata with %s and preserves committed rows', async (_label, categories) => {
  const db = await openDailyLedger(sqlite(),codec,owner,noop)
  await db.save(cash)
  const prior = await db.list()
  const key = generateFinancialBackupKey()
  const current = await openDailyLedgerArchive(owner, await db.exportBackup(key), key)
  const candidate = await backupCipher.encrypt(owner, {
    manifest:current.manifest, snapshot:{schemaVersion:2,protocolVersion:1,rows:current.rows,categories},
  }, key)
  await expect(db.restoreBackup(candidate,key)).rejects.toThrow('DAILY_BACKUP_CATEGORY_INVALID')
  expect(await db.list()).toEqual(prior)
})

it('keeps v1 category-free and v2 category links restricted to committed cash rows', async () => {
  const db = await openDailyLedger(sqlite(),codec,owner,noop)
  await db.save(cash)
  await db.save(transfer())
  const key = generateFinancialBackupKey()
  const {manifest,rows} = await openDailyLedgerArchive(owner, await db.exportBackup(key), key)
  const denied = (snapshot: object) => backupCipher.encrypt(owner, {manifest,snapshot}, key).then(bytes => db.restoreBackup(bytes,key))
  await expect(denied({schemaVersion:1,protocolVersion:1,rows,categories:[]})).rejects.toThrow('DAILY_BACKUP_CATEGORY_INVALID')
  await expect(denied({schemaVersion:1,protocolVersion:1,rows:'wrong'})).rejects.toThrow('DAILY_BACKUP_MANIFEST_INVALID')
  await expect(denied({schemaVersion:2,protocolVersion:1,rows,categories:[catalogParent],assignments:'wrong'})).rejects.toThrow('DAILY_BACKUP_CATEGORY_INVALID')
  const transferId=rows.find(r=>r.entry.command.kind==='transfer')?.entry.command.id
  const validLink = {operationId:cash.id,categoryId:firstCatalogId}
  for (const assignments of [
    [null], [{...validLink,operationId:'invalid'}], [{...validLink,categoryId:'invalid'}],
    [{...validLink,operationId:absentCatalogId}], [{...validLink,operationId:transferId}],
    [{...validLink,categoryId:absentCatalogId}], [validLink,validLink], [validLink,validLink,validLink],
  ]) {
    await expect(denied({schemaVersion:2,protocolVersion:1,rows,categories:[catalogParent],assignments})).rejects.toThrow('DAILY_BACKUP_CATEGORY_INVALID')
  }
  expect((await db.list()).map(row=>row.command.id).sort()).toEqual(rows.map(row=>row.entry.command.id).sort())
  const good = await exportDailyLedgerArchive(owner,rows,key,[catalogParent,catalogChild],[validLink])
  expect(await openDailyLedgerArchive(owner,good,key)).toMatchObject({rows,categories:[catalogParent,catalogChild],assignments:[validLink]})
})

it('restores interrupted business intent from the owner’s SQLite, not from the committed backup', async () => {
  directory = mkdtempSync(join(tmpdir(),'business-intent-'))
  const file = join(directory,'synthetic.db')
  const db = sqlite(file)
  const person = {...base,id:crypto.randomUUID(),kind:'businessParty',name:'Synthetic buyer'} as const
  const category = {...base,id:crypto.randomUUID(),kind:'businessCategory',direction:'receive',name:'Synthetic receipt'} as const
  const receipt = {...base,id:crypto.randomUUID(),kind:'businessCash',direction:'receive',
    partyId:person.id,categoryId:category.id,amountMinor:'250'} as const
  const distinct = {...receipt,id:crypto.randomUUID()}
  const ledger = await openDailyLedger(db,codec,owner,noop)
  await ledger.save(person)
  await ledger.save(category)
  expect(await ledger.businessIntents.read()).toBeUndefined()
  expect(await ledger.businessIntents.stage({command:receipt})).toBe(true)
  expect(await ledger.businessIntents.stage({command:distinct})).toBe(false)
  await ledger.businessIntents.clear(distinct.id)
  expect(await ledger.businessIntents.read()).toEqual({command:receipt})
  expect(await db.get('SELECT count(*) AS count FROM personal_ledger_outbox_v1')).toMatchObject({count:2})
  const key = generateFinancialBackupKey()
  const backup = await openDailyLedgerArchive(owner, await ledger.exportBackup(key), key)
  expect(backup.rows.map(row=>row.entry.command.id)).toEqual([person.id,category.id])
  raw?.close()
  const reopened = sqlite(file)
  const active = await openDailyLedger(reopened,codec,owner,noop)
  const foreign = await openDailyLedger(reopened,codec,crypto.randomUUID(),noop)
  expect(await foreign.businessIntents.read()).toBeUndefined()
  const pending = await active.businessIntents.read()
  expect(pending?.command).toEqual(receipt)
  const first = await active.save(pending!.command)
  expect(await active.save(pending!.command)).toEqual(first)
  expect(await reopened.get('SELECT count(*) AS count FROM personal_ledger_outbox_v1')).toMatchObject({count:3})
  await active.businessIntents.clear(receipt.id)
  expect(await active.businessIntents.read()).toBeUndefined()
  expect(await active.businessIntents.stage({command:distinct})).toBe(true)
  await active.save(distinct)
  expect(summarize(await active.list(),date).balance.cash).toBe(500n)
  expect(await foreign.list()).toEqual([])
})

it('refuses a stored pending row whose sealed identity no longer matches the SQLite key', async () => {
  const db = sqlite()
  const ledger = await openDailyLedger(db,codec,owner,noop)
  const receipt = {...base,id:crypto.randomUUID(),kind:'businessCash',direction:'payment',
    partyId:crypto.randomUUID(),categoryId:crypto.randomUUID(),amountMinor:'436'} as const
  const wrongId = crypto.randomUUID()
  const data = await codec.seal(JSON.stringify({command:receipt}), `orbis:daily-ledger:business-intent:v1:${owner}:${wrongId}`)
  await db.run('INSERT INTO daily_business_intent_v1(owner,operation,sealed) VALUES(?,?,?)',[owner,wrongId,data])
  await expect(ledger.businessIntents.read()).rejects.toThrow('DAILY_BUSINESS_INTENT_INVALID')
  expect(await ledger.list()).toEqual([])
  expect(await ledger.businessIntents.stage({command:receipt})).toBe(false)
  expect(await db.get('SELECT operation FROM daily_business_intent_v1 WHERE owner=?',[owner])).toEqual({operation:wrongId})
})

it('treats an ignored outbox insert as a failed save and rolls back the journal', async () => {
  const db = sqlite()
  const ledger = await openDailyLedger(db, codec, owner, noop)
  await db.run(`CREATE TRIGGER ignore_test_outbox BEFORE INSERT ON personal_ledger_outbox_v1
    BEGIN SELECT RAISE(IGNORE); END`)
  await expect(ledger.save(cash)).rejects.toThrow('DAILY_SAVE_NOT_DURABLE')
  expect(await ledger.list()).toEqual([])
  expect(await db.get('SELECT count(*) AS total FROM personal_ledger_outbox_v1')).toEqual({ total: 0 })
  await db.run('DROP TRIGGER ignore_test_outbox')
  const saved = await ledger.save(cash)
  expect(await ledger.save(cash)).toEqual(saved)
  expect(summarize(await ledger.list(), date).balance.cash).toBe(10000n)
})

it('rejects unreadable journal records rather than reporting an empty or successful backup', async () => {
  const db = sqlite()
  const ledger = await openDailyLedger(db, codec, owner, noop)
  await ledger.save(cash)
  const key = generateFinancialBackupKey()
  await db.run('UPDATE personal_ledger_journal_v1 SET day=? WHERE owner=? AND operation=?',
    ['2026-11-26', owner, cash.id])
  await expect(ledger.exportBackup(key)).rejects.toThrow('DAILY_RECORD_DAMAGED')
  await db.run("UPDATE personal_ledger_journal_v1 SET sealed=x'' WHERE owner=? AND operation=?", [owner, cash.id])
  await expect(ledger.list()).rejects.toThrow('DAILY_RECORD_DAMAGED')
  await expect(ledger.exportBackup(key)).rejects.toThrow('DAILY_RECORD_DAMAGED')
  expect(await db.get('SELECT count(*) AS total FROM personal_ledger_journal_v1')).toEqual({ total: 1 })
})

it('blocks a partially recorded opening pair and preserves existing identity', async () => {
  const ledger = await openDailyLedger(sqlite(), codec, owner, noop)
  const member = person('Existing fixture')
  const kept = await ledger.save(member)
  const due = { id: crypto.randomUUID(), kind: 'openingReceivable', amountMinor: '5000' } as const
  await expect(ledger.savePersonOpening({ person: member, due })).rejects.toThrow('DAILY_RETRY_CONFLICT')
  expect(await ledger.list()).toEqual([kept])
  expect(householdView(await ledger.list(), date).loans).toEqual([])
})

it('preserves a retired category during an authorized correction, never for a new cash entry', async () => {
  const db = sqlite()
  const ledger = await openDailyLedger(db, codec, owner, noop)
  const categories = await openNativeCategoryMaster(db, owner, noop)
  const record = { id: crypto.randomUUID(), name: 'Retired food', parentId: null, expectedRevision: 0, retire: false }
  await categories.save(record)
  const original = { ...cash, kind: 'expense', categoryLabel: record.name } as const
  await ledger.saveCategorized(original, record.id)
  await categories.save({ ...record, expectedRevision: 1, retire: true })
  const fresh = { ...original, id: crypto.randomUUID(), amountMinor: '4500' }
  await expect(ledger.saveCategorized(fresh, record.id)).rejects.toThrow('DAILY_CATEGORY_REFERENCE_INVALID')
  expect(await ledger.listCategoryAssignments()).toEqual([{ operationId: original.id, categoryId: record.id }])
  const reversalCommand = reversal(original.id)
  const replacement = { ...fresh, correctionOf: original.id }
  const result = await ledger.savePartyCorrection({ reversal: reversalCommand, replacement, categoryId: record.id })
  expect(result.command).toEqual(replacement)
  expect(await ledger.listCategoryAssignments()).toHaveLength(2)
  expect(summarize(await ledger.list(), date).month.expense).toBe(4500n)
})

it('rejects category labels and non-cash commands that cannot be linked and rolls back an ignored link insert', async () => {
  const db = sqlite()
  const ledger = await openDailyLedger(db, codec, owner, noop)
  const categories = await openNativeCategoryMaster(db, owner, noop)
  const record = { id: crypto.randomUUID(), name: 'Travel', parentId: null, expectedRevision: 0, retire: false }
  await categories.save(record)
  await expect(ledger.saveCategorized(transfer(), record.id)).rejects.toThrow('DAILY_CATEGORY_REFERENCE_INVALID')
  await expect(ledger.saveCategorized({ ...cash, categoryLabel: 'Food' }, record.id)).rejects.toThrow('DAILY_CATEGORY_REFERENCE_INVALID')
  await db.run(`CREATE TRIGGER ignore_test_link BEFORE INSERT ON daily_category_assignment_v1
    BEGIN SELECT RAISE(IGNORE); END`)
  const input = { ...cash, categoryLabel: record.name }
  await expect(ledger.saveCategorized(input, record.id)).rejects.toThrow('DAILY_CATEGORY_REFERENCE_NOT_DURABLE')
  expect(await ledger.list()).toEqual([])
  expect(await ledger.listCategoryAssignments()).toEqual([])
  await db.run('DROP TRIGGER ignore_test_link')
  await ledger.saveCategorized(input, record.id)
  expect(await ledger.listCategoryAssignments()).toEqual([{ operationId: input.id, categoryId: record.id }])
})

it.each([
  ['master', 'daily_category_master_v1'], ['link', 'daily_category_assignment_v1'],
])('aborts a restore when the category %s is not durable, even after writing the journal', async (_case, table) => {
  const sourceDb = sqlite()
  const source = await openDailyLedger(sourceDb, codec, owner, noop)
  const master = await openNativeCategoryMaster(sourceDb, owner, noop)
  await master.save({ id: catalogParent.id, parentId: null, name: catalogParent.name, expectedRevision: 0, retire: false })
  const command = normalize({ ...cash, categoryLabel: catalogParent.name })
  await source.saveCategorized(command, catalogParent.id)
  const key = generateFinancialBackupKey()
  const archive = await source.exportBackup(key)
  raw?.close()
  const db = sqlite()
  const target = await openDailyLedger(db, codec, owner, noop)
  await db.run(`CREATE TRIGGER ignore_test_category BEFORE INSERT ON ${table}
    BEGIN SELECT RAISE(IGNORE); END`)
  await expect(target.restoreBackup(archive, key)).rejects.toThrow('DAILY_BACKUP_CATEGORY_NOT_DURABLE')
  expect(await target.list()).toEqual([])
  expect(await target.listCategoryAssignments()).toEqual([])
  expect(await db.get('SELECT count(*) AS total FROM daily_category_master_v1')).toEqual({ total: 0 })
  expect(await db.get('SELECT count(*) AS total FROM personal_ledger_outbox_v1')).toEqual({ total: 0 })
  await db.run('DROP TRIGGER ignore_test_category')
  await expect(target.restoreBackup(archive, key)).resolves.toEqual({ inserted: 1, alreadyPresent: 0 })
  expect(await target.listCategoryAssignments()).toEqual([{ operationId: command.id, categoryId: catalogParent.id }])
})

it('restores authenticated equivalent category key orders without losing lineage or accepting conflicts', async () => {
  directory = mkdtempSync(join(tmpdir(), 'daily-restore-order-'))
  const sourceDb = sqlite(join(directory, 'source.sqlite'))
  const source = await openDailyLedger(sourceDb, codec, owner, noop)
  const catalog = await openNativeCategoryMaster(sourceDb, owner, noop)
  const parent = crypto.randomUUID(), child = crypto.randomUUID()
  await catalog.save({ id: parent, name: 'Sales', parentId: null, expectedRevision: 0, retire: false })
  await catalog.save({ id: child, name: 'Retail', parentId: parent, expectedRevision: 0, retire: false })
  await source.save(cash)
  const retail = { ...cash, id: crypto.randomUUID(), amountMinor: '709', categoryLabel: 'Retail' } as const
  await source.saveCategorized(retail, child)
  const expectedRows = await source.list()
  const key = generateFinancialBackupKey()
  const canonical = await source.exportBackup(key)
  const { rows, categories, assignments } = await openDailyLedgerArchive(owner, canonical, key)
  const reordered = await exportDailyLedgerArchive(owner, rows, key, [...categories].reverse().map(
    ({ id, parentId, name, revision, retired }) => ({ retired, revision, name, parentId, id })), assignments)
  const extended = await exportDailyLedgerArchive(owner, rows, key, categories.map(record =>
    record.id === child ? { ...record, unsupported: 'must not be silently lost' } : record), assignments)
  raw!.close()
  raw = undefined
  for (const [index, archive] of [canonical, reordered].entries()) {
    const path = join(directory, `destination-${index}.sqlite`)
    const destination = await openDailyLedger(sqlite(path), codec, owner, noop)
    await expect(destination.restoreBackup(extended, key)).rejects.toThrow('DAILY_BACKUP_CATEGORY_NOT_DURABLE')
    expect(await destination.list()).toEqual([])
    expect(await destination.previewRestore(archive, key)).toMatchObject({ toRestore: 2, toRestoreCategories: 2, toRestoreCategoryLinks: 1 })
    await expect(destination.restoreBackup(archive, key)).resolves.toEqual({ inserted: 2, alreadyPresent: 0 })
    await expect(destination.restoreBackup(reordered, key)).resolves.toEqual({ inserted: 0, alreadyPresent: 2 })
    raw!.close()
    raw = undefined
    const reopenedDb = sqlite(path)
    const reopened = await openDailyLedger(reopenedDb, codec, owner, noop)
    expect(await reopened.list()).toEqual(expectedRows)
    expect(summarize(await reopened.list(), date).balance.cash).toBe(10709n)
    expect(await reopened.listCategoryAssignments()).toEqual([{ operationId: retail.id, categoryId: child }])
    expect(await (await openNativeCategoryMaster(reopenedDb, owner, noop)).list()).toEqual(categories)
    const changed = await exportDailyLedgerArchive(owner, rows, key, categories.map(record =>
      record.id === child ? { ...record, revision: record.revision + 1 } : record), assignments)
    await expect(reopened.restoreBackup(changed, key)).rejects.toThrow('DAILY_BACKUP_CATEGORY_CONFLICT')
    expect(await reopened.list()).toEqual(expectedRows)
    raw!.close()
    raw = undefined
  }
})

it('edits an unpaid manual bill atomically without cash and refuses any active payment or category change', async () => {
  const ledger = await openDailyLedger(sqlite(), codec, owner, noop)
  const bill = { ...base, id: crypto.randomUUID(), kind: 'bill', billType: 'electricity', category: 'monthlyBillBudget',
    dueDate: '2099-12-30', note:'fixture electricity', amountMinor:'90000' } as const
  const other = {...bill,id:crypto.randomUUID(),note:'fixture sibling'}
  await ledger.save(bill)
  await ledger.save(other)
  const paid = { ...base, id:crypto.randomUUID(), kind:'billPay', obligationId:other.id, wallet:'cash',
    note:'', amountMinor:'20000' } as const
  await ledger.save(paid)
  const before = await ledger.list()
  const correction = { reversal:reversal(bill.id),
    replacement:{...bill,id:crypto.randomUUID(),correctionOf:bill.id,amountMinor:'95000',dueDate:'2099-12-31'} }
  await expect(ledger.savePartyCorrection({...correction,replacement:{...correction.replacement,category:'food'}}))
    .rejects.toThrow('DAILY_CORRECTION_INVALID')
  await expect(ledger.savePartyCorrection({reversal:reversal(other.id),replacement:{...other,id:crypto.randomUUID(),
    correctionOf:other.id,amountMinor:'10000'}})).rejects.toThrow('DAILY_SETTLEMENT_EXISTS')
  expect(await ledger.list()).toEqual(before)
  const saved = await ledger.savePartyCorrection(correction)
  expect(saved.postings).toEqual([])
  expect(await ledger.savePartyCorrection(correction)).toEqual(saved)
  const history = await ledger.list()
  expect(history).toHaveLength(before.length+2)
  expect(householdView(history,date).billRows.filter(row=>!row.reversed).map(row=>[row.amountMinor,row.paid]).sort())
    .toEqual([['90000',20000n],['95000',0n]])
  expect(history.find(row=>row.command.id===paid.id)).toEqual(before.find(row=>row.command.id===paid.id))
})

it('removes a whole household category atomically, restores all financial effects, and archives that decision', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-11-28T08:00:00Z'))
  let fail=false
  directory=mkdtempSync(join(tmpdir(),'atomic-household-'))
  const file=join(directory,'fixture.db')
  const db=sqlite(file,statement=>{
    if(fail && statement.startsWith('INSERT INTO daily_household_removal_index_v1')) throw Error('SYNTHETIC_INDEX_FAILURE')
  })
  const ledger=await openDailyLedger(db,codec,owner,noop)
  await ledger.save({...cash,amountMinor:'100000'})
  const power={...bill(),category:'monthlyBillBudget',amountMinor:'80000'} as const
  const emi={...bill(),billType:'emi',category:'monthlyBillBudget',amountMinor:'20000'} as const
  const school={...bill(),billType:'school',category:'education',amountMinor:'30000'} as const
  const paid={...base,id:crypto.randomUUID(),kind:'billPay',wallet:'cash',amountMinor:'30000',obligationId:power.id} as const
  const food={...base,id:crypto.randomUUID(),kind:'expense',wallet:'cash',category:'food',amountMinor:'15000'} as const
  const allocation={...base,id:crypto.randomUUID(),kind:'budget',category:'monthlyBillBudget',date:'2026-11-01',amountMinor:'90000'} as const
  for (const command of [power,emi,school,paid,food,allocation]) await ledger.save(command)
  const before=await ledger.list()
  const backupKey=generateFinancialBackupKey()
  const previousArchive=await ledger.exportBackup(backupKey)
  const plan=await householdRemovalPlan(before,[],'monthlyBillBudget')
  expect(plan.operationIds).toEqual([power.id,paid.id,allocation.id].sort())
  const request={id:crypto.randomUUID(),key:'monthlyBillBudget',expected:plan.expected}
  await expect(ledger.removeHouseholdCategory({...request,expected:'0'.repeat(64)})).rejects.toThrow('DAILY_CATEGORY_REMOVAL_STALE')
  fail=true
  await expect(ledger.removeHouseholdCategory(request)).rejects.toThrow('SYNTHETIC_INDEX_FAILURE')
  fail=false
  expect(await ledger.list()).toEqual(before)
  expect(await db.get('SELECT count(*) AS count FROM daily_household_removal_index_v1')).toMatchObject({count:0})
  const saved=await ledger.removeHouseholdCategory(request)
  expect(await ledger.removeHouseholdCategory(request)).toEqual(saved)
  await expect(ledger.removeHouseholdCategory({...request,id:crypto.randomUUID()})).rejects.toThrow('DAILY_CATEGORY_ALREADY_REMOVED')
  await expect(ledger.save({...paid,id:crypto.randomUUID(),amountMinor:'1'})).rejects.toThrow('DAILY_CATEGORY_ALREADY_REMOVED')
  const state=visibleHouseholdLedger(await ledger.list())
  expect(summarize(state,'2026-11-25').balance.cash).toBe(0n)
  expect(summarize(state,date)).toMatchObject({balance:{cash:85000n},month:{expense:15000n}})
  expect(householdView(state,date).billRows.map(row=>row.command.id).sort()).toEqual([emi.id,school.id].sort())
  expect(budgets(state,date,false,undefined,true).reduce((sum,row)=>sum+(row.limit??0n),0n)).toBe(50000n)
  const finalArchive=await ledger.exportBackup(backupKey)
  const archived=await openDailyLedgerArchive(owner,finalArchive,backupKey)
  expect(archived.rows.some(row=>row.entry.command.kind==='householdRemoval')).toBe(true)
  await ledger.restoreBackup(previousArchive,backupKey)
  expect(visibleHouseholdLedger(await ledger.list())).toEqual(state)
  raw?.close()
  const reopened=await openDailyLedger(sqlite(file),codec,owner,noop)
  expect(visibleHouseholdLedger(await reopened.list())).toEqual(state)
  expect(await reopened.removeHouseholdCategory(request)).toEqual(saved)
  raw?.close()
  const clean=await openDailyLedger(sqlite(join(directory,'restored.db')),codec,owner,noop)
  await clean.restoreBackup(finalArchive,backupKey)
  expect(visibleHouseholdLedger(await clean.list())).toEqual(state)
  const other=await openDailyLedger(sqlite(join(directory,'other.db')),codec,crypto.randomUUID(),noop)
  await expect(other.removeHouseholdCategory(request)).rejects.toThrow('DAILY_CATEGORY_REMOVAL_STALE')
  expect(await other.list()).toEqual([])
})


it('persists stable Business master lifecycle through reopen, duplicate retry and authenticated backup restore', async () => {
  directory = mkdtempSync(join(tmpdir(),'business-master-'))
  const db = sqlite(join(directory,'ledger.db'))
  const local = await openDailyLedger(db,codec,owner,noop)
  const other = await openDailyLedger(db,codec,crypto.randomUUID(),noop)
  const header = () => ({ ...base, id: crypto.randomUUID() })
  const party = { ...header(), kind: 'businessParty', name: 'Original' } as const
  const category = { ...header(), kind: 'businessCategory', direction: 'receive', name: 'Sales' } as const
  const sale = { ...header(), kind: 'businessCash', direction: 'receive', partyId: party.id, categoryId: category.id, amountMinor: '9876' } as const
  for (const command of [party,category,sale]) await local.save(command)
  const rename = { ...header(), kind:'businessMasterChange', targetId:party.id, previousId:party.id, action:'rename', name:'Renamed' } as const
  const retire = { ...header(), kind:'businessMasterChange', targetId:party.id, previousId:rename.id, action:'retire' } as const
  await expect(other.save(rename)).rejects.toThrow('DAILY_BUSINESS_MASTER_CONFLICT')
  expect((await local.save(rename)).postings).toEqual([])
  expect(await local.save(rename)).toEqual(post(rename))
  await expect(local.save({...retire,previousId:party.id})).rejects.toThrow('DAILY_BUSINESS_MASTER_CONFLICT')
  await local.save(retire)
  await expect(local.save({...sale,id:crypto.randomUUID()})).rejects.toThrow('DAILY_REFERENCE_INVALID')
  const reopened=await openDailyLedger(db,codec,owner,noop)
  const entries=await reopened.list()
  expect(entries).toHaveLength(5)
  expect(projectBusinessRows(entries)[0]).toMatchObject({id:sale.id,name:'Renamed',minor:9876n})
  expect(summarize(entries,date).balance.cash).toBe(9876n)
  const key=generateFinancialBackupKey()
  const bytes=await reopened.exportBackup(key)
  const destination=await openDailyLedger(sqlite(),codec,owner,noop)
  expect((await destination.restoreBackup(bytes,key)).inserted).toBe(5)
  expect(await destination.list()).toEqual(entries)
  expect((await destination.restoreBackup(bytes,key)).inserted).toBe(0)
})
