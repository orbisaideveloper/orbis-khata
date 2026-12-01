import type { CategoryAssignment, CategoryRecord } from './category-master'
import type { Entry } from './journal'

/** Category IDs are stable across rename. Money always comes from the existing signed postings. */
export function categoryTotals(entries: readonly Entry[], period: string,
  catalog: readonly CategoryRecord[], assignments: readonly CategoryAssignment[]) {
  const byOperation = new Map(assignments.map(row => [row.operationId, row.categoryId]))
  const byId = new Map(catalog.map(row => [row.id, row]))
  const reversed = new Map(entries.map(({ command }) => [command.id, command]))
  const totals = new Map<string, bigint>()
  for (const { command, postings } of entries) {
    if (!command.date.startsWith(period)) continue
    const source = command.kind === 'reversal' ? reversed.get(command.originalId) : command
    if (!source) continue
    const stableId = byOperation.get(source.id)
    if (!stableId || !byId.has(stableId)) continue
    const effect = postings.find(row => row.account === 'expense')
    if (!effect) continue
    totals.set(stableId, (totals.get(stableId) ?? 0n) + BigInt(effect.delta))
  }
  return [...totals].map(([id, amount]) => ({ id, amount, name: byId.get(id)!.name,
    parent: byId.get(id)!.parentId ? byId.get(byId.get(id)!.parentId!)?.name : undefined }))
    .filter(row => row.amount !== 0n)
}
