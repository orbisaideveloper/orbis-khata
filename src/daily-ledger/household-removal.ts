import { billDetails } from './household.ts'
import { validDate, validHouseholdRemovalKey, validId, type Command, type Entry, type HouseholdRemoval } from './journal.ts'
import { householdCategoryRoot, type CategoryAssignment, type CategoryRecord } from './category-master.ts'

export type HouseholdRemovalRequest = Readonly<{id:string;key:string;expected:string}>
const prefix = 'budget-category:household/'
export const householdRemovalCategoryId = (key:string) => key.startsWith(prefix) ? key.slice(prefix.length) : undefined

export const validRemovalRequest = (input: unknown): input is HouseholdRemovalRequest => {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false
  const p = input as Record<string,unknown>
  return Object.keys(p).length===3 && typeof p.id==='string' && validId(p.id) &&
    validHouseholdRemovalKey(p.key) && typeof p.expected==='string' && /^[a-f0-9]{64}$/u.test(p.expected)
}

export function householdAssignments(assignments:readonly CategoryAssignment[], categories:readonly CategoryRecord[]) {
  const children=new Set(categories.filter(category=>category.parentId===householdCategoryRoot).map(category=>category.id))
  return assignments.filter(link=>children.has(link.categoryId))
}

export function removalMarkers(entries: readonly Entry[]) {
  return entries.flatMap(({command})=>command.kind==='householdRemoval' ? [command] : [])
}

export function visibleHouseholdLedger(entries: readonly Entry[]) {
  const markers = removalMarkers(entries)
  if (markers.length===0) return entries
  const removed = new Set(markers.flatMap(command=>command.operationIds))
  return entries.filter(({command})=>command.kind!=='householdRemoval' && !removed.has(command.id))
}

function matchesBill(command: Command, originals: ReadonlyMap<string,Command>, key: string) {
  if (command.kind !== 'bill' && command.kind !== 'billSeries' && command.kind !== 'billOccurrence') return false
  const bill = billDetails(command, originals)
  if (!bill) throw new Error('DAILY_CATEGORY_REMOVAL_REFERENCE')
  if (bill.billType === 'emi') return key === 'emi'
  if (bill.billType === 'school') return key === 'education' && bill.category === 'education'
  return key === bill.category
}

function matchesBudget(command: Extract<Command,{kind:'budget'}>, key:string, custom?:string) {
  if (custom) return command.note === prefix + custom
  return command.category === key && !(command.category === 'other' && command.note.startsWith('budget-category:'))
}

function directMatch(command: Command, key:string, custom:string|undefined, assigned:string|undefined, originals: ReadonlyMap<string,Command>) {
  if (command.kind==='income' || command.kind==='expense')
    return custom ? assigned===custom : command.category===key && !assigned
  if (command.kind==='budget') return matchesBudget(command,key,custom)
  return !custom && matchesBill(command,originals,key)
}

function extendAndVerify(entries: readonly Entry[], selected:Set<string>) {
  for (const {command} of entries) {
    if (command.kind==='billPay' && selected.has(command.obligationId)) selected.add(command.id)
    if (command.kind==='billOccurrence' && selected.has(command.seriesId)) selected.add(command.id)
  }
  for (const {command} of entries) {
    if (command.kind==='reversal' && selected.has(command.originalId)) selected.add(command.id)
    if ('correctionOf' in command && command.correctionOf &&
        selected.has(command.correctionOf)!==selected.has(command.id)) throw new Error('DAILY_CATEGORY_REMOVAL_DEPENDENCY')
  }
}

/** Stable plan from the current owner snapshot, never a caller-supplied list of rows to delete. */
export async function householdRemovalPlan(raw: readonly Entry[], assignments: readonly CategoryAssignment[], key:string) {
  if (!validHouseholdRemovalKey(key)) throw new Error('DAILY_CATEGORY_REMOVAL_INVALID')
  if (removalMarkers(raw).some(row=>row.key===key)) throw new Error('DAILY_CATEGORY_ALREADY_REMOVED')
  const entries=visibleHouseholdLedger(raw)
  const originals=new Map(entries.map(({command})=>[command.id,command]))
  if (originals.size!==entries.length) throw new Error('DAILY_CATEGORY_REMOVAL_REFERENCE')
  const links=new Map(assignments.map(row=>[row.operationId,row.categoryId]))
  const custom=householdRemovalCategoryId(key)
  const selected=new Set<string>()
  for (const {command} of entries) {
    if (directMatch(command,key,custom,links.get(command.id),originals)) selected.add(command.id)
  }
  extendAndVerify(entries,selected)
  if (selected.size>5000) throw new Error('DAILY_CATEGORY_REMOVAL_LIMIT')
  // Keep the protocol order identical to the journal validator's code-unit order.
  const operationIds=[...selected].sort((left,right)=>left < right ? -1 : Number(left > right))
  const bytes=new TextEncoder().encode(JSON.stringify({key,operationIds}))
  const expected=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)), byte=>byte.toString(16).padStart(2,'0')).join('')
  return {operationIds,expected}
}

export async function prepareHouseholdRemoval(raw:readonly Entry[], assignments:readonly CategoryAssignment[],
  request:HouseholdRemovalRequest, day:string):Promise<HouseholdRemoval> {
  if(!validRemovalRequest(request) || !validDate(day)) throw new Error('DAILY_CATEGORY_REMOVAL_INVALID')
  const plan=await householdRemovalPlan(raw,assignments,request.key)
  if(plan.expected!==request.expected) throw new Error('DAILY_CATEGORY_REMOVAL_STALE')
  return {version:1,id:request.id,date:day,note:'',kind:'householdRemoval',key:request.key,operationIds:plan.operationIds}
}

function referencedOperations(command:Command): readonly (string|undefined)[] {
  switch (command.kind) {
    case 'reversal': return [command.originalId]
    case 'billOccurrence': return [command.seriesId]
    case 'billPay': return [command.obligationId,command.correctionOf]
    default: return 'correctionOf' in command ? [command.correctionOf] : []
  }
}

/** Gate ordinary writes: a disabled category or removed receipt cannot be referenced by a stale UI. */
export function assertHouseholdRemovalWrite(command:Command, markers:readonly HouseholdRemoval[], assigned?:string) {
  if(markers.length===0) return
  const refs = referencedOperations(command)
  for (const {key,operationIds} of markers) {
    if (refs.some(id=>id && operationIds.includes(id))) throw new Error('DAILY_CATEGORY_ALREADY_REMOVED')
    const custom=householdRemovalCategoryId(key)
    if (command.kind!=='billOccurrence' && directMatch(command,key,custom,assigned,new Map()))
      throw new Error('DAILY_CATEGORY_ALREADY_REMOVED')
  }
}

export async function replayHouseholdRemoval(existing:HouseholdRemoval, request:HouseholdRemovalRequest) {
  const bytes=new TextEncoder().encode(JSON.stringify({key:existing.key,operationIds:existing.operationIds}))
  const expected=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)), byte=>byte.toString(16).padStart(2,'0')).join('')
  if(existing.key!==request.key || expected!==request.expected) throw new Error('DAILY_CATEGORY_REMOVAL_STALE')
}
