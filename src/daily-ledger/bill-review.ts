import type { BillType, Entry } from './journal'

export type BillReviewIssue = Readonly<{
  id: string
  date: string
  billType?: BillType
  kind: 'billReviewLink' | 'billReviewAmount'
}>

/** Inspect the effective owner journal; do not infer a missing bill or a corrected amount. */
export function billReviewIssues(entries: readonly Entry[], asOf: string): BillReviewIssue[] {
  const current = entries.filter(row => row.command.date <= asOf)
  const commands = new Map(current.map(row => [row.command.id, row.command]))
  const issues: BillReviewIssue[] = []
  for (const { command, postings } of current) {
    if (command.kind !== 'billPay') continue
    const bill = commands.get(command.obligationId)
    const series = bill?.kind === 'billOccurrence' ? commands.get(bill.seriesId) : undefined
    const recurringBill = series?.kind === 'billSeries' ? series : undefined
    const details = bill?.kind === 'bill' ? bill : recurringBill
    const reference = { id: command.id, date: command.date, billType: details?.billType }
    if (!details || !bill || bill.date > command.date) {
      issues.push({ ...reference, kind: 'billReviewLink' })
    } else if (postings.length !== 2 ||
      !postings.some(row => row.account === 'expense' && row.delta === command.amountMinor) ||
      !postings.some(row => row.account === command.wallet && row.delta === '-' + command.amountMinor)) {
      issues.push({ ...reference, kind: 'billReviewAmount' })
    }
  }
  return issues
}
