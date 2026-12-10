import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { applyCategoryChange, type CategoryRecord, type CategoryChange } from './category-master'
import CategoryMasterPanel from './CategoryMasterPanel'

afterEach(cleanup)
function fixture() {
  let records: CategoryRecord[] = []
  const list = vi.fn(async () => records)
  const save = vi.fn(async (change: CategoryChange) => {
    const record = applyCategoryChange(records, change)
    records = [...records.filter(row => row.id !== record.id), record]
    return record
  })
  return { master: { list, save }, saved: () => records }
}

it('adds, renames and safely retires immutable root and child IDs without touching journal', async () => {
  const { master, saved } = fixture()
  render(<CategoryMasterPanel master={master} language="en" onUpdated={vi.fn()}/>)
  fireEvent.click(await screen.findByRole('button', { name: 'Add master category' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Category name' }), { target: { value: 'Travel' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save category' }))
  await waitFor(() => expect(saved()).toHaveLength(1))
  const root = saved()[0]
  expect(root).toMatchObject({ name: 'Travel', revision: 1, retired: false, parentId: null })

  fireEvent.click(await screen.findByRole('button', { name: 'Add subcategory' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Category name' }), { target: { value: 'Bus' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save category' }))
  await waitFor(() => expect(saved()).toHaveLength(2))
  const child = saved().find(row => row.parentId === root.id)!
  expect(child).toMatchObject({ name: 'Bus', revision: 1, retired: false })

  const childRow = (await screen.findByText('Travel › Bus')).closest('li')!
  fireEvent.click(within(childRow).getByRole('button', { name: 'Rename' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Category name' }), { target: { value: 'Train' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save category' }))
  await waitFor(() => expect(saved().find(row => row.id === child.id)?.name).toBe('Train'))
  expect(saved().find(row => row.id === child.id)?.revision).toBe(2)

  const parentRow = screen.getByText('Travel').closest('li')!
  fireEvent.click(within(parentRow).getByRole('button', { name: 'Retire' }))
  const previousSaves = master.save.mock.calls.length
  fireEvent.click(within(parentRow).getByRole('button', { name: 'Back' }))
  expect(within(parentRow).queryByRole('button', { name: 'Confirm retire' })).toBeNull()
  expect(master.save).toHaveBeenCalledTimes(previousSaves)
  fireEvent.click(within(parentRow).getByRole('button', { name: 'Retire' }))
  fireEvent.click(within(parentRow).getByRole('button', { name: 'Confirm retire' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('DAILY_CATEGORY_RETIRE_INVALID')
  expect(saved().find(row => row.id === root.id)?.retired).toBe(false)

  const newestChild = (await screen.findByText('Travel › Train')).closest('li')!
  fireEvent.click(within(newestChild).getByRole('button', { name: 'Retire' }))
  fireEvent.click(within(newestChild).getByRole('button', { name: 'Confirm retire' }))
  await waitFor(() => expect(saved().find(row => row.id === child.id)?.retired).toBe(true))
  const activeParent = screen.getByText('Travel').closest('li')!
  fireEvent.click(within(activeParent).getByRole('button', { name: 'Retire' }))
  fireEvent.click(within(activeParent).getByRole('button', { name: 'Confirm retire' }))
  await waitFor(() => expect(saved().find(row => row.id === root.id)?.retired).toBe(true))
  expect(saved().find(row => row.id === child.id)?.id).toBe(child.id)
})

it('uses an explicitly chosen parent and cancellation does not persist a draft', async () => {
  const { master, saved } = fixture()
  const updated = vi.fn()
  render(<CategoryMasterPanel master={master} language="en" onUpdated={updated}/>)
  const add = await screen.findByRole('button', { name: 'Add master category' })
  fireEvent.click(add)
  fireEvent.change(screen.getByRole('textbox', { name: 'Category name' }), { target: { value: 'Travel' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save category' }))
  await screen.findByText('Travel')
  const root = saved()[0]
  fireEvent.click(add)
  fireEvent.change(screen.getByRole('combobox', { name: 'Parent category' }), { target: { value: root.id } })
  fireEvent.change(screen.getByRole('textbox', { name: 'Category name' }), { target: { value: 'Discard me' } })
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('textbox', { name: 'Category name' })).toBeNull()
  expect(master.save).toHaveBeenCalledTimes(1)
  expect(updated).toHaveBeenCalledTimes(1)
  fireEvent.click(add)
  const parent = screen.getByRole('combobox', { name: 'Parent category' })
  expect(parent).toHaveValue('')
  fireEvent.change(parent, { target: { value: root.id } })
  fireEvent.change(screen.getByRole('textbox', { name: 'Category name' }), { target: { value: 'Rail' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save category' }))
  await screen.findByText('Travel › Rail')
  expect(master.save).toHaveBeenCalledTimes(2)
  expect(master.save).toHaveBeenLastCalledWith(expect.objectContaining({ parentId: root.id, name: 'Rail', expectedRevision: 0, retire: false }))
  expect(saved().find(row => row.parentId === root.id)?.id).not.toBe(root.id)
})
