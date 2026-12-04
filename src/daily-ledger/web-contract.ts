import type { Entry } from './journal.ts'
import type { CategoryRecord } from './category-master.ts'

export const dailyWebMaxEntries = 5000
export const dailyWebPageSize = 100

export type AuditEvent = Readonly<{ revision: string; operationId: string; date: string;
  kind: 'reversal' | 'correction'; references: readonly string[] }>
export type AuditPage = Readonly<{ records: readonly AuditEvent[]; nextCursor: string | null; through: string }>

export type CategoryPage = Readonly<{ version: 1; records: readonly CategoryRecord[] }>

export type Receipt = Readonly<{ revision: string; digest: string; entry: Entry; categoryId?: string }>
export type Page = Readonly<{ records: readonly Receipt[]; nextCursor: string | null; through: string; linkedCashCorrections?: true; atomicPersonOpening?: true; atomicPartyCorrection?: true; atomicTransactionCorrection?: true; categoryMaster?: true; categorySchemaAvailable?: boolean }>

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

export function dailyWebInput(input: Record<string, unknown>) {
  switch (input.action) {
    case 'savePartyCorrection':
      return Object.keys(input).every(key => ['action', 'reversal', 'replacement', 'categoryId'].includes(key)) &&
        (input.categoryId === undefined || typeof input.categoryId === 'string') && [input.reversal, input.replacement].every(command =>
        !!command && typeof command === 'object' && !Array.isArray(command))
    case 'saveCategorized':
      return Object.keys(input).length === 3 && typeof input.categoryId === 'string' &&
        !!input.command && typeof input.command === 'object' && !Array.isArray(input.command)
    case 'categoryList':
      return Object.keys(input).length === 1
    case 'categorySave':
      return Object.keys(input).length === 2 && Boolean(input.change) &&
        typeof input.change === 'object' && !Array.isArray(input.change)
    case 'save':
      return Object.keys(input).length === 2 && !!input.command &&
        typeof input.command === 'object' && !Array.isArray(input.command)
    case 'savePersonOpening':
      return Object.keys(input).length === 3 && openingDueInput(input.due) &&
        !!input.person && typeof input.person === 'object' && !Array.isArray(input.person)
    case 'audit':
      return Object.keys(input).every(key => ['action', 'after', 'through'].includes(key)) &&
        validRevision(input.after) && (input.through === undefined ? input.after === '0' :
          validRevision(input.through) && BigInt(input.after) <= BigInt(input.through))
    case 'list':
      return Object.keys(input).every(key => ['action', 'after', 'through', 'openingBalances'].includes(key)) &&
        (input.openingBalances === undefined || input.openingBalances === true) && validRevision(input.after) &&
        (input.through === undefined ? input.after === '0' :
          validRevision(input.through) && BigInt(input.after) <= BigInt(input.through))
    default:
      return false
  }
}
