import { expect, it, vi } from 'vitest'
import { emptyProfiles, profileBalance, profileCommand, runProfiles, type ExpenseProfile } from './model'

const company = '11111111-1111-4111-8111-111111111111'
const operationId = '22222222-2222-4222-8222-222222222222'
const categoryId = '33333333-3333-4333-8333-333333333333'
const unusedCategoryId = '44444444-4444-4444-8444-444444444444'
const profileId = '55555555-5555-4555-8555-555555555555'
const billId = '66666666-6666-4666-8666-666666666666'
const fakePost = async () => null
const profile: ExpenseProfile = { id: profileId, categoryId, name: 'Rent', opening: '0',
  openingDate: '2026-11-01', schedule: { kind: 'BILL', mode: 'VARIABLE',
    start: '2026-11-01', amount: '0', changes: [] } }

it('renames an existing category without altering its ID and deletes only an unused category', async () => {
  const state = { ...emptyProfiles(), categories: [
    { id: categoryId, name: 'Housing' }, { id: unusedCategoryId, name: 'Other' },
  ] }
  const renamed = await runProfiles(state, { company, operationId, action: 'category', id: categoryId,
    name: '  Home bills  ' }, fakePost)
  expect(renamed.categories).toEqual([{ id: categoryId, name: 'Home bills' }, { id: unusedCategoryId, name: 'Other' }])
  expect(state.categories[0].name).toBe('Housing')
  const withoutUnused = await runProfiles(renamed, { company, operationId, action: 'category-delete',
    id: unusedCategoryId }, fakePost)
  expect(withoutUnused.categories).toEqual([{ id: categoryId, name: 'Home bills' }])
})

it('refuses to rewrite an already recorded work-stop date', async () => {
  const recorded: ExpenseProfile = { ...profile, schedule: { kind: 'SALARY', mode: 'CALENDAR',
    amount: '300000', start: '2026-11-01', changes: [{ date: '2026-11-11', active: false }] } }
  const state = { ...emptyProfiles(), categories: [{ id: categoryId, name: 'Salary' }], profiles: [recorded] }
  await expect(runProfiles(state, { company, operationId, action: 'save', id: profileId,
    profile: { ...recorded, schedule: { ...recorded.schedule,
      changes: [{ date: '2026-11-12', active: false }] } } }, fakePost))
    .rejects.toThrow('WORK_HISTORY_IMMUTABLE')
  expect(state.profiles[0].schedule.changes[0].date).toBe('2026-11-11')
})

it('prevents deleting a profile with a recorded bill, even without payments', async () => {
  const state = { ...emptyProfiles(), categories: [{ id: categoryId, name: 'Housing' }], profiles: [profile],
    bills: [{ id: billId, profileId, date: '2026-11-10', amount: '10000' }] }
  await expect(runProfiles(state, { company, operationId, action: 'delete', id: profileId }, fakePost))
    .rejects.toThrow('PROFILE_HISTORY_RETAINED')
  expect(state.profiles).toHaveLength(1)
})

it('does not create a variable bill after the work schedule is stopped', async () => {
  const paused = { ...profile, schedule: { ...profile.schedule,
    changes: [{ date: '2026-11-16', active: false }] } }
  const state = { ...emptyProfiles(), categories: [{ id: categoryId, name: 'Housing' }], profiles: [paused] }
  await expect(runProfiles(state, { company, operationId, action: 'bill', bill: {
    id: billId, profileId, date: '2026-11-20', amount: '10000',
  } }, fakePost)).rejects.toThrow('SCHEDULE_STOPPED')
  expect(state.bills).toBeUndefined()
})

it.each([
  {label:'not an expense profile',action:'save', field:'profile',value:null},
  {label:'malformed category reference',action:'save',field:'profile',value:{...profile,categoryId:'missing'}},
  {label:'invalid subcategory',action:'save',field:'profile',value:{...profile,subcategory:1}},
  {label:'no actual bill',action:'bill', field:'bill',value:null},
  {label:'no payment',action:'pay', field:'payment',value:null},
  {label:'unsupported command',action:'rewrite', field:'id',value:profileId},
])('rejects $label against the public expense profile contract',({action,field,value})=>{
  const id=action==='save'?{id:profileId}:{}
  expect(profileCommand({company,operationId,action,...id,[field]:value})).toBe(false)
})

it('preserves as-of balance after dated voids of a bill and a scheduled payment, including separately paid profiles',async ()=>{
  const start={...profile,opening:'400',openingDate:'2026-11-07'}
  const otherProfileId=unusedCategoryId
  const paymentId='77777777-7777-4777-8777-777777777777'
  const state={...emptyProfiles(),profiles:[start],categories:[{id:categoryId,name:'Housing'}],
    bills:[{id:billId,profileId,date:'2026-11-08',amount:'1300'},{id:unusedCategoryId,profileId:otherProfileId,date:'2026-11-08',amount:'99999'}],
    payments:[{id:paymentId,profileId,date:'2026-11-09',amount:'450',method:'bank' as const},
      {id:unusedCategoryId,profileId:otherProfileId,date:'2026-11-09',amount:'300',method:'cash' as const}]}
  const post=vi.fn().mockResolvedValue(null)
  expect(profileBalance(state,start,'2026-11-06')).toBe(0n)
  expect(profileBalance(state,start,'2026-11-08')).toBe(1700n)
  expect(profileBalance(state,start,'2026-11-09')).toBe(1250n)
  await expect(runProfiles(state,{company,operationId,action:'void',id:paymentId,date:'2026-11-08'},post)).rejects.toThrow('PROFILE_PAYMENT_NOT_FOUND')
  await expect(runProfiles(state,{company,operationId,action:'bill-void',id:billId,date:'2026-11-07'},post)).rejects.toThrow('PROFILE_BILL_NOT_FOUND')
  expect(post).not.toHaveBeenCalled()
  const afterVoid=await runProfiles(state,{company,operationId,action:'void',id:paymentId,date:'2026-11-12'},post)
  const afterCancel=await runProfiles(afterVoid,{company,operationId,action:'bill-void',id:billId,date:'2026-11-13'},post)
  expect(profileBalance(afterCancel,start,'2026-11-11')).toBe(1250n)
  expect(profileBalance(afterCancel,start,'2026-11-12')).toBe(1700n)
  expect(profileBalance(afterCancel,start,'2026-11-13')).toBe(400n)
  expect(post).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({kind:'reversal',parent:paymentId,amount:'450'}))
})
it('cannot pay an unknown profile or delete an unrecognized ID and never posts a journal entry',async ()=>{
  const state=emptyProfiles(), post=vi.fn()
  await expect(runProfiles(state,{company,operationId,action:'delete',id:profileId},post)).rejects.toThrow('PROFILE_NOT_FOUND')
  await expect(runProfiles(state,{company,operationId,action:'pay',payment:{
    id:billId,profileId,date:'2026-11-11',amount:'4200',method:'bank',
  }},post)).rejects.toThrow('INVALID_PROFILE_PAYMENT')
  expect(state).toEqual(emptyProfiles())
  expect(post).not.toHaveBeenCalled()
})
