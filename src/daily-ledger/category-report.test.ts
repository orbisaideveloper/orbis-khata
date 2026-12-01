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
