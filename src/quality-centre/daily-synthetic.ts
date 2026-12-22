import { budgets } from '../daily-ledger/budget'
import { post, summarizeDailyIncome, type Command, type Entry } from '../daily-ledger/journal'
import type { SyntheticCheck } from './relay-synthetic'

const day = '2026-12-19'
const header = (sequence: number) => ({ version: 1 as const, id: '11111111-1111-4111-8111-' + String(sequence).padStart(12, '0'), date: day, note: '' })

export function dailyFixture(seed: number): Entry[] {
  const income = post({ ...header(1), kind: 'income', wallet: 'cash', amountMinor: String(150000 + seed) })
  const bill = post({ ...header(2), kind: 'bill', billType: 'water', amountMinor: String(31000 + seed), category: 'monthlyBillBudget', dueDate: day })
  const payment = post({ ...header(3), kind: 'billPay', wallet: 'cash', amountMinor: String(13000 + seed), obligationId: bill.command.id }, bill)
  const person = post({ ...header(4), kind: 'person', name: 'Fixture person' })
  const due = post({ ...header(5), kind: 'openingPayable', amountMinor: String(21000 + seed), personId: person.command.id })
  const transfer = post({ ...header(6), kind: 'transfer', from: 'cash', to: 'bank', amountMinor: '3000' })
  const repayment: Command = { ...header(7), kind: 'loanRepay', wallet: 'bank', amountMinor: String(2000 + seed % 500), obligationId: due.command.id }
  return [income, bill, payment, person, due, transfer, post(repayment, due)]
}

export function dailyChecks(rows: Entry[], seed: number): SyntheticCheck[] {
  const summary = summarizeDailyIncome(rows, day)
  const budget = budgets(rows, day, false, undefined, true).find(row => row.key === 'monthlyBillBudget')
  const owed = rows.flatMap(row => row.postings).filter(row => row.account === 'payable').reduce((n, posting) => n - BigInt(posting.delta), 0n)
  return [
    { field: 'daily canonical stored entries', expected: 'MATCH', actual: JSON.stringify(rows) === JSON.stringify(dailyFixture(seed)) ? 'MATCH' : 'CHANGED' },
    { field: 'daily journal IDs', expected: Array.from({ length: 7 }, (_, i) => header(i + 1).id).join(','), actual: rows.map(row => row.command.id).join(',') },
    { field: 'daily income paise', expected: String(150000 + seed), actual: String(summary.day.income) },
    { field: 'cash balance paise', expected: '134000', actual: String(summary.balance.cash) },
    { field: 'bank balance paise', expected: String(1000 - seed % 500), actual: String(summary.balance.bank) },
    { field: 'bill expense only, not debt repayment', expected: String(13000 + seed), actual: String(summary.day.expense) },
    { field: 'bill budget booked paise', expected: String(13000 + seed), actual: String(budget?.actual) },
    { field: 'bill budget remaining paise', expected: '18000', actual: String(budget?.remaining) },
    { field: 'opening debt minus repayment paise', expected: String(19000 + seed - seed % 500), actual: String(owed) },
  ]
}
