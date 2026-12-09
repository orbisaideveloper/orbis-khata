import type { PartyCorrection } from './party-correction.ts'
import { isBusinessCommand, type BusinessCash, type BusinessCategory, type Command, type Entry } from './journal.ts'

/** Commands are admitted against the authenticated owner's history under the existing writer lock. */
export function assertBusinessReferences(command: Command, history: Iterable<Entry>, atomicCorrection = false) {
  if (!isBusinessCommand(command)) return
  const commands = [...history].map(entry => entry.command)
  if (command.kind === 'businessCash') {
    assertCashReferences(command, commands, atomicCorrection)
  } else if (command.kind === 'businessParty') {
    if (commands.some(row => row.kind === 'businessParty' && sameName(row.name, command.name) &&
        sameName(row.detail ?? '', command.detail ?? ''))) throw new Error('DAILY_BUSINESS_DUPLICATE')
  } else {
    assertCategory(command, commands)
  }
}

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

function assertCategory(command: BusinessCategory, commands: readonly Command[]) {
  if (command.parentId) {
    const parent = commands.find(row => row.id === command.parentId)
    if (parent?.kind !== 'businessCategory' || parent.parentId || parent.direction !== command.direction) {
      throw new Error('DAILY_REFERENCE_INVALID')
    }
  }
  if (commands.some(row => row.kind === 'businessCategory' && row.direction === command.direction &&
      row.parentId === command.parentId && sameName(row.name, command.name))) {
    throw new Error('DAILY_BUSINESS_DUPLICATE')
  }
}

function assertCashReferences(command: BusinessCash, commands: readonly Command[], atomic: boolean) {
  const { partyId, categoryId, subcategoryId, direction, correctionOf } = command
  const party = commands.find(row => row.id === partyId)
  const category = commands.find(row => row.id === categoryId)
  const subcategory = commands.find(row => row.id === subcategoryId)
  if (party?.kind !== 'businessParty' || category?.kind !== 'businessCategory' ||
      category.parentId || category.direction !== direction ||
      (subcategoryId && (subcategory?.kind !== 'businessCategory' ||
        subcategory.parentId !== categoryId || subcategory.direction !== direction))) throw new Error('DAILY_REFERENCE_INVALID')
  if (correctionOf && (!atomic || !commands.some(row => row.kind === 'businessCash' && row.id === correctionOf) ||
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
  const commands = new Map(entries.map(({ command }) => [command.id, command]))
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
