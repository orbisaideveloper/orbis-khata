import { isMonthlyAnchor, recurringDueDate } from './calendar.ts'

export type Wallet = 'cash' | 'bank'
export const categories = ['food', 'monthlyBillBudget', 'travel', 'health', 'education', 'other', 'home'] as const
export type Category = typeof categories[number]
export const isCategory = (value: unknown): value is Category => (categories as readonly unknown[]).includes(value)
type Account = Wallet | 'income' | 'expense' | 'receivable' | 'payable' | 'openingEquity'
export const billTypes = ['electricity', 'gas', 'rent', 'internet', 'school', 'mobileRecharge', 'water', 'emi', 'other'] as const
export type BillType = typeof billTypes[number]
type BillTerms = Readonly<{ billType: BillType; category: Category; dueDate: string; amountMinor: string }>
type Header = Readonly<{ version: 1; id: string; date: string; note: string }>
export type OpeningDueKind = 'openingReceivable' | 'openingPayable'
export const isOpeningDue = (kind: string): kind is OpeningDueKind => kind === 'openingReceivable' || kind === 'openingPayable'

export function loanDirection(kind: 'borrow' | 'lend' | OpeningDueKind) {
  if (kind === 'openingReceivable') return 'lend'
  if (kind === 'openingPayable') return 'borrow'
  return kind
}

export type BusinessDirection = 'receive' | 'payment'
export type BusinessParty = Header & Readonly<{ kind: 'businessParty'; name: string; detail?: string }>
export type BusinessCategory = Header & Readonly<{ kind: 'businessCategory'; direction: BusinessDirection; name: string; parentId?: string }>
export type BusinessCash = Header & Readonly<{ kind: 'businessCash'; direction: BusinessDirection; amountMinor: string;
  partyId: string; categoryId: string; subcategoryId?: string; reference?: string; correctionOf?: string }>
export type BusinessMasterChange = Header & Readonly<{
  kind: 'businessMasterChange'; targetId: string; previousId: string
}> & (Readonly<{ action: 'rename'; name: string }> | Readonly<{ action: 'retire' }>)
export type BusinessCommand = BusinessParty | BusinessCategory | BusinessCash | BusinessMasterChange
const removableHouseholdCategories = ['food','monthlyBillBudget','emi','education','travel','home'] as const
export type HouseholdRemoval = Header & Readonly<{kind:'householdRemoval'; key:string; operationIds:readonly string[]}>


export type Command = BusinessCommand | HouseholdRemoval | (Header & (
  | Readonly<{ kind: 'opening'; wallet: Wallet; amountMinor: string; correctionOf?: string }>
  | Readonly<{ kind: OpeningDueKind; personId: string; amountMinor: string; correctionOf?: string }>
  | Readonly<{ kind: 'bankSavings'; amountMinor: string }>
  | Readonly<{ kind: 'income'; wallet: Wallet; amountMinor: string; correctionOf?: string; category?: Category; categoryLabel?: string }>
  | Readonly<{ kind: 'expense'; wallet: Wallet; amountMinor: string; correctionOf?: string; category?: Category; categoryLabel?: string }>
  | Readonly<{ kind: 'transfer'; from: Wallet; to: Wallet; amountMinor: string; correctionOf?: string }>
  | Readonly<{ kind: 'reversal'; originalId: string }>
  | Readonly<{ kind: 'budget'; category: Category; amountMinor: string }>
  | Readonly<{ kind: 'person'; name: string; phone?: string; address?: string }>
  | Readonly<{ kind: 'borrow' | 'lend'; personId: string; wallet: Wallet; amountMinor: string; correctionOf?: string }>
  | Readonly<{ kind: 'loanRepay' | 'billPay'; obligationId: string; wallet: Wallet; amountMinor: string; correctionOf?: string }>
  | (Readonly<{ kind: 'bill'; correctionOf?: string }> & BillTerms)
  | (Readonly<{ kind: 'billSeries'; anchorDay?: number }> & BillTerms)
  | Readonly<{ kind: 'billOccurrence'; seriesId: string }>
))
type Posting = Readonly<{ id: string; account: Account; delta: string }>
export type Entry = Readonly<{ command: Command; postings: readonly Posting[] }>

export const validId = (value: string) => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(value)
export const validDate = (date: string) => /^\d{4}-\d{2}-\d{2}$/u.test(date) &&
  Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date
