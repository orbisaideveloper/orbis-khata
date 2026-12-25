import { validRemovalRequest } from './household-removal.ts'
import type { Entry } from './journal.ts'
import type { CategoryRecord } from './category-master.ts'

export const dailyWebMaxEntries = 5000
export const dailyWebPageSize = 100

export type AuditEvent = Readonly<{ revision: string; operationId: string; date: string;
  kind: 'reversal' | 'correction' | 'householdRemoval'; references: readonly string[] }>
export type AuditPage = Readonly<{ records: readonly AuditEvent[]; nextCursor: string | null; through: string }>

export type CategoryPage = Readonly<{ version: 1; records: readonly CategoryRecord[] }>

export type Receipt = Readonly<{ revision: string; digest: string; entry: Entry; categoryId?: string }>
export type Page = Readonly<{ records: readonly Receipt[]; nextCursor: string | null; through: string; linkedCashCorrections?: true; atomicPersonOpening?: true; atomicPartyCorrection?: true; atomicTransactionCorrection?: true; atomicBillCorrection?: true; atomicHouseholdRemoval?: true; categoryMaster?: true; categorySchemaAvailable?: boolean; businessAccounts?: true; businessMasterLifecycle?: true }>

export function validRevision(value: unknown): value is string {
  return typeof value === 'string' && /^(0|[1-9]\d{0,18})$/u.test(value) &&
    BigInt(value) <= 9223372036854775807n
}

function openingDueInput(value: unknown) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === 3 && 'id' in value && typeof value.id === 'string' &&
    'kind' in value && (value.kind === 'openingReceivable' || value.kind === 'openingPayable') &&
    'amountMinor' in value && typeof value.amountMinor === 'string'
}

function objectInput(value: unknown) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function pageInput(input: Record<string, unknown>, keys: readonly string[]) {
  if (!Object.keys(input).every(key => keys.includes(key)) || !validRevision(input.after)) return false
  if (input.through === undefined) return input.after === '0'
  return validRevision(input.through) && BigInt(input.after) <= BigInt(input.through)
}

export function dailyWebInput(input: Record<string, unknown>) {
  switch (input.action) {
    case 'removeHouseholdCategory':
      return Object.keys(input).length===2 && validRemovalRequest(input.request)
    case 'savePartyCorrection':
      return Object.keys(input).every(key => ['action', 'reversal', 'replacement', 'categoryId'].includes(key)) &&
        (input.categoryId === undefined || typeof input.categoryId === 'string') && objectInput(input.reversal) && objectInput(input.replacement)
    case 'saveCategorized':
      return Object.keys(input).length === 3 && typeof input.categoryId === 'string' &&
        objectInput(input.command)
    case 'categoryList':
      return Object.keys(input).length === 1
    case 'categorySave':
      return Object.keys(input).length === 2 && objectInput(input.change)
    case 'save':
      return Object.keys(input).length === 2 && objectInput(input.command)
    case 'savePersonOpening':
      return Object.keys(input).length === 3 && openingDueInput(input.due) &&
        objectInput(input.person)
    case 'audit':
      return pageInput(input, ['action', 'after', 'through'])
    case 'list':
      return (input.openingBalances === undefined || input.openingBalances === true) &&
        (input.businessAccounts === undefined || input.businessAccounts === true) &&
        (input.businessMasterLifecycle === undefined || (input.businessMasterLifecycle === true && input.businessAccounts === true)) &&
        (input.householdRemoval === undefined || input.householdRemoval === true) &&
        pageInput(input, ['action', 'after', 'through', 'openingBalances', 'businessAccounts', 'householdRemoval', 'businessMasterLifecycle'])
    default:
      return false
  }
}
