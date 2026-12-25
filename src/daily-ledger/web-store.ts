import type { HouseholdRemovalRequest } from './household-removal'
import type { PartyCorrection } from './party-correction'
import type { PersonOpening } from './person-opening'
import type { CategoryAssignment, CategoryChange, CategoryRecord } from './category-master'
import { isBusinessCommand, type Command, type Entry } from './journal'
import type { LedgerStore } from './ledger-store'
import { dailyWebMaxEntries, dailyWebPageSize, validRevision, type Page, type Receipt, type CategoryPage } from './web-contract'

function checkPage(page: Page, cursor: string, prior: string | undefined) {
  if (!page || !Array.isArray(page.records) || page.records.length > dailyWebPageSize ||
      !validRevision(page.through) || (prior !== undefined && prior !== page.through)) {
    throw new Error('DAILY_WEB_RESPONSE_INVALID')
  }
  let expected = BigInt(cursor)
  for (const row of page.records) {
    expected += 1n
    if (row?.revision !== String(expected) || !row.entry?.command || !Array.isArray(row.entry.postings)) {
      throw new Error('DAILY_WEB_RESPONSE_INVALID')
    }
  }
  const next = expected === BigInt(page.through) ? null : String(expected)
  if (expected > BigInt(page.through) || (next !== null && next === cursor) || page.nextCursor !== next) {
    throw new Error('DAILY_WEB_RESPONSE_INVALID')
  }
}

type WebRequest = <T>(input: unknown) => Promise<T>

type Features = { atomic: boolean; correction: boolean; transactionCorrection: boolean; billCorrection: boolean; category: boolean; business: boolean; removal: boolean; lifecycle: boolean }
async function loadSnapshot(request: WebRequest, entries: Entry[], cursor: string, mode: 'lifecycle' | 'removal' | 'business' | 'opening' | 'old',
  features: Features, assignments: Map<string, string>, through?: string): Promise<boolean> {
  const page = await request<Page>({ action: 'list', after: cursor, through, ...(mode !== 'old' && { openingBalances: true }),
    ...((mode === 'business' || mode==='removal' || mode==='lifecycle') && { businessAccounts: true }),
    ...((mode === 'removal' || mode==='lifecycle') && {householdRemoval:true}),
    ...(mode === 'lifecycle' && {businessMasterLifecycle:true}) })
  checkPage(page, cursor, through)
  features.correction &&= page.atomicPartyCorrection === true
  features.transactionCorrection &&= page.atomicTransactionCorrection === true
  features.billCorrection &&= page.atomicBillCorrection === true
  features.atomic &&= page.atomicPersonOpening === true
  features.business &&= page.businessAccounts === true
  features.lifecycle &&= page.businessMasterLifecycle === true
  features.category &&= page.categoryMaster === true
  features.removal &&= page.atomicHouseholdRemoval === true
  for (const record of page.records) {
    entries.push(record.entry)
    if (record.categoryId) assignments.set(record.entry.command.id, record.categoryId)
  }
  if (entries.length > dailyWebMaxEntries) throw new Error('DAILY_WEB_HISTORY_LIMIT')
  // Pages depend on verified prior cursor and share one fixed snapshot.
  if (page.nextCursor === null) return page.linkedCashCorrections === true
  const nextSupportsCorrections = await loadSnapshot(request, entries, page.nextCursor, mode, features, assignments, page.through)
  return page.linkedCashCorrections === true && nextSupportsCorrections
}

function requestError(error: unknown, code: string, entries: readonly Entry[]) {
  return entries.length === 0 && error instanceof Error && error.message === code
}

type SnapshotLoader = (mode: 'lifecycle' | 'removal' | 'business' | 'opening' | 'old') => Promise<boolean>

async function loadLegacySnapshot(load: SnapshotLoader, entries: Entry[], features: Features, error: unknown) {
  features.business = false
  if (requestError(error, 'KHATA_INPUT_INVALID', entries)) {
    try { return { opening: true, linked: await load('opening') } }
    catch (error_) { if (!requestError(error_, 'DAILY_WEB_INPUT_INVALID', entries)) throw error_ }
  } else if (!requestError(error, 'DAILY_WEB_INPUT_INVALID', entries)) throw error
  await load('old')
  Object.assign(features, { transactionCorrection: false, billCorrection: false, correction: false, atomic: false, category: false })
  return { opening: false, linked: false }
}

async function loadCompatibleSnapshot(request: WebRequest, entries: Entry[], features: Features, assignments: Map<string, string>, supportRemoval: boolean) {
  const load: SnapshotLoader = mode => loadSnapshot(request, entries, '0', mode, features, assignments)
  if (features.lifecycle) {
    try { return { opening: true, linked: await load('lifecycle') } }
    catch (error) {
      if (!requestError(error, 'KHATA_INPUT_INVALID', entries) && !requestError(error, 'DAILY_WEB_INPUT_INVALID', entries)) throw error
    }
    features.lifecycle = false
  }
  if (supportRemoval) {
    try { return { opening: true, linked: await load('removal') } }
    catch (error) {
      if (!requestError(error, 'KHATA_INPUT_INVALID', entries) && !requestError(error, 'DAILY_WEB_INPUT_INVALID', entries)) throw error
    }
  }
  features.removal = false
  try { return { opening: true, linked: await load('business') } }
  catch (error) { return loadLegacySnapshot(load, entries, features, error) }
}

