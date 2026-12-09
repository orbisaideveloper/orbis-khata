// @vitest-environment node
import { expect, it, vi } from 'vitest'
import { GatewayRejection } from '../accounting/gateway-admission'
import { normalize, post, type Entry } from './journal'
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

it.each([
  [new GatewayRejection(403,'DAILY_ACCESS_DENIED'),403,'DAILY_ACCESS_DENIED'],
  [new Error('DAILY_CATEGORY_REFERENCE_INVALID'),422,'DAILY_CATEGORY_REFERENCE_INVALID'],
  [new Error('unavailable database'),undefined,'unavailable database'],
] as const)('preserves genuine gateway and category rejections while not relabeling infrastructure errors %#',async (reason,status,code)=>{
  const categorySave=vi.fn().mockRejectedValue(reason)
  const {db}=database()
  const result=executeDailyLedgerWeb({...db,categorySave},principal,{action:'categorySave',change:draft},day)
  if (status===undefined) await expect(result).rejects.toBe(reason)
  else await expect(result).rejects.toMatchObject({status,code})
  expect(categorySave).toHaveBeenCalledWith(owner,draft)
})

it.each([{name:42},{retire:'false'},{id:123},null])('rejects malformed category data before a database mutation %#',async change=>{
  const {db,categorySave}=database()
  await expect(executeDailyLedgerWeb(db,principal,{action:'categorySave',change:change===null?null:{...draft,...change}},day))
    .rejects.toMatchObject({status:400})
  expect(categorySave).not.toHaveBeenCalled()
})

const command=normalize({version:1,id:'018d0000-0000-7000-8000-000000000019',date:'2026-11-28',kind:'expense',
  wallet:'bank',amountMinor:'750',categoryLabel:'Food',note:''})
const input={action:'saveCategorized',command,categoryId:draft.id}

function journalFixture(overrides:Partial<Parameters<Parameters<DailyLedgerDatabase['write']>[1]>[0]> = {}) {
  const receipt = {entry:post(command),revision:'1',digest:'fixture'}
  const journal={
    find:vi.fn(async ()=>undefined),
    history:async ():Promise<readonly Entry[]>=>[],
    append:vi.fn(async (entry:Entry,digest:string)=>({...receipt,entry,digest})),
    category:vi.fn(async ()=>({id:draft.id,name:'Food',retired:false,revision:1,parentId:null})),
    findCategoryAssignment:vi.fn(async ()=>undefined),
    tagCategory:vi.fn(async ()=>undefined),
    ...overrides,
  }
  const withOwner:DailyLedgerDatabase['write'] = async (actor,work)=>{
    expect(actor).toBe(owner)
    return work(journal)
  }
  return {journal,db:{write:withOwner,page:vi.fn()} satisfies DailyLedgerDatabase}
}

it('requires the new category sidecar contract; it never falls through to an uncategorized posting',async ()=>{
  const {journal,db}=journalFixture({tagCategory:undefined})
  await expect(executeDailyLedgerWeb(db,principal,input,day)).rejects.toMatchObject({status:503,code:'DAILY_WEB_UPGRADE_REQUIRED'})
  expect(journal.append).not.toHaveBeenCalled()
})

it.each([
  undefined,
  {id:draft.id,name:'Food',retired:true,revision:2,parentId:null},
  {id:draft.id,name:'Different category',retired:false,revision:3,parentId:null},
])('refuses a stale, retired or unrecognized category without a financial entry %#',async category=>{
  const {journal,db}=journalFixture({category:async ()=>category})
  await expect(executeDailyLedgerWeb(db,principal,input,day)).rejects.toMatchObject({status:422,code:'DAILY_CATEGORY_REFERENCE_INVALID'})
  expect(journal.append).not.toHaveBeenCalled()
  expect(journal.tagCategory).not.toHaveBeenCalled()
})

it('rejects a stale sidecar association when a financial operation already exists',async ()=>{
  const {journal,db}=journalFixture({find:async ()=>({entry:post(command),revision:'1',digest:'existing'}),
    findCategoryAssignment:async ()=>other})
  await expect(executeDailyLedgerWeb(db,principal,input,day)).rejects.toMatchObject({status:409,code:'DAILY_CATEGORY_REFERENCE_CONFLICT'})
  expect(journal.append).not.toHaveBeenCalled()
  expect(journal.tagCategory).not.toHaveBeenCalled()
})

it('binds the valid category tag to the same canonical financial operation and owner',async ()=>{
  const {journal,db}=journalFixture()
  await expect(executeDailyLedgerWeb(db,principal,input,day)).resolves.toMatchObject({
    entry:{command,postings:[{account:'expense',delta:'750'},{account:'bank',delta:'-750'}]},categoryId:draft.id,
  })
  expect(journal.append).toHaveBeenCalledOnce()
  expect(journal.tagCategory).toHaveBeenCalledExactlyOnceWith(command.id,draft.id)
  expect(vi.mocked(journal.append).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(journal.tagCategory!).mock.invocationCallOrder[0])
})
