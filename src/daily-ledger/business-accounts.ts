import type { PartyCorrection } from './party-correction.ts'
import { isBusinessCommand, type BusinessCash, type BusinessCategory, type BusinessMasterChange, type BusinessParty, type Command, type Entry } from './journal.ts'

type BusinessMaster = BusinessParty | BusinessCategory
export type MasterState = BusinessMaster & Readonly<{ revisionId: string; retired: boolean }>
export function projectBusinessMasters(entries: Iterable<Entry>): MasterState[] {
  const changes = new Map<string, BusinessMasterChange>()
  const masters: BusinessMaster[] = []
  for (const { command } of entries) {
    if (command.kind === 'businessParty' || command.kind === 'businessCategory') masters.push(command)
    if (command.kind === 'businessMasterChange') {
      if (changes.has(command.previousId)) throw new Error('DAILY_BUSINESS_MASTER_CONFLICT')
      changes.set(command.previousId, command)
    }
  }
  const consumed = new Set<string>()
  const states = masters.map(master => {
    let state: MasterState = { ...master, revisionId: master.id, retired: false }
    let change = changes.get(state.revisionId)
    while (change) {
      if (change.targetId !== master.id || state.retired || consumed.has(change.id)) {
        throw new Error('DAILY_BUSINESS_MASTER_CONFLICT')
      }
      consumed.add(change.id)
      state = { ...state, revisionId: change.id, retired: change.action === 'retire',
        ...(change.action === 'rename' && { name: change.name }) }
      change = changes.get(state.revisionId)
    }
    return state
  })
  if (consumed.size !== changes.size) throw new Error('DAILY_BUSINESS_MASTER_CONFLICT')
  return states
}

/** Commands are admitted against the authenticated owner's history under the existing writer lock. */
export function assertBusinessReferences(command: Command, history: Iterable<Entry>, atomicCorrection = false) {
  if (!isBusinessCommand(command)) return
  const entries = [...history]
  const commands = entries.map(entry => entry.command)
  const masters = projectBusinessMasters(entries)
  if (command.kind === 'businessCash') {
    assertCashReferences(command, commands, masters, atomicCorrection)
  } else if (command.kind === 'businessMasterChange') {
    assertMasterChange(command, masters)
  } else if (command.kind === 'businessParty') {
    assertUniqueMaster(command, masters)
  } else {
    assertCategory(command, masters)
  }
}

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

function assertUniqueMaster(candidate: BusinessMaster, masters: readonly MasterState[]) {
  const duplicate = masters.some(row => {
    if (row.id === candidate.id || row.retired || !sameName(row.name, candidate.name)) return false
    if (row.kind === 'businessParty' && candidate.kind === 'businessParty') {
      return sameName(row.detail ?? '', candidate.detail ?? '')
    }
    return row.kind === 'businessCategory' && candidate.kind === 'businessCategory' &&
      row.direction === candidate.direction && row.parentId === candidate.parentId
  })
  if (duplicate) throw new Error('DAILY_BUSINESS_DUPLICATE')
}

function assertMasterChange(command: BusinessMasterChange, masters: readonly MasterState[]) {
  const target = masters.find(row => row.id === command.targetId)
  if (!target || target.retired || target.revisionId !== command.previousId) {
    throw new Error('DAILY_BUSINESS_MASTER_CONFLICT')
  }
  if (command.action === 'rename') {
    assertUniqueMaster({ ...target, name: command.name }, masters)
    return
  }
  if (target.kind === 'businessCategory' && masters.some(row =>
    row.kind === 'businessCategory' && row.parentId === target.id && !row.retired)) {
    throw new Error('DAILY_BUSINESS_MASTER_CHILDREN')
  }
}

function assertCategory(command: BusinessCategory, masters: readonly MasterState[]) {
  if (command.parentId) {
    const parent = masters.find(row => row.id === command.parentId)
    if (parent?.kind !== 'businessCategory' || parent.retired || parent.parentId || parent.direction !== command.direction) {
      throw new Error('DAILY_REFERENCE_INVALID')
    }
  }
  assertUniqueMaster(command, masters)
}

