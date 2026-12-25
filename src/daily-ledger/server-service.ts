import { assertHouseholdRemovalWrite, householdRemovalCategoryId, prepareHouseholdRemoval, replayHouseholdRemoval, type HouseholdRemovalRequest } from './household-removal.ts'
import { assertBusinessReferences } from './business-accounts.ts'
import { applyPartyCorrection, partyCorrectionCommands } from './party-correction.ts'
import { personOpeningCommands, type PersonOpening } from './person-opening.ts'
import { householdCategoryRoot, type CategoryAssignment, type CategoryChange, type CategoryRecord } from './category-master.ts'
import { GatewayRejection } from '../accounting/gateway-admission.ts'
import { needsHouseholdHistory, postHousehold } from './household.ts'
import { matchesRemoteLedgerGrant } from './integration-contracts.ts'
import { isBusinessCommand, isOpeningDue, normalize, post, validDate, validId, type Command, type Entry, type HouseholdRemoval } from './journal.ts'
import { dailyWebInput, type AuditEvent, type AuditPage, type Page, type Receipt } from './web-contract.ts'

type LedgerGrant = NonNullable<Parameters<typeof matchesRemoteLedgerGrant>[0]>
export type DailyLedgerPrincipal = Readonly<{
  orbisIdentityId: string
  dailyLedger?: LedgerGrant
  dailyLedgerAudit?: LedgerGrant
  dailyLedgerTestSession?: true
}>

interface LockedJournal {
  find(operationId: string): Promise<Receipt | undefined>
  history(): Promise<readonly Entry[]>
  append(entry: Entry, digest: string): Promise<Receipt>
  removalMarkers?(): Promise<readonly HouseholdRemoval[]>
  householdAssignments?(): Promise<readonly CategoryAssignment[]>
  category?(id: string): Promise<CategoryRecord | undefined>
  findCategoryAssignment?(operationId: string): Promise<string | undefined>
  tagCategory?(operationId: string, categoryId: string): Promise<void>
}
export interface DailyLedgerDatabase {
  write<T>(owner: string, work: (journal: LockedJournal) => Promise<T>): Promise<T>
  page(owner: string, after: string, through?: string): Promise<Page>
  readonly atomicHouseholdRemoval?: boolean
  categoryList?(owner: string): Promise<readonly CategoryRecord[]>
  categorySave?(owner: string, change: CategoryChange): Promise<CategoryRecord>
}

const commandErrors = new Set([
  'DAILY_COMMAND_INVALID', 'DAILY_CORRECTION_INVALID', 'DAILY_OCCURRENCE_EXISTS', 'DAILY_OCCURRENCE_MONTH',
  'DAILY_OPENING_EXISTS', 'DAILY_OPENING_SOURCE_REQUIRED', 'DAILY_REFERENCE_INVALID', 'DAILY_REVERSAL_INVALID',
  'DAILY_CATEGORY_REMOVAL_INVALID', 'DAILY_CATEGORY_ALREADY_REMOVED', 'DAILY_CATEGORY_REMOVAL_LIMIT',
  'DAILY_CATEGORY_REMOVAL_DEPENDENCY', 'DAILY_CATEGORY_REMOVAL_STALE', 'DAILY_CATEGORY_REMOVAL_REFERENCE',
  'DAILY_SAVINGS_EXCEEDS_BANK', 'DAILY_AMOUNT_INVALID', 'DAILY_BUSINESS_DUPLICATE', 'DAILY_BUSINESS_MASTER_CONFLICT', 'DAILY_BUSINESS_MASTER_CHILDREN', 'DAILY_RECURRING_DATE_INVALID', 'DAILY_SETTLEMENT_EXISTS', 'DAILY_SETTLEMENT_LIMIT',
])

function validate<T>(work: () => T): T {
  try { return work() }
  catch (error) {
    if (error instanceof Error && commandErrors.has(error.message)) throw new GatewayRejection(422, error.message)
    throw error
  }
}

function commandFromJson(input: unknown) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      !('id' in input) || typeof input.id !== 'string' ||
      !('date' in input) || typeof input.date !== 'string') {
    throw new GatewayRejection(400, 'DAILY_COMMAND_INVALID')
  }
  const command = validate(() => normalize(input as Command))
  if (Object.keys(input).some(key => !Object.hasOwn(command, key))) {
    throw new GatewayRejection(400, 'DAILY_COMMAND_INVALID')
  }
  return command
}