const wallet = (value: unknown): value is Wallet => value === 'cash' || value === 'bank'
export { minor as parseAmount } from '../accounting/model.ts'

type AmountCommand = Extract<Command, { amountMinor: string }>
type BillCommand = Extract<Command, { kind: 'bill' | 'billSeries' }>

function normalizeBill(input: BillCommand, header: Header, correction: { correctionOf?: string }): Command {
  if (!billTypes.includes(input.billType) || !isCategory(input.category) || !validDate(input.dueDate)) {
    throw new Error('DAILY_COMMAND_INVALID')
  }
  const terms = { ...header, kind: input.kind, amountMinor: input.amountMinor, billType: input.billType, category: input.category, dueDate: input.dueDate }
  if (input.kind === 'bill') {
    if (input.dueDate < input.date) throw new Error('DAILY_COMMAND_INVALID')
    return { ...terms, kind: input.kind, ...correction }
  }
  if (input.anchorDay === null) throw new Error('DAILY_COMMAND_INVALID')
  const anchor = input.anchorDay ?? Number(input.dueDate.slice(8))
  if (!isMonthlyAnchor(anchor) || recurringDueDate(input.date.slice(0, 7), anchor) !== input.dueDate) {
    throw new Error('DAILY_COMMAND_INVALID')
  }
  if (input.anchorDay === undefined) return { ...terms, kind: input.kind }
  // Keep legacy serialized commands and their pending-outbox digests byte-for-byte.
  return { ...terms, kind: input.kind, anchorDay: anchor }
}

function normalizeWallet(input: Exclude<AmountCommand, BillCommand | { kind: 'transfer' | 'budget' | OpeningDueKind | 'bankSavings' | 'businessCash' }>,
  header: Header, correction: { correctionOf?: string }): Command {
  if (!wallet(input.wallet)) throw new Error('DAILY_COMMAND_INVALID')
  const { kind, amountMinor } = input
  const common = { ...header, kind, amountMinor }
  switch (kind) {
    case 'opening':
      if (!header.note) throw new Error('DAILY_OPENING_SOURCE_REQUIRED')
      return { ...common, kind, wallet: input.wallet, ...correction }
    case 'income':
    case 'expense':
      if (input.category !== undefined && !isCategory(input.category)) throw new Error('DAILY_COMMAND_INVALID')
      return { ...common, kind, wallet: input.wallet, ...(input.category && { category: input.category }),
        ...(input.categoryLabel !== undefined && { categoryLabel: normalizeName(input.categoryLabel) }), ...correction }
    case 'borrow':
    case 'lend':
      if (!validId(input.personId)) throw new Error('DAILY_COMMAND_INVALID')
      return { ...common, kind, personId: input.personId, wallet: input.wallet, ...correction }
    case 'loanRepay':
    case 'billPay':
      if (!validId(input.obligationId)) throw new Error('DAILY_COMMAND_INVALID')
      return { ...common, kind, obligationId: input.obligationId, wallet: input.wallet, ...correction }
    default:
      throw new Error('DAILY_COMMAND_INVALID')
  }
}

function normalizeAmount(input: AmountCommand, header: Header, correction: { correctionOf?: string }): Command {
  const { kind, amountMinor } = input
  if (input.kind === 'businessCash') return normalizeBusinessCash(input, header, correction)
  if (kind === 'bankSavings' && amountMinor === '0') return { ...header, kind, amountMinor }
  if (typeof amountMinor !== 'string' || !/^[1-9]\d{0,11}$/u.test(amountMinor)) throw new Error('DAILY_AMOUNT_INVALID')
  switch (kind) {
    case 'bankSavings':
      return { ...header, kind, amountMinor }
    case 'openingReceivable':
    case 'openingPayable':
      if (!validId(input.personId)) throw new Error('DAILY_REFERENCE_INVALID')
      return { ...header, kind, personId: input.personId, amountMinor, ...correction }
    case 'transfer':
      if (!wallet(input.from) || !wallet(input.to) || input.from === input.to) throw new Error('DAILY_COMMAND_INVALID')
      return { ...header, kind, amountMinor, from: input.from, to: input.to, ...correction }
    case 'budget':
      if (!isCategory(input.category) || !input.date.endsWith('-01')) throw new Error('DAILY_COMMAND_INVALID')
      return { ...header, kind, amountMinor, category: input.category }
    case 'bill':
    case 'billSeries':
      // The order of these properties is part of older backup digests.
      return normalizeBill(input, header, correction)
    default:
      return normalizeWallet(input, header, correction)
  }
}

