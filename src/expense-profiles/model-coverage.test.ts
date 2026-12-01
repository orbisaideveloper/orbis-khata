import { expect, it } from 'vitest'
import { emptyProfiles, runProfiles, type ExpenseProfile } from './model'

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
