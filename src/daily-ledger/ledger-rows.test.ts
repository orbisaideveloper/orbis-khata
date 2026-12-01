import { expect, it } from 'vitest'
import { post } from './journal'
import { ledgerHistoryReferences, ledgerPeriod, ledgerRows } from './ledger-rows'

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

it('includes the prior balance when filtering the printed period', () => {
  const income = post({ version: 1, id: crypto.randomUUID(), date: '2026-11-01',
    kind: 'income', note: '', wallet: 'cash', amountMinor: '10000' })
  const expense = post({ version: 1, id: crypto.randomUUID(), date: '2026-11-02',
    kind: 'expense', note: '', wallet: 'cash', amountMinor: '2500' })
  const rows = ledgerRows([expense, income])
  expect(ledgerPeriod(rows, '2026-11-02', '2026-11-02')).toMatchObject({
    opening: 10000n, credit: 0n, debit: 2500n, closing: 7500n,
  })
  expect(ledgerPeriod(rows, '2026-11-03', '').closing).toBe(7500n)
})

it('resolves loan payments and their reversals to the original person without changing the balance', () => {
  const header = { version: 1, date: '2026-11-02', note: '' } as const
  const person = post({ ...header, id: crypto.randomUUID(), kind: 'person', name: 'Asha' })
  const loan = post({ ...header, id: crypto.randomUUID(), kind: 'lend', personId: person.command.id,
    amountMinor: '40000', wallet: 'cash' })
  const payment = post({ ...header, id: crypto.randomUUID(), kind: 'loanRepay', obligationId: loan.command.id,
    amountMinor: '10000', wallet: 'cash' }, loan)
  const reversal = post({ ...header, id: crypto.randomUUID(), kind: 'reversal', originalId: payment.command.id }, payment)
  const entries = [reversal, payment, loan, person]
  const reference = ledgerHistoryReferences(entries)
  expect(reference(payment.command).person).toBe('Asha')
  expect(reference(reversal.command).person).toBe('Asha')
  expect(ledgerRows(entries).at(-1)?.balance).toBe(-40000n)
})