function normalizeName(value: unknown) {
  const name = typeof value === 'string' ? value.trim().normalize('NFC') : ''
  if (!name || name.length > 80) throw new Error('DAILY_COMMAND_INVALID')
  return name
}

function optionalContact(value: unknown, max: number): string | undefined {
  if (value === undefined || value === '') return undefined
  if (typeof value !== 'string') throw new Error('DAILY_COMMAND_INVALID')
  const trimmed = value.trim().normalize('NFC')
  if (!trimmed || trimmed.length > max || Array.from(trimmed).some(character => { const n = character.codePointAt(0)!; return n < 32 || n === 127 })) throw new Error('DAILY_COMMAND_INVALID')
  return trimmed
}

function normalizePerson(input: Extract<Command, { kind: 'person' }>, header: Header): Command {
  const phone = optionalContact(input.phone, 32)
  const address = optionalContact(input.address, 240)
  return { ...header, kind: 'person', name: normalizeName(input.name),
    ...(phone === undefined ? {} : { phone }), ...(address === undefined ? {} : { address }) }
}

function businessDirection(direction: BusinessDirection) {
  if (direction !== 'receive' && direction !== 'payment') throw new Error('DAILY_COMMAND_INVALID')
  return direction
}

function businessOptional(value: unknown, max: number) {
  const field = optionalContact(value, max)
  if (field && /[\p{Cc}\p{Cf}]/u.test(field)) throw new Error('DAILY_COMMAND_INVALID')
  return field
}

function businessName(value: unknown) {
  const name = businessOptional(value, 80)
  if (!name) throw new Error('DAILY_COMMAND_INVALID')
  return name
}

function normalizeBusinessCash(input: BusinessCash, header: Header, correction: { correctionOf?: string }): BusinessCash {
  if (!validId(input.partyId) || !validId(input.categoryId) ||
    (input.subcategoryId !== undefined && !validId(input.subcategoryId))) throw new Error('DAILY_REFERENCE_INVALID')
  if (typeof input.amountMinor !== 'string' ||
    (!/^[1-9]\d{0,11}$/u.test(input.amountMinor) && !(input.amountMinor === '0' && correction.correctionOf))) {
    throw new Error('DAILY_AMOUNT_INVALID')
  }
  const reference = businessOptional(input.reference, 80)
  return { ...header, kind: 'businessCash', direction: businessDirection(input.direction), amountMinor: input.amountMinor,
    partyId: input.partyId, categoryId: input.categoryId, ...(input.subcategoryId && { subcategoryId: input.subcategoryId }),
    ...(reference && { reference }), ...correction }
}

function normalizeBusinessMaster(input: BusinessParty | BusinessCategory, header: Header): Command {
  if (input.kind === 'businessParty') {
    const detail = businessOptional(input.detail, 80)
    return { ...header, kind: input.kind, name: businessName(input.name), ...(detail && { detail }) }
  }
  if (input.parentId !== undefined && (!validId(input.parentId) || input.parentId === input.id)) {
    throw new Error('DAILY_REFERENCE_INVALID')
  }
  return { ...header, kind: input.kind, direction: businessDirection(input.direction), name: businessName(input.name),
    ...(input.parentId && { parentId: input.parentId }) }
}

function normalizeMasterChange(input: BusinessMasterChange, header: Header): BusinessMasterChange {
  if (!validId(input.targetId) || !validId(input.previousId) || input.targetId === input.id || input.previousId === input.id) {
    throw new Error('DAILY_REFERENCE_INVALID')
  }
  const common = { ...header, kind: 'businessMasterChange' as const, targetId: input.targetId, previousId: input.previousId }
  if (input.action === 'rename') return { ...common, action: input.action, name: businessName(input.name) }
  if (input.action === 'retire' && !('name' in input)) return { ...common, action: input.action }
  throw new Error('DAILY_COMMAND_INVALID')
}