async function digestCommand(command: Command) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(command)))
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

async function appendCommand(journal: LockedJournal, command: Command, currentDay: string, atomicCorrection = false, householdAssignment?: string) {
  const digest = await digestCommand(command)
  const existing = await journal.find(command.id)
  if (existing) {
    if (existing.digest !== digest) throw new GatewayRejection(409, 'DAILY_OPERATION_CONFLICT')
    return existing
  }
  if (!validDate(currentDay) || command.date > currentDay) throw new GatewayRejection(422, 'DAILY_DATE_INVALID')
  const markers = await journal.removalMarkers?.()
  validate(() => assertHouseholdRemovalWrite(command, markers ?? [], householdAssignment))
  const original = command.kind === 'reversal' ? (await journal.find(command.originalId))?.entry : undefined
  const needsHistory = needsHouseholdHistory(command) || Boolean(original && needsHouseholdHistory(original.command))
  const history = needsHistory || isBusinessCommand(command) ? await journal.history() : []
  validate(() => assertBusinessReferences(command, history, atomicCorrection))
  const entry = validate(() => needsHistory
    ? postHousehold(command, history, currentDay, original)
    : post(command, original))
  return journal.append(entry, digest)
}

async function validateAsyncCorrection<T>(result: Promise<T>): Promise<T> {
  try { return await result }
  catch (error) { return validate(() => { throw error }) }
}

async function save(db: DailyLedgerDatabase, owner: string, input: unknown, currentDay: string) {
  const command = commandFromJson(input)
  if (command.kind === 'householdRemoval') throw new GatewayRejection(422, 'DAILY_CATEGORY_REMOVAL_INVALID')
  return db.write(owner, journal => appendCommand(journal, command, currentDay))
}

async function savePersonOpening(db: DailyLedgerDatabase, owner: string, input: PersonOpening, currentDay: string) {
  const [person, due] = validate(() => personOpeningCommands(input))
  return db.write(owner, async journal => {
    const existingPerson = await journal.find(person.id)
    const existingDue = await journal.find(due.id)
    if (Boolean(existingPerson) !== Boolean(existingDue)) throw new GatewayRejection(409, 'DAILY_OPERATION_CONFLICT')
    const receipt = await appendCommand(journal, person, currentDay)
    await appendCommand(journal, due, currentDay)
    return receipt
  })
}

/** This is a separate minimal metadata projection, not the ordinary immutable accounting ledger.
 * Page cursors always count original revisions, even when a page contains no audit events. */
function protectedAuditProjection(page: Page): AuditPage {
  return {
    through: page.through, nextCursor: page.nextCursor,
    records: page.records.flatMap(({ revision, entry: { command } }): AuditEvent[] => {
      if (command.kind === 'householdRemoval') return [{ revision, operationId: command.id,
        date:command.date,kind:'householdRemoval' as const,references:command.operationIds }]
      if (command.kind === 'reversal') return [{ revision, operationId: command.id,
        date: command.date, kind: 'reversal' as const, references: [command.originalId] }]
      if ('correctionOf' in command && command.correctionOf) return [{ revision,
        operationId: command.id, date: command.date, kind: 'correction' as const,
        references: [command.correctionOf] }]
      return []
    }),
  }
}

async function saveCategoryChange(db: DailyLedgerDatabase, owner: string, input: Record<string, unknown>) {
  if (!db.categorySave) throw new GatewayRejection(503, 'DAILY_WEB_UPGRADE_REQUIRED')
  // Reject forged owner, prototype extras and noncanonical payloads before DB access.
  const change = input.change as Record<string, unknown>
  if (!change || Object.keys(change).sort((left, right) => left.localeCompare(right)).join(',') !== 'expectedRevision,id,name,parentId,retire' ||
      typeof change.id !== 'string' || typeof change.name !== 'string' ||
      (change.parentId !== null && typeof change.parentId !== 'string') ||
      typeof change.expectedRevision !== 'number' || typeof change.retire !== 'boolean') {
    throw new GatewayRejection(400, 'DAILY_CATEGORY_INVALID')
  }
  try { return await db.categorySave(owner, change as CategoryChange) }
  catch (error) {
    if (error instanceof GatewayRejection) throw error
    if (error instanceof Error && /^DAILY_CATEGORY_[A-Z_]+$/u.test(error.message)) {
      throw new GatewayRejection(error.message === 'DAILY_CATEGORY_CONFLICT' ? 409 : 422, error.message)
    }
    throw error
  }
}

