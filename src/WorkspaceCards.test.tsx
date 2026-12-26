import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { WorkspaceCards } from './WorkspaceCards'

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

const owner = 'workspace-owner'
const order = () => Array.from(document.querySelectorAll<HTMLElement>('[data-workspace-card]'), card => card.dataset.workspaceCard)
const card = (id: string) => document.querySelector<HTMLElement>('[data-workspace-card="'+id+'"]')!
const openCard = (id: string) => fireEvent.click(within(card(id)).getByRole('button', {name: /Open/}))
const arrange = () => fireEvent.click(screen.getByRole('button', {name: 'Arrange'}))

it('groups the five canonical routes, preserves owner-specific order and opens the same modules', () => {
  const open = vi.fn()
  const first = render(<WorkspaceCards owner={owner} language="en" onOpen={open}/>)
  expect(order()).toEqual(['khata', 'daily', 'customer', 'lottery', 'results'])
  expect(screen.getByText('Daily Ledger')).toBeVisible()
  expect(screen.getByText('Lottery Results')).toBeVisible()
  expect(screen.getAllByRole('button', {name:/Lottery.*Open/})).toHaveLength(2)
  for (const id of ['khata','lottery','results','customer'] as const) {
    openCard(id); expect(open).toHaveBeenLastCalledWith(id)
  }
  expect(screen.queryByRole('button',{name:/Move up/})).not.toBeInTheDocument()
  arrange()
  fireEvent.keyDown(within(card('lottery')).getByRole('button',{name:/Move up/}), {key:'ArrowUp'})
  expect(order()).toEqual(['khata','daily','lottery','customer','results'])
  fireEvent.click(within(card('customer')).getByRole('button',{name:/Keep first/}))
  expect(order()[0]).toBe('customer')
  expect(document.querySelectorAll('[data-workspace-card="customer"]')).toHaveLength(1)
  first.unmount()
  const second = render(<WorkspaceCards owner={owner} language="en" onOpen={open}/>)
  expect(order()).toEqual(['customer','khata','daily','lottery','results'])
  arrange()
  fireEvent.click(within(card('customer')).getByRole('button',{name:/Kept first/}))
  expect(order()).toEqual(['khata','daily','lottery','customer','results'])
  second.unmount()
  render(<WorkspaceCards owner="another-owner" language="en" onOpen={open}/>)
  expect(order()).toEqual(['khata','daily','customer','lottery','results'])
})

it('moves a held card inside its group in Arrange and suppresses the release click', () => {
  vi.useFakeTimers()
  const open = vi.fn()
  render(<WorkspaceCards owner={owner} language="en" onOpen={open}/>)
  arrange()
  const source = within(card('lottery')).getByRole('button',{name:/Open/})
  const target = card('customer')
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => target })
  try {
    fireEvent.touchStart(source, { touches: [{clientX:100,clientY:160}] })
    act(() => vi.advanceTimersByTime(450))
    fireEvent.touchMove(source, {touches:[{clientX:100,clientY:90}]})
    fireEvent.touchEnd(source)
    fireEvent.click(source, {detail:1})
    expect(order()).toEqual(['khata','daily','lottery','customer','results'])
    expect(open).not.toHaveBeenCalled()
  } finally { Reflect.deleteProperty(document,'elementFromPoint') }
})

it('hides Farming, preserves stored relative order, and restricts guest guide and routes', () => {
  const key = 'orbis.khata.workspace.cards.v1:guest'
  localStorage.setItem(key, JSON.stringify(['farm','lottery','khata']))
  localStorage.setItem('orbis.khata.workspace.favorite.v1:guest','lottery')
  const open = vi.fn()
  render(<WorkspaceCards owner={null} language="en" onOpen={open}/>)
  expect(order()).toEqual(['khata','lottery'])
  expect(JSON.parse(localStorage.getItem(key)!)[0]).toBe('farm')
  expect(within(card('lottery')).queryByRole('button')).not.toBeInTheDocument()
  expect(document.querySelectorAll('[data-guide-card]')).toHaveLength(1)
  expect(document.querySelector('[data-guide-card="lottery"]')).not.toBeInTheDocument()
  openCard('khata'); expect(open).toHaveBeenCalledWith('khata')
  expect(document.querySelector('[data-workspace-group="pin"]')).not.toBeInTheDocument()
})

it('keeps guide initially collapsed, lists only accessible routes, never opens a module on guide or favorite changes', () => {
  const open = vi.fn()
  render(<WorkspaceCards owner={owner} language="en" onOpen={open} dailyWebEntry/>)
  const details = document.querySelector<HTMLDetailsElement>('.r8-feature-guide')!
  expect(details.open).toBe(false)
  expect(document.querySelectorAll('[data-guide-card]')).toHaveLength(5)
  fireEvent.click(details.querySelector('summary')!)
  arrange()
  fireEvent.click(within(card('daily')).getByRole('button',{name:/Keep first/}))
  expect(order()[0]).toBe('daily')
  expect(open).not.toHaveBeenCalled()
  openCard('daily'); expect(open).toHaveBeenCalledWith('daily')
})

it('upgrades the legacy owner order without changing its v1 array or sharing the new favorite', () => {
  const oldKey='orbis.khata.workspace.cards.v1:'+owner
  const pinKey='orbis.khata.workspace.favorite.v1:'+owner
  const oldOrder=['farm','results','lottery','customer','daily','khata']
  localStorage.setItem(oldKey,JSON.stringify(oldOrder))
  localStorage.setItem('orbis.khata.workspace.cards.v1:another-owner',JSON.stringify(['farm','khata','daily','customer','results','lottery']))
  const first=render(<WorkspaceCards owner={owner} language="en" onOpen={vi.fn()} dailyWebEntry/>)
  expect(order()).toEqual(['daily','khata','results','lottery','customer'])
  expect(JSON.parse(localStorage.getItem(oldKey)!)).toEqual(oldOrder)
  expect(localStorage.getItem(pinKey)).toBeNull()
  arrange()
  fireEvent.click(within(card('customer')).getByRole('button',{name:/Keep first/}))
  expect(order()[0]).toBe('customer')
  expect(localStorage.getItem(pinKey)).toBe('customer')
  expect(JSON.parse(localStorage.getItem(oldKey)!)).toEqual(oldOrder)
  first.unmount()
  // Earlier launcher reads the original array and ignores the independent favorite key.
  const legacyRead=JSON.parse(localStorage.getItem(oldKey)!)
  expect(legacyRead.filter((id:string)=>id!=='farm')).toEqual(['results','lottery','customer','daily','khata'])
  const other=render(<WorkspaceCards owner="another-owner" language="en" onOpen={vi.fn()}/>)
  expect(order()).toEqual(['khata','daily','customer','results','lottery'])
  expect(localStorage.getItem('orbis.khata.workspace.favorite.v1:another-owner')).toBeNull()
  other.unmount()
  localStorage.setItem(pinKey,'invalid')
  render(<WorkspaceCards owner={owner} language="en" onOpen={vi.fn()}/>)
  expect(document.querySelector('[data-workspace-group="pin"]')).not.toBeInTheDocument()
  expect(JSON.parse(localStorage.getItem(oldKey)!)).toEqual(legacyRead)
})
