import type { HouseholdRemovalRequest } from './household-removal'
import type { BusinessIntentRecovery } from './business-intent'
import type { PartyCorrection } from './party-correction'
import type { PersonOpening } from './person-opening'
import type { CategoryAssignment, CategoryChange, CategoryRecord } from './category-master'
import type { Command, Entry } from './journal'

export interface CategoryStore {
  list(): Promise<readonly CategoryRecord[]>
  save(change: CategoryChange): Promise<CategoryRecord>
}

export interface LedgerStore {
  readonly businessAccounts?: boolean
  readonly businessMasterLifecycle?: boolean
  readonly businessIntents?: BusinessIntentRecovery
  readonly openingBalances?: boolean
  readonly atomicTransactionCorrection?: boolean
  readonly atomicBillCorrection?: boolean
  readonly linkedCashCorrections?: boolean
  list(): Promise<readonly Entry[]>
  readonly atomicPersonOpening?: boolean
  readonly categoryMaster?: CategoryStore
  readonly categoryAssignments?: () => Promise<readonly CategoryAssignment[]>
  removeHouseholdCategory?(request: HouseholdRemovalRequest): Promise<Entry>
  saveCategorized?(command: Command, categoryId: string): Promise<Entry>
  savePartyCorrection?(input: PartyCorrection): Promise<Entry>
  savePersonOpening?(input: PersonOpening): Promise<Entry>
  save(command: Command): Promise<Entry>
}
