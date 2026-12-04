import type { Command, Entry } from './journal'

/** Resolve cancellations before filtering normal accounts by date. */
export function effectiveLedgerEntries(entries: readonly Entry[]) {
  const cancelled = new Set(entries.flatMap(({ command }) => command.kind === 'reversal' ? [command.originalId] : []))
  return entries.filter(({ command }) => command.kind !== 'reversal' && !cancelled.has(command.id))
}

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

export function ledgerHistoryReferences(entries: readonly Entry[]) {
  const commands = new Map(entries.map(({ command }) => [command.id, command]))
  return (command: Command) => {
    const original = command.kind === 'reversal' ? commands.get(command.originalId) : command
    if (!original) return {}
    const obligation = 'obligationId' in original ? commands.get(original.obligationId) : undefined
    const source = obligation ?? original
    const person = 'personId' in source ? commands.get(source.personId) : undefined
    const bill = source.kind === 'billOccurrence' ? commands.get(source.seriesId) : source
    return {
      person: person?.kind === 'person' ? person.name : undefined,
      personId: person?.kind === 'person' ? person.id : undefined,
      billType: bill?.kind === 'bill' || bill?.kind === 'billSeries' ? bill.billType : undefined,
      category: 'category' in source ? source.category : undefined,
      reference: obligation?.note,
    }
  }
}
