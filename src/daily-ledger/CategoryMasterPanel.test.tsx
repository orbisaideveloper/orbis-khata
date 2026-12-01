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