export function isBusinessCommand(command: Command): command is BusinessCommand {
  return command.kind === 'businessParty' || command.kind === 'businessCategory' ||
    command.kind === 'businessCash' || command.kind === 'businessMasterChange'
}

function normalizeHouseholdRemoval(input: HouseholdRemoval, header: Header): HouseholdRemoval {
  const ids = input.operationIds
  if (!validHouseholdRemovalKey(input.key) || !Array.isArray(ids) || ids.length > 5000 ||
      ids.some((id,index) => !validId(id) || id === input.id || (index > 0 && ids[index-1] >= id))) {
    throw new Error('DAILY_CATEGORY_REMOVAL_INVALID')
  }
  return { ...header, kind: input.kind, key:input.key, operationIds:[...ids] }
}

export function normalize(input: Command): Command {
  if (input.version !== 1 || !validId(input.id) || !validDate(input.date) ||
      typeof input.note !== 'string' || input.note.length > 240) throw new Error('DAILY_COMMAND_INVALID')
  const header = { version: 1 as const, id: input.id, date: input.date, note: input.note.trim() }
  const { kind } = input
  if (kind === 'householdRemoval') return normalizeHouseholdRemoval(input, header)
  if (kind === 'reversal') {
    if (!validId(input.originalId) || input.originalId === input.id) throw new Error('DAILY_REVERSAL_INVALID')
    return { ...header, kind, originalId: input.originalId }
  }
  const correctionOf = 'correctionOf' in input ? input.correctionOf : undefined
  if (correctionOf !== undefined && (!validId(correctionOf) || correctionOf === input.id)) {
    throw new Error('DAILY_COMMAND_INVALID')
  }
  switch (kind) {
    case 'businessMasterChange':
      return normalizeMasterChange(input, header)
    case 'businessParty':
    case 'businessCategory':
      return normalizeBusinessMaster(input, header)
    case 'person':
      return normalizePerson(input, header)
    case 'billOccurrence':
      if (!validId(input.seriesId) || input.id === input.seriesId) throw new Error('DAILY_COMMAND_INVALID')
      return { ...header, kind, seriesId: input.seriesId }
    default:
      if (!('amountMinor' in input)) throw new Error('DAILY_COMMAND_INVALID')
      return normalizeAmount(input, header, correctionOf ? { correctionOf } : {})
  }
}

export function validHouseholdRemovalKey(key: unknown): key is string {
  if (typeof key !== 'string') return false
  const prefix = 'budget-category:household/'
  return (removableHouseholdCategories as readonly string[]).includes(key) ||
    (key.startsWith(prefix) && validId(key.slice(prefix.length)))
}

const child = (id: string, slot: number) => id + ':' + slot
function postCount(command: Command) {
  if (command.kind === 'businessParty' || command.kind === 'businessCategory' || command.kind === 'businessMasterChange' ||
      (command.kind === 'businessCash' && command.amountMinor === '0')) return 0
  return command.kind === 'householdRemoval' || command.kind === 'budget' || command.kind === 'person' || command.kind === 'bill' ||
    command.kind === 'billSeries' || command.kind === 'billOccurrence' || command.kind === 'bankSavings' ? 0 : 2
}

export function envelope(owner: string, command: Command, postingCount = postCount(command)) {
  return { protocolVersion: 1, scopeKind: 'personal_ledger', scopeId: owner, operationId: command.id,
    command, childIds: Array.from({ length: postingCount }, (_, slot) => child(command.id, slot)) }
}

function postReversal(command: Extract<Command, { kind: 'reversal' }>, original?: Entry): Entry {
  if (!original) throw new Error('DAILY_REVERSAL_INVALID')
  if (original.command.id !== command.originalId || original.command.kind === 'reversal' ||
      command.date < original.command.date) throw new Error('DAILY_REVERSAL_INVALID')
  if (!original.postings.length && original.command.kind !== 'bill' && original.command.kind !== 'billOccurrence' && original.command.kind !== 'businessCash') {
    throw new Error('DAILY_REVERSAL_INVALID')
  }
  return { command, postings: original.postings.map((row, i) => ({
    id: child(command.id, i), account: row.account, delta: (-BigInt(row.delta)).toString(),
  })) }
}