function permittedMaster(master: MasterState, originalId: string | undefined) {
  return !master.retired || master.id === originalId
}

function assertCashReferences(command: BusinessCash, commands: readonly Command[], masters: readonly MasterState[], atomic: boolean) {
  const { partyId, categoryId, subcategoryId, direction, correctionOf } = command
  const party = masters.find(row => row.id === partyId)
  const category = masters.find(row => row.id === categoryId)
  const subcategory = masters.find(row => row.id === subcategoryId)
  const original = atomic && correctionOf ? commands.find(row => row.kind === 'businessCash' && row.id === correctionOf) : undefined
  const prior = original?.kind === 'businessCash' && original.direction === direction ? original : undefined
  if (party?.kind !== 'businessParty' || !permittedMaster(party, prior?.partyId) ||
      category?.kind !== 'businessCategory' || !permittedMaster(category, prior?.categoryId) ||
      category.parentId || category.direction !== direction ||
      (subcategoryId && (subcategory?.kind !== 'businessCategory' || !permittedMaster(subcategory, prior?.subcategoryId) ||
        subcategory.parentId !== categoryId || subcategory.direction !== direction))) throw new Error('DAILY_REFERENCE_INVALID')
  if (correctionOf && (!atomic || !original ||
      !commands.some(row => row.kind === 'reversal' && row.originalId === correctionOf) ||
      commands.some(row => row.kind === 'businessCash' && row.correctionOf === correctionOf))) {
    throw new Error('DAILY_CORRECTION_INVALID')
  }
}

export function businessHistory(entries: readonly Entry[]) {
  const reversed = new Set(entries.flatMap(({ command }) => command.kind === 'reversal' ? [command.originalId] : []))
  return entries.flatMap(({ command }) => command.kind === 'businessCash' && !reversed.has(command.id) ? [command] : [])
}

export function businessPartyBalance(rows: readonly BusinessCash[], partyId: string, date: string, editedId?: string) {
  // The journal is newest-first by committed revision for equal dates.
  const edited = rows.findIndex(row => row.id === editedId && row.date === date)
  return rows.reduce((amount, row, index) => {
    if (row.partyId !== partyId || row.date > date || row.id === editedId || (row.date === date && index < edited)) return amount
    return amount + (row.direction === 'receive' ? 1n : -1n) * BigInt(row.amountMinor)
  }, 0n)
}

export function projectBusinessRows(entries: readonly Entry[]) {
  const commands = new Map(projectBusinessMasters(entries).map(command => [command.id, command]))
  const categoryName = (id?: string) => {
    const category = id && commands.get(id)
    return category && category.kind === 'businessCategory' ? category.name : undefined
  }
  return businessHistory(entries).map((row, order) => {
    const party = commands.get(row.partyId)
    let name = '—'
    if (party?.kind === 'businessParty') name = party.detail ? party.name + ' · ' + party.detail : party.name
    return { id: row.id, date: row.date, order, name, kind: row.direction === 'receive' ? 'collection' as const : 'expense' as const,
      minor: BigInt(row.amountMinor), category: categoryName(row.categoryId), subcategory: categoryName(row.subcategoryId),
      note: row.note, reference: row.reference }
  })
}

const noWriteCodes = new Set(['DAILY_COMMAND_INVALID', 'DAILY_REFERENCE_INVALID', 'DAILY_CORRECTION_INVALID',
  'DAILY_DATE_INVALID', 'DAILY_AMOUNT_INVALID'])

/** A network failure or an incomplete/contradictory journal is never a rejection. */
export async function businessRejectionConfirmed(
  reason: unknown, command: BusinessCash, correction: PartyCorrection | undefined,
  list: () => Promise<readonly { command: { id: string } }[]>, web = false,
): Promise<boolean> {
  if (!(reason instanceof Error) || !noWriteCodes.has(reason.message)) return false
  if (web && (!('status' in reason) || (reason.status !== 400 && reason.status !== 422))) return false
  try {
    return !(await list()).some(row => row.command.id === command.id || row.command.id === correction?.reversal.id)
  } catch { return false }
}

export class BusinessIntentRejected extends Error {}
