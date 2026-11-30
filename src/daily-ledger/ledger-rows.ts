import type { Entry } from './journal'

export function ledgerRows(entries: readonly Entry[]) {
  const chronological = entries.filter(entry => entry.postings.length).reverse()
    .sort((a, b) => a.command.date.localeCompare(b.command.date))
  let balance = 0n
  return chronological.map(({ command, postings }) => {
    const movement = postings.reduce((sum, posting) =>
      posting.account === 'cash' || posting.account === 'bank' ? sum + BigInt(posting.delta) : sum, 0n)
    const opening = balance
    balance += movement
    return { command, opening, balance, credit: movement > 0n ? movement : 0n, debit: movement < 0n ? -movement : 0n }
  })
}

export function ledgerPeriod(all: ReturnType<typeof ledgerRows>, from: string, through: string) {
  const rows = all.filter(row => (!from || row.command.date >= from) && (!through || row.command.date <= through))
  const opening = from ? all.findLast(row => row.command.date < from)?.balance ?? 0n : 0n
  const credit = rows.reduce((sum, row) => sum + row.credit, 0n)
  const debit = rows.reduce((sum, row) => sum + row.debit, 0n)
  return { rows, opening, credit, debit, closing: opening + credit - debit }
}
