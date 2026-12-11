import { DatabaseSync } from 'node:sqlite'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect } from 'vitest'
import { openDailyLedger } from '../../src/daily-ledger/repository'
import { householdView } from '../../src/daily-ledger/household'
import { monthlyReport } from '../../src/daily-ledger/monthly-report'
import { summarize, type Command, type Entry } from '../../src/daily-ledger/journal'
import type { SqlitePort } from '../../src/local-db/sqlite-repository'
import type { LedgerStore } from '../../src/daily-ledger/ledger-store'
import { financialBackupCodec, generateFinancialBackupKey } from '../../src/sync/financial-backup'

function port(handle: DatabaseSync): SqlitePort {
  return {
    async get<T extends object>(sql: string, params: Parameters<SqlitePort['get']>[1] = []) {
      return handle.prepare(sql).get(...params) as T | undefined
    },
    async all<T extends object>(sql: string, params: Parameters<SqlitePort['all']>[1] = []) {
      return handle.prepare(sql).all(...params) as T[]
    },
    async run(sql, params = []) { return { changes: Number(handle.prepare(sql).run(...params).changes) } },
    async transaction(work) {
      handle.exec('BEGIN')
      try {
        const value = await work()
        handle.exec('COMMIT')
        return value
      } catch (error) {
        handle.exec('ROLLBACK')
        throw error
      }
    },
  }
}

const id = (slot: number) => '018d0000-0000-7000-8000-' + String(9000 + slot).padStart(12, '0')
const header = (slot: number, day: number) => ({ version: 1, id: id(slot), date: '2026-11-' + String(day).padStart(2, '0'), note: '' } as const)
const wallet = 'cash' as const
const prefix = [
  { ...header(1, 7), kind: 'person', name: 'Independent parity fixture' },
  { ...header(2, 7), kind: 'opening', wallet, amountMinor: '10000', note: 'Counted opening cash' },
  { ...header(3, 7), kind: 'openingReceivable', personId: id(1), amountMinor: '800' },
  { ...header(4, 7), kind: 'openingPayable', personId: id(1), amountMinor: '1200' },
  { ...header(5, 8), kind: 'lend', personId: id(1), wallet, amountMinor: '900' },
  { ...header(6, 8), kind: 'loanRepay', obligationId: id(5), wallet, amountMinor: '150' },
  { ...header(7, 8), kind: 'loanRepay', obligationId: id(3), wallet, amountMinor: '275' },
  { ...header(8, 8), kind: 'loanRepay', obligationId: id(4), wallet, amountMinor: '200' },
  { ...header(9, 8), kind: 'income', wallet, amountMinor: '600' },
  { ...header(10, 10), kind: 'expense', wallet, category: 'food', amountMinor: '320' },
] as const satisfies readonly Command[]
const correction = {
  reversal: { ...header(11, 10), kind: 'reversal', originalId: id(10) },
  replacement: { ...header(12, 10), kind: 'expense', wallet, category: 'food', amountMinor: '250', correctionOf: id(10) },
} as const
const suffix = [
  { ...header(13, 11), kind: 'bill', category: 'home', billType: 'electricity', dueDate: '2026-11-25', amountMinor: '500' },
  { ...header(14, 11), kind: 'billPay', obligationId: id(13), wallet, amountMinor: '250' },
  { ...header(15, 12), kind: 'reversal', originalId: id(14) },
] as const satisfies readonly Command[]
const asOf = '2026-11-28'

type Writer = Pick<LedgerStore, 'list' | 'save' | 'savePartyCorrection'>

async function write(store: Writer) {
  await store.list() // existing Web capability negotiation
  for (const command of prefix) await store.save(command)
  await expect(store.savePartyCorrection!({
    ...correction, replacement: { ...correction.replacement, date: '2026-11-09' },
  })).rejects.toThrow('DAILY_CORRECTION_INVALID')
  expect(await store.list()).toHaveLength(prefix.length)
  const corrected = await store.savePartyCorrection!(correction)
  expect(await store.savePartyCorrection!(correction)).toEqual(corrected)
  for (const command of suffix) await store.save(command)
}

function ordered(rows: readonly Entry[]) {
  return [...rows].sort((a, b) => a.command.id.localeCompare(b.command.id))
}

async function check(rows: readonly Entry[]) {
  const commands = [...prefix, correction.reversal, correction.replacement, ...suffix]
  expect(ordered(rows).map(x => x.command)).toEqual(commands)
  for (const { command, postings } of rows) {
    expect(postings.map(x => x.id)).toEqual(postings.map((_, slot) => command.id + ':' + slot))
    expect(postings.reduce((sum, x) => sum + BigInt(x.delta), 0n)).toBe(0n)
  }
  // Independently calculated: opening 10,000 - advance 900 + collections 150+275
  // - liability payment 200 + income 600 - corrected spend 250. Bill payment was reversed.
  expect(summarize(rows, asOf)).toEqual({
    balance: { cash: 9675n, bank: 0n }, month: { income: 600n, expense: 250n }, day: { income: 0n, expense: 0n },
  })
  const balances = householdView(rows, asOf)
  expect(balances.history).toHaveLength(15)
  expect(balances.loans.map(x => [x.command.id, String(x.paid)]).sort()).toEqual([
    [id(3), '275'], [id(4), '200'], [id(5), '150'],
  ])
  expect(balances.billRows.map(x => [x.command.id, String(x.paid), x.reversed])).toEqual([[id(13), '0', false]])
  expect(await monthlyReport(rows, asOf).text()).toBe([
    'date,cash_change_paise,bank_change_paise,income_paise,expense_paise',
    '2026-11-07,10000,0,0,0', '2026-11-08,-75,0,600,0', '2026-11-10,-250,0,0,250', '2026-11-11,-250,0,0,250', '2026-11-12,250,0,0,-250', '',
  ].join('\r\n'))
  return ordered(rows)
}

function localCodec() {
  const codec = financialBackupCodec('orbis.omair-011b.disposable-sqlite-test')
  const key = generateFinancialBackupKey()
  return {
    seal: (text: string, aad: string) => codec.encrypt(aad, text, key),
    unseal: async (bytes: Uint8Array, aad: string) => {
      const text = await codec.inspect(new Uint8Array(bytes), aad, key)
      if (typeof text !== 'string') throw new Error('Expected text fixture row')
      return text
    },
  }
}

export async function checkHouseholdAdapterParity(owner: string, client: () => Writer) {
  await write(client())
  const web = await check(await client().list())
  const directory = await mkdtemp(join(tmpdir(), 'omair-parity-'))
  let database: DatabaseSync | undefined
  try {
    const connect = async (name: string, codec: ReturnType<typeof localCodec>) => {
      database?.close()
      database = new DatabaseSync(join(directory, name), { enableForeignKeyConstraints: true })
      return openDailyLedger(port(database), codec, owner, () => {})
    }
    const codec = localCodec()
    const original = await connect('journal.db', codec)
    await write(original)
    const reopened = await connect('journal.db', codec)
    expect(await check(await reopened.list())).toEqual(web)
    const key = generateFinancialBackupKey()
    const archive = await reopened.exportBackup(key)
    const restored = await connect('restored.db', localCodec())
    expect(await restored.restoreBackup(archive, key)).toEqual({ inserted: 15, alreadyPresent: 0 })
    expect(await check(await restored.list())).toEqual(web)
    expect(await restored.restoreBackup(archive, key)).toEqual({ inserted: 0, alreadyPresent: 15 })
  } finally {
    database?.close()
    await rm(directory, { recursive: true, force: true })
  }
}
