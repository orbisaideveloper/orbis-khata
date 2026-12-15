export const householdCategoryRoot = '6ec5e858-88cb-4779-8c4f-01183314b3f3'
import { validId } from './journal.ts'

export type CategoryAssignment = Readonly<{ operationId: string; categoryId: string }>

export type CategoryRecord = Readonly<{
  id: string
  parentId: string | null
  name: string
  revision: number
  retired: boolean
}>

export type CategoryChange = Readonly<{
  id: string
  parentId: string | null
  name: string
  expectedRevision: number
  retire: boolean
}>

const normalizedName = (name: string) => name.trim().normalize('NFC')
const nameKey = (name: string) => normalizedName(name).toLowerCase()

function requireParent(records: readonly CategoryRecord[], parentId: string | null) {
  if (parentId === null) return
  const parent = records.find(record => record.id === parentId)
  if (!parent || parent.retired || parent.parentId !== null) throw new Error('DAILY_CATEGORY_PARENT_INVALID')
}

export function applyCategoryChange(records: readonly CategoryRecord[], change: CategoryChange): CategoryRecord {
  const name = normalizedName(change.name)
  if (!validId(change.id) || !name || name.length > 80 || /\p{Cc}/u.test(name) ||
      !Number.isSafeInteger(change.expectedRevision) || change.expectedRevision < 0) {
    throw new Error('DAILY_CATEGORY_INVALID')
  }
  const existing = records.find(record => record.id === change.id)
  if (change.expectedRevision !== (existing?.revision ?? 0) || existing?.retired ||
      (existing && existing.parentId !== change.parentId)) {
    throw new Error('DAILY_CATEGORY_CONFLICT')
  }
  requireParent(records, change.parentId)
  if (change.retire) {
    if (!existing || records.some(record => record.parentId === change.id && !record.retired)) {
      throw new Error('DAILY_CATEGORY_RETIRE_INVALID')
    }
    return { ...existing, retired: true, revision: existing.revision + 1 }
  }
  const duplicate = records.some(record => record.id !== change.id && !record.retired &&
    record.parentId === change.parentId && nameKey(record.name) === nameKey(name))
  if (duplicate) throw new Error('DAILY_CATEGORY_NAME_EXISTS')
  return { id: change.id, parentId: change.parentId, name, revision: change.expectedRevision + 1, retired: false }
}