async function appendCategorized(journal: LockedJournal, command: Command, categoryId: string, day: string) {
  if ((command.kind !== 'income' && command.kind !== 'expense') || !validId(categoryId)) {
    throw new GatewayRejection(400, 'DAILY_CATEGORY_REFERENCE_INVALID')
  }
  if (!journal.category || !journal.tagCategory || !journal.findCategoryAssignment) {
    throw new GatewayRejection(503, 'DAILY_WEB_UPGRADE_REQUIRED')
  }
  const prior = await journal.find(command.id)
  if (prior) {
    const existingTag = await journal.findCategoryAssignment(command.id)
    if (existingTag !== categoryId) throw new GatewayRejection(409, 'DAILY_CATEGORY_REFERENCE_CONFLICT')
    return { ...await appendCommand(journal, command, day), categoryId }
  }
  const category = await journal.category(categoryId)
  const preservedRetired = category?.retired && command.correctionOf &&
    await journal.findCategoryAssignment(command.correctionOf) === categoryId
  if (!category || (category.retired && !preservedRetired) || command.categoryLabel !== category.name) {
    throw new GatewayRejection(422, 'DAILY_CATEGORY_REFERENCE_INVALID')
  }
  const receipt = await appendCommand(journal, command, day, false, category.parentId===householdCategoryRoot ? categoryId : undefined)
  await journal.tagCategory(command.id, categoryId)
  return { ...receipt, categoryId }
}

async function readProtectedAudit(db: DailyLedgerDatabase, principal: DailyLedgerPrincipal,
  owner: string, input: Record<string, unknown>) {
  const scope = { orbisIdentityId: owner, scopeKind: 'personal_ledger' as const, scopeId: owner }
  if (!matchesRemoteLedgerGrant(principal.dailyLedgerAudit, scope, 'auditLedger')) {
    throw new GatewayRejection(403, 'DAILY_AUDIT_FORBIDDEN')
  }
  if (!dailyWebInput(input)) throw new GatewayRejection(400, 'DAILY_WEB_INPUT_INVALID')
  return protectedAuditProjection(await db.page(owner, input.after as string, input.through as string | undefined))
}

async function readLedgerPage(db: DailyLedgerDatabase, owner: string, input: Record<string, unknown>) {
  const page = await db.page(owner, input.after as string, input.through as string | undefined)
  if (input.openingBalances !== true && page.records.some(({ entry: { command } }) =>
    isOpeningDue(command.kind) || command.kind === 'bankSavings')) {
    throw new GatewayRejection(409, 'DAILY_WEB_UPGRADE_REQUIRED')
  }
  if (input.businessAccounts !== true && page.records.some(({ entry }) => isBusinessCommand(entry.command))) {
    throw new GatewayRejection(409, 'DAILY_WEB_UPGRADE_REQUIRED')
  }
  if (input.businessMasterLifecycle !== true && page.records.some(({ entry }) => entry.command.kind === 'businessMasterChange')) {
    throw new GatewayRejection(409, 'DAILY_WEB_UPGRADE_REQUIRED')
  }
  if (input.householdRemoval !== true && page.records.some(({entry})=>entry.command.kind==='householdRemoval'))
    throw new GatewayRejection(409,'DAILY_WEB_UPGRADE_REQUIRED')
  const { categorySchemaAvailable, ...snapshot } = page
  return { ...snapshot, businessAccounts: true as const,
    ...(input.businessMasterLifecycle === true && { businessMasterLifecycle: true as const }), linkedCashCorrections: true as const, atomicPersonOpening: true as const, atomicPartyCorrection: true as const, atomicTransactionCorrection: true as const, atomicBillCorrection: true as const,
    ...(db.atomicHouseholdRemoval && input.householdRemoval === true && {atomicHouseholdRemoval:true as const}),
    ...(categorySchemaAvailable !== false && db.categoryList && db.categorySave ? { categoryMaster: true as const } : {}) }
}

