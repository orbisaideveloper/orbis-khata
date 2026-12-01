// @vitest-environment node
import { expect, it } from 'vitest'
import { applyCategoryChange } from './category-master'

function newCategory(name: string, parentId: string | null = null) {
  return { id: crypto.randomUUID(), name, parentId, expectedRevision: 0, retire: false }
}

it('keeps the ID through renames and rejects stale revisions and sibling duplicates', () => {
  const draft = newCategory('Food')
  const category = applyCategoryChange([], draft)
  const rename = { ...draft, name: 'Groceries', expectedRevision: 1 }
  const next = applyCategoryChange([category], rename)
  expect(next).toMatchObject({ id: category.id, name: 'Groceries', revision: 2 })
  expect(category.name).toBe('Food')
  expect(() => applyCategoryChange([next], rename)).toThrow('DAILY_CATEGORY_CONFLICT')
  expect(() => applyCategoryChange([next], newCategory('  groceries '))).toThrow('DAILY_CATEGORY_NAME_EXISTS')
})

it('preserves parent links and requires retiring children before their parent', () => {
  const root = newCategory('Transport')
  const parent = applyCategoryChange([], root)
  const childDraft = newCategory('Bus', parent.id)
  const child = applyCategoryChange([parent], childDraft)
  const retire = { ...root, expectedRevision: 1, retire: true }
  expect(() => applyCategoryChange([parent, child], retire)).toThrow('DAILY_CATEGORY_RETIRE_INVALID')
  expect(() => applyCategoryChange([parent, child], newCategory('Express', child.id))).toThrow('DAILY_CATEGORY_PARENT_INVALID')
  const retiredChild = applyCategoryChange([parent, child], { ...childDraft, expectedRevision: 1, retire: true })
  const retiredParent = applyCategoryChange([parent, retiredChild], retire)
  expect(retiredParent).toMatchObject({ id: parent.id, retired: true, revision: 2 })
  expect(retiredChild.parentId).toBe(retiredParent.id)
})
