// Local synthetic review only. Do not wire this projection to an actual journal store.
import { billDetails } from '../../src/daily-ledger/household'
import { householdBudgetNote } from '../../src/daily-ledger/budget'
import { validId, type Command, type Entry } from '../../src/daily-ledger/journal'

export type HouseholdRemovalTarget = Readonly<{key:string;householdId?:string}>
const presets = new Set(['food','monthlyBillBudget','emi','education','travel','home'])
type SampleAssignment = Readonly<{operationId:string;categoryId:string}>

function matchesBill(command: Command, originals: ReadonlyMap<string,Command>, key: string) {
  if (command.kind !== 'bill' && command.kind !== 'billSeries' && command.kind !== 'billOccurrence') return false
  const bill = billDetails(command, originals)
  if (!bill) throw Error('DAILY_SAMPLE_REFERENCE_INVALID')
  if (bill.billType === 'emi') return key === 'emi'
  if (bill.billType === 'school') return key === 'education' && bill.category === 'education'
  return key === bill.category
}

export function projectSampleHouseholdRemoval(entries: readonly Entry[], target: HouseholdRemovalTarget,
  assignments: readonly SampleAssignment[] = []) {
  const {key,householdId}=target
  if (householdId ? !validId(householdId) || key !== householdBudgetNote(householdId) : !presets.has(key))
    throw Error('DAILY_SAMPLE_CATEGORY_INVALID')
  const originals = new Map(entries.map(row=>[row.command.id,row.command]))
  if (originals.size !== entries.length) throw Error('DAILY_SAMPLE_DUPLICATE_ID')
  const links = new Map(assignments.map(row=>[row.operationId,row.categoryId]))
  const selected = new Set<string>()
  for (const {command} of entries) {
    if (command.kind==='income' || command.kind==='expense') {
      const assigned = links.get(command.id)
      if (householdId ? assigned === householdId : !assigned && command.category === key) selected.add(command.id)
    } else if (command.kind==='budget') {
      if (householdId ? command.note === householdBudgetNote(householdId) : command.category === key) selected.add(command.id)
    } else if (!householdId && matchesBill(command, originals, key)) selected.add(command.id)
  }
  for (const {command} of entries) {
    if (command.kind === 'billPay' && selected.has(command.obligationId)) selected.add(command.id)
    if (command.kind === 'billOccurrence' && selected.has(command.seriesId)) selected.add(command.id)
  }
  for (const {command} of entries) {
    if (command.kind === 'reversal' && selected.has(command.originalId)) selected.add(command.id)
    if ('correctionOf' in command && command.correctionOf &&
        selected.has(command.correctionOf) !== selected.has(command.id)) throw Error('DAILY_SAMPLE_CROSS_CATEGORY_CORRECTION')
  }
  return {
    removed: entries.filter(row=>selected.has(row.command.id)),
    remaining: entries.filter(row=>!selected.has(row.command.id)),
    remainingAssignments: assignments.filter(row=>!selected.has(row.operationId)),
  }
}

export function createSampleHouseholdRemovalLedger(initial: readonly Entry[], assignments: readonly SampleAssignment[] = []) {
  let snapshot = structuredClone({entries:initial, assignments})
  return {
    list: () => structuredClone(snapshot.entries),
    listAssignments: () => structuredClone(snapshot.assignments),
    apply(target: HouseholdRemovalTarget, validate: (entries:readonly Entry[])=>void = () => {}) {
      const plan=projectSampleHouseholdRemoval(snapshot.entries,target,snapshot.assignments)
      validate(structuredClone(plan.remaining))
      // One copy-on-write swap. A rejected validation cannot mutate either ledger or assignments.
      snapshot = structuredClone({entries:plan.remaining,assignments:plan.remainingAssignments})
      return structuredClone(plan)
    },
  }
}