export function webLedgerStore(request: WebRequest, supportRemoval = false, supportLifecycle = false): LedgerStore {
  let openingBalances = false
  let linkedCashCorrections = false
  const features = { atomic: false, correction: false, transactionCorrection: false, billCorrection: false, category: false, business: false, removal:false, lifecycle:false }
  const assignments = new Map<string, string>()
  const categoryMaster = {
    async list(): Promise<readonly CategoryRecord[]> {
      if (!features.category) throw new Error('DAILY_WEB_UPGRADE_REQUIRED')
      const page = await request<CategoryPage>({ action: 'categoryList' })
      if (page?.version !== 1 || !Array.isArray(page.records) || page.records.length > 2000) {
        throw new Error('DAILY_WEB_RESPONSE_INVALID')
      }
      return page.records
    },
    async save(change: CategoryChange): Promise<CategoryRecord> {
      if (!features.category) throw new Error('DAILY_WEB_UPGRADE_REQUIRED')
      const result = await request<CategoryRecord>({ action: 'categorySave', change })
      if (result?.id !== change.id || result.revision !== change.expectedRevision + 1) {
        throw new Error('DAILY_WEB_RESPONSE_INVALID')
      }
      return result
    },
  }
  return {
    get businessAccounts() { return features.business && features.correction && features.transactionCorrection },
    get businessMasterLifecycle() { return features.lifecycle && features.business },
    get openingBalances() { return openingBalances },
    get atomicBillCorrection() { return features.correction && features.billCorrection },
    get atomicTransactionCorrection() { return features.correction && features.transactionCorrection },
    get linkedCashCorrections() { return linkedCashCorrections },
    get atomicPersonOpening() { return features.atomic },
    get categoryMaster() { return features.category ? categoryMaster : undefined },
    async categoryAssignments(): Promise<readonly CategoryAssignment[]> {
      return [...assignments].map(([operationId, categoryId]) => ({ operationId, categoryId }))
    },
    async saveCategorized(command: Command, categoryId: string) {
      if (!features.category) throw new Error('DAILY_WEB_UPGRADE_REQUIRED')
      const result = await request<Receipt>({ action: 'saveCategorized', command, categoryId })
      const entry = readReceipt(result, command.id)
      assignments.set(command.id, categoryId)
      return entry
    },
    async list() {
      openingBalances = false
      linkedCashCorrections = false
      features.transactionCorrection = true
      features.billCorrection = true
      features.correction = true
      features.atomic = true
      features.category = true
      features.business = true
      features.removal = supportRemoval
      features.lifecycle = supportLifecycle
      const entries: Entry[] = []
      assignments.clear()
      const snapshot = await loadCompatibleSnapshot(request, entries, features, assignments, supportRemoval)
      openingBalances = snapshot.opening
      linkedCashCorrections = snapshot.linked
      // Same-day records must be newest-first before the stable date sort.
      entries.reverse()
      entries.sort((a, b) => b.command.date.localeCompare(a.command.date))
      return entries
    },
    get removeHouseholdCategory() {
      if (!features.removal) return undefined
      return async (input:HouseholdRemovalRequest)=>{
        const result=readReceipt(await request<Receipt>({action:'removeHouseholdCategory',request:input}),input.id)
        if(result.command.kind!=='householdRemoval' || result.command.key!==input.key) throw new Error('DAILY_WEB_RESPONSE_INVALID')
        return result
      }
    },
    get savePartyCorrection() {
      if (!features.correction) return undefined
      return async (input: PartyCorrection) => {
        if (input.replacement.kind === 'bill' && !features.billCorrection) throw new Error('DAILY_WEB_UPGRADE_REQUIRED')
        const receipt = await request<Receipt>({ action: 'savePartyCorrection', ...input })
        const entry = readReceipt(receipt, input.replacement.id)
        if (input.categoryId) {
          if (receipt.categoryId !== input.categoryId) throw new Error('DAILY_WEB_RESPONSE_INVALID')
          assignments.set(entry.command.id, input.categoryId)
        }
        return entry
      }
    },
    async savePersonOpening(input: PersonOpening) {
      if (!features.atomic) throw new Error('DAILY_WEB_UPGRADE_REQUIRED')
      return readReceipt(await request<Receipt>({ action: 'savePersonOpening', ...input }), input.person.id)
    },
    async save(command: Command) {
      if (command.kind === 'businessMasterChange' && !features.lifecycle) throw new Error('DAILY_WEB_UPGRADE_REQUIRED')
      if (isBusinessCommand(command) && !features.business) throw new Error('DAILY_WEB_UPGRADE_REQUIRED')
      const receipt = await request<Receipt>({ action: 'save', command })
      return readReceipt(receipt, command.id)
    },
  }
}

function readReceipt(receipt: Receipt, id: string) {
  if (!receipt?.entry || receipt.entry.command?.id !== id || !validRevision(receipt.revision) ||
      receipt.revision === '0' || !Array.isArray(receipt.entry.postings)) {
    throw new Error('DAILY_WEB_RESPONSE_INVALID')
  }
  return receipt.entry
}
