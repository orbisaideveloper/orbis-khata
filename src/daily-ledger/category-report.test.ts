import { expect, it } from 'vitest'
import { categoryTotals } from './category-report'
import { post, type Command } from './journal'
const id = () => crypto.randomUUID()
const nameId = id()
const base = { version: 1, date: '2026-12-01', note: '' } as const
it('groups historical and new expenses under the same immutable ID after a rename', () => {
  const first: Command = { ...base, id: id(), kind: 'expense', wallet: 'cash', amountMinor: '1000', category: 'other', categoryLabel: 'Food' }
  const second: Command = { ...base, id: id(), kind: 'expense', wallet: 'cash', amountMinor: '250', category: 'other', categoryLabel: 'Groceries' }
  expect(categoryTotals([post(first), post(second)], '2026-12',
    [{ id: nameId, name: 'Groceries', parentId: null, revision: 2, retired: false }],
    [{ operationId: first.id, categoryId: nameId }, { operationId: second.id, categoryId: nameId }]))
    .toEqual([{ id: nameId, name: 'Groceries', amount: 1250n, parent: undefined }])
})

it('projects the selected historical month by stable child ID and nets signed reversals only in their own month', () => {
  const parent = {id:id(),name:'Home',parentId:null,revision:1,retired:false}
  const child = {...parent,id:id(),name:'Food',parentId:parent.id}
  const expense: Command = {...base,id:id(),kind:'expense',wallet:'cash',amountMinor:'725',category:'food'}
  const income: Command = {...base,id:id(),kind:'income',wallet:'bank',amountMinor:'301'}
  const uncatalogued: Command = {...expense,id:id(),amountMinor:'999'}
  const cancel = post({...base,id:id(),date:'2027-01-01',kind:'reversal',originalId:expense.id},post(expense))
  const entries = [cancel,post(expense),post(income),post(uncatalogued)]
  const assignments = [{operationId:expense.id,categoryId:child.id},{operationId:income.id,categoryId:child.id},
    {operationId:uncatalogued.id,categoryId:id()}]
  const catalog = [parent,child]
  expect(categoryTotals(entries,'2026-12',catalog,assignments)).toEqual([{id:child.id,amount:725n,name:'Food',parent:'Home'}])
  expect(categoryTotals(entries,'2027-01',catalog,assignments)).toEqual([{id:child.id,amount:-725n,name:'Food',parent:'Home'}])
  const sameMonth=post({...cancel.command,date:expense.date},post(expense))
  expect(categoryTotals([sameMonth,post(expense)],'2026-12',catalog,assignments)).toEqual([])
  expect(categoryTotals([cancel],'2027-01',catalog,assignments)).toEqual([])
})
