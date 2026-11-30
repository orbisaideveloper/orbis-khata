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
