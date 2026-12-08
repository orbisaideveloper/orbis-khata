import { recurringDueDate } from './calendar'
import { householdView } from './household'
import { loanDirection, summarize, type Entry } from './journal'
import { effectiveLedgerEntries } from './ledger-rows'

export function periodEnd(month: string, day: string) {
  return month === day.slice(0, 7) ? day : recurringDueDate(month, 31)
}

function rangedIncomeExpense(entries: readonly Entry[], from: string, through: string) {
  const byMonth = new Map<string, Entry[]>()
  for (const entry of entries) {
    if (entry.command.date < from || entry.command.date > through) continue
    const month = entry.command.date.slice(0, 7)
    const rows = byMonth.get(month)
    if (rows) rows.push(entry)
    else byMonth.set(month, [entry])
  }
  let income = 0n
  let expense = 0n
  for (const [month, rows] of byMonth) {
    const result = summarize(rows, periodEnd(month, through)).month
    income += result.income
    expense += result.expense
  }
  return {income, expense}
}

export function shellSummary(entries: readonly Entry[], from: string, through: string) {
  // The same effective-history rules as regular Daily Ledger views apply before date filtering.
  const effective = effectiveLedgerEntries(entries)
  const {balance} = summarize(effective, through)
  const {loans, billRows} = householdView(entries, through)
  const due = (kind:'lend'|'borrow') => loans.filter(row => !row.reversed && loanDirection(row.command.kind) === kind)
    .reduce((sum,row) => sum + BigInt(row.command.amountMinor) - row.paid, 0n)
  const bills = billRows.filter(row => !row.reversed).reduce((sum,row) => sum + BigInt(row.amountMinor) - row.paid, 0n)
  return {cash:balance.cash, ...rangedIncomeExpense(effective, from, through), receivable:due('lend'), payable:due('borrow')+bills}
}
