import { expect, it } from 'vitest'
import { post } from './journal'
import { ledgerRows } from './ledger-rows'

it('keeps an exact combined balance through a backdated entry, transfer and cancellation', () => {
  const header = { version: 1, date: '2026-11-02', note: '' } as const
  const opening = post({ ...header, id: crypto.randomUUID(), kind: 'opening', wallet: 'cash', amountMinor: '80000' })
  const income = post({ ...header, date: '2026-11-01', id: crypto.randomUUID(), kind: 'income', wallet: 'bank', amountMinor: '20000' })
  const transfer = post({ ...header, id: crypto.randomUUID(), kind: 'transfer', from: 'cash', to: 'bank', amountMinor: '5000' })
  const expense = post({ ...header, id: crypto.randomUUID(), kind: 'expense', wallet: 'cash', amountMinor: '10000' })
  const reversal = post({ ...header, id: crypto.randomUUID(), kind: 'reversal', originalId: expense.command.id }, expense)
  expect(ledgerRows([reversal, expense, transfer, opening, income]).map(row => [row.command.kind, row.credit, row.debit, row.balance])).toEqual([
    ['income', 20000n, 0n, 20000n],
    ['opening', 80000n, 0n, 100000n],
    ['transfer', 0n, 0n, 100000n],
    ['expense', 0n, 10000n, 90000n],
    ['reversal', 10000n, 0n, 100000n],
  ])
})