export function post(command: Command, original?: Entry): Entry {
  switch (command.kind) {
    case 'businessParty':
    case 'businessCategory':
    case 'businessMasterChange':
      return { command, postings: [] }
    case 'businessCash':
      if (command.amountMinor === '0') return { command, postings: [] }
      return command.direction === 'receive' ? pair(command, 'cash', 'income', command.amountMinor)
        : pair(command, 'expense', 'cash', command.amountMinor)
    case 'householdRemoval':
    case 'budget':
    case 'person':
    case 'bill':
    case 'billSeries':
    case 'billOccurrence':
    case 'bankSavings':
      return { command, postings: [] }
    case 'reversal':
      return postReversal(command, original)
    case 'transfer':
      return pair(command, command.to, command.from, command.amountMinor)
    case 'opening':
      return pair(command, command.wallet, 'openingEquity', command.amountMinor)
    case 'openingReceivable':
      return pair(command, 'receivable', 'openingEquity', command.amountMinor)
    case 'openingPayable':
      return pair(command, 'openingEquity', 'payable', command.amountMinor)
    case 'income':
      return pair(command, command.wallet, 'income', command.amountMinor)
    case 'expense':
      return pair(command, 'expense', command.wallet, command.amountMinor)
    case 'borrow':
      return pair(command, command.wallet, 'payable', command.amountMinor)
    case 'lend':
      return pair(command, 'receivable', command.wallet, command.amountMinor)
    case 'billPay':
      if (original?.command.id === command.obligationId &&
          (original.command.kind === 'bill' || original.command.kind === 'billOccurrence')) {
        return pair(command, 'expense', command.wallet, command.amountMinor)
      }
      break
    case 'loanRepay':
      if (original?.command.id !== command.obligationId) break
      if (original.command.kind === 'borrow' || original.command.kind === 'openingPayable') return pair(command, 'payable', command.wallet, command.amountMinor)
      if (original.command.kind === 'lend' || original.command.kind === 'openingReceivable') return pair(command, command.wallet, 'receivable', command.amountMinor)
      break
  }
  throw new Error('DAILY_REFERENCE_INVALID')
}

function pair(command: Command, debit: Account, credit: Account, amountMinor: string): Entry {
  return { command, postings: [
    { id: child(command.id, 0), account: debit, delta: amountMinor },
    { id: child(command.id, 1), account: credit, delta: '-' + amountMinor },
  ] }
}

type Earnings = Record<'income' | 'expense', bigint>

function tallyPosting(row: Posting, balance: Record<Wallet, bigint>, month: Earnings, day: Earnings,
  inMonth: boolean, onDay: boolean) {
  if (wallet(row.account)) {
    balance[row.account] += BigInt(row.delta)
    return
  }
  if (!inMonth || (row.account !== 'income' && row.account !== 'expense')) return
  const delta = BigInt(row.delta) * (row.account === 'income' ? -1n : 1n)
  month[row.account] += delta
  if (onDay) day[row.account] += delta
}

export function businessWalletOperations(entries: readonly Entry[]): ReadonlySet<string> {
  return new Set(entries.flatMap(({command}) => command.kind === 'businessCash' ? [command.id] : []))
}

export function isBusinessWalletMovement(command: Command, businessOperations: ReadonlySet<string>) {
  return command.kind === 'businessCash' || (command.kind === 'reversal' && businessOperations.has(command.originalId))
}

// The Income display excludes business receipts. The main wallet and journal postings stay shared.
export function summarizeDailyIncome(entries: readonly Entry[], today: string, businessOperations = businessWalletOperations(entries)) {
  return summarizeWithDisplayScope(entries, today, businessOperations)
}

export function summarize(entries: readonly Entry[], today: string) {
  return summarizeWithDisplayScope(entries, today)
}

function summarizeWithDisplayScope(entries: readonly Entry[], today: string, businessOperations?: ReadonlySet<string>) {
  const balance = { cash: 0n, bank: 0n }
  const month = { income: 0n, expense: 0n }
  const day = { income: 0n, expense: 0n }
  const period = today.slice(0, 7)
  for (const { command, postings } of entries) {
    if (command.date > today) continue
    const inMonth = command.date.startsWith(period)
    const business = businessOperations && isBusinessWalletMovement(command, businessOperations)
    for (const row of postings) {
      if (business && row.account === 'income') continue
      tallyPosting(row, balance, month, day, inMonth, command.date === today)
    }
  }
  return { balance, month, day }
}