function saveCorrection(db: DailyLedgerDatabase, owner: string, input: Record<string, unknown>, businessDay: () => string) {
  const categoryId = input.categoryId as string | undefined
  const pair = validate(() => partyCorrectionCommands({
    reversal: commandFromJson(input.reversal), replacement: commandFromJson(input.replacement), categoryId,
  }))
  const day = businessDay()
  return validateAsyncCorrection(db.write(owner, journal => applyPartyCorrection(pair,
    async id => (await journal.find(id))?.entry, command => categoryId && command.kind !== 'reversal'
      ? appendCategorized(journal, command, categoryId, day) : appendCommand(journal, command, day, true))))
}

function removeHouseholdCategory(db:DailyLedgerDatabase, owner:string, request:HouseholdRemovalRequest, day:string) {
  if (!db.atomicHouseholdRemoval) throw new GatewayRejection(409,'DAILY_WEB_UPGRADE_REQUIRED')
  return validateAsyncCorrection(db.write(owner, async journal=>{
    const prior=await journal.find(request.id)
    if (prior) {
      if(prior.entry.command.kind!=='householdRemoval') throw new GatewayRejection(409,'DAILY_OPERATION_CONFLICT')
      await replayHouseholdRemoval(prior.entry.command,request)
      return prior
    }
    const custom=householdRemovalCategoryId(request.key)
    if (custom && (await journal.category?.(custom))?.parentId!==householdCategoryRoot)
      throw new GatewayRejection(422,'DAILY_CATEGORY_REMOVAL_INVALID')
    if (!journal.householdAssignments) throw new GatewayRejection(409,'DAILY_WEB_UPGRADE_REQUIRED')
    const command=await prepareHouseholdRemoval(await journal.history(),await journal.householdAssignments(),request,day)
    return appendCommand(journal,command,day)
  }))
}

export async function executeDailyLedgerWeb(db: DailyLedgerDatabase | undefined, principal: DailyLedgerPrincipal,
  input: Record<string, unknown>, businessDay: () => string) {
  if (!db) throw new GatewayRejection(503, 'DAILY_WEB_UNAVAILABLE')
  const owner = principal.orbisIdentityId
  const scope = { orbisIdentityId: owner, scopeKind: 'personal_ledger' as const, scopeId: owner }
  if (!validId(owner)) throw new GatewayRejection(403, 'DAILY_WEB_FORBIDDEN')
  if (input.action === 'audit') return readProtectedAudit(db, principal, owner, input)
  if (!principal.dailyLedgerTestSession &&
      !matchesRemoteLedgerGrant(principal.dailyLedger, scope, 'webLedger')) {
    throw new GatewayRejection(403, 'DAILY_WEB_FORBIDDEN')
  }
  if (!dailyWebInput(input)) throw new GatewayRejection(400, 'DAILY_WEB_INPUT_INVALID')
  switch (input.action) {
    case 'removeHouseholdCategory':
      return removeHouseholdCategory(db,owner,input.request as HouseholdRemovalRequest,businessDay())
    case 'categoryList':
      if (!db.categoryList) throw new GatewayRejection(503, 'DAILY_WEB_UPGRADE_REQUIRED')
      return { version: 1 as const, records: await db.categoryList(owner) }
    case 'categorySave':
      return saveCategoryChange(db, owner, input)
    case 'savePartyCorrection':
      return saveCorrection(db, owner, input, businessDay)
    case 'saveCategorized': {
      const command = commandFromJson(input.command)
      const day = businessDay()
      return db.write(owner, journal => appendCategorized(journal, command, input.categoryId as string, day))
    }
    case 'savePersonOpening': {
      const person = commandFromJson(input.person)
      if (person.kind !== 'person') throw new GatewayRejection(400, 'DAILY_COMMAND_INVALID')
      return savePersonOpening(db, owner, { person, due: input.due as PersonOpening['due'] }, businessDay())
    }
    case 'save':
      return save(db, owner, input.command, businessDay())
    default:
      return readLedgerPage(db, owner, input)
  }
}
