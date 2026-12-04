// @vitest-environment node
import { expect, it, vi } from 'vitest'
import { applyCategoryChange, type CategoryRecord, type CategoryChange } from './category-master'
import { executeDailyLedgerWeb, type DailyLedgerDatabase, type DailyLedgerPrincipal } from './server-service'

const owner = '018d0000-0000-7000-8000-000000000101'
const other = '018d0000-0000-7000-8000-000000000102'
const premium = { scope: { scopeKind: 'personal_ledger' as const, orbisIdentityId: owner, scopeId: owner },
  tier: 'Premium' as const, active: true, certified: true, grants: ['webLedger' as const] }
const principal: DailyLedgerPrincipal = { orbisIdentityId: owner, dailyLedger: premium }
function database() {
  const records = new Map<string, CategoryRecord[]>()
  const categoryList = vi.fn(async (actor: string) => records.get(actor) ?? [])
  const categorySave = vi.fn(async (actor: string, change: CategoryChange) => {
    const previous = records.get(actor) ?? []
    const row = applyCategoryChange(previous, change)
    records.set(actor, [...previous.filter(item => item.id !== row.id), row])
    return row
  })
  return { db: { categoryList, categorySave } as unknown as DailyLedgerDatabase,
    categoryList, categorySave, records }
}
const day = () => '2026-11-28'
const draft = { id: '018d0000-0000-7000-8000-000000000010', parentId: null,
  name: 'Food', retire: false, expectedRevision: 0 }

it('only a verified scoped web grant may read or mutate a category master', async () => {
  const { db, categoryList, categorySave } = database()
  for (const actor of [{ orbisIdentityId: owner },
    { ...principal, dailyLedger: { ...premium, active: false } },
    { orbisIdentityId: other, dailyLedger: premium }]) {
    await expect(executeDailyLedgerWeb(db, actor, { action: 'categoryList' }, day))
      .rejects.toMatchObject({ status: 403 })
    await expect(executeDailyLedgerWeb(db, actor, { action: 'categorySave', change: draft }, day))
      .rejects.toMatchObject({ status: 403 })
  }
  expect(categoryList).not.toHaveBeenCalled()
  expect(categorySave).not.toHaveBeenCalled()
})

it('creates and renames immutable IDs, denies stale revisions and forged owner fields', async () => {
  const { db, categoryList, categorySave } = database()
  expect(await executeDailyLedgerWeb(db, principal, { action: 'categoryList' }, day))
    .toEqual({ version: 1, records: [] })
  expect(await executeDailyLedgerWeb(db, principal, { action: 'categorySave', change: draft }, day))
    .toMatchObject({ id: draft.id, revision: 1, name: 'Food' })
  const renamed = { ...draft, expectedRevision: 1, name: 'Groceries' }
  await expect(executeDailyLedgerWeb(db, principal, { action: 'categorySave', change: renamed }, day))
    .resolves.toMatchObject({ id: draft.id, revision: 2, name: 'Groceries' })
  await expect(executeDailyLedgerWeb(db, principal, { action: 'categorySave', change: renamed }, day))
    .rejects.toMatchObject({ status: 409, code: 'DAILY_CATEGORY_CONFLICT' })
  for (const rejected of [{ ...draft, owner: other }, { ...draft, parentId: 123 },
    { ...draft, expectedRevision: '0' }, { ...draft, unexpected: true }]) {
    await expect(executeDailyLedgerWeb(db, principal, { action: 'categorySave', change: rejected }, day))
      .rejects.toMatchObject({ status: 400 })
  }
  expect(categorySave).toHaveBeenCalledTimes(3)
  expect(categoryList).toHaveBeenCalledWith(owner)
})

it('fails closed for missing database, invalid owner and malformed mutation', async () => {
  const { db, categoryList, categorySave } = database()
  await expect(executeDailyLedgerWeb(undefined, principal, { action: 'categoryList' }, day))
    .rejects.toMatchObject({ status: 503, code: 'DAILY_WEB_UNAVAILABLE' })
  await expect(executeDailyLedgerWeb(db, { ...principal, orbisIdentityId: 'wrong-owner' }, { action: 'categoryList' }, day))
    .rejects.toMatchObject({ status: 403, code: 'DAILY_WEB_FORBIDDEN' })
  await expect(executeDailyLedgerWeb(db, principal, { action: 'save', command: { id: 1 } }, day))
    .rejects.toMatchObject({ status: 400, code: 'DAILY_COMMAND_INVALID' })
  await expect(executeDailyLedgerWeb(db, principal, { action: 'savePartyCorrection', reversal: [], replacement: {} }, day))
    .rejects.toMatchObject({ status: 400, code: 'DAILY_WEB_INPUT_INVALID' })
  await expect(executeDailyLedgerWeb({ ...db, categoryList: undefined }, principal, { action: 'categoryList' }, day))
    .rejects.toMatchObject({ status: 503, code: 'DAILY_WEB_UPGRADE_REQUIRED' })
  await expect(executeDailyLedgerWeb({ ...db, categorySave: undefined }, principal, { action: 'categorySave', change: draft }, day))
    .rejects.toMatchObject({ status: 503, code: 'DAILY_WEB_UPGRADE_REQUIRED' })
  expect(categoryList).not.toHaveBeenCalled()
  expect(categorySave).not.toHaveBeenCalled()
})
