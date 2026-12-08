import { act, renderHook } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { useOnboarding } from './onboarding'
import { isModuleTour } from './highlight-steps'

beforeEach(() => localStorage.clear())

it('stores per-owner/per-module visits and does not open another owner’s pending guide', () => {
  const guide = renderHook(({ owner, view }) => useOnboarding(owner, view), { initialProps: { owner: 'one', view: 'workspace' } })
  act(() => guide.result.current.route('khata', false))
  guide.rerender({ owner: 'one', view: 'khata' })
  expect(guide.result.current.active).toBe('khata')
  guide.rerender({ owner: 'two', view: 'khata' })
  expect(guide.result.current.active).toBeNull()
  guide.rerender({ owner: 'two', view: 'workspace' })
  act(() => guide.result.current.route('khata', false))
  guide.rerender({ owner: 'two', view: 'khata' })
  expect(guide.result.current.active).toBe('khata')
  act(() => guide.result.current.dismiss())
  guide.rerender({ owner: 'two', view: 'workspace' })
  act(() => guide.result.current.route('khata', false))
  guide.rerender({ owner: 'two', view: 'khata' })
  expect(guide.result.current.active).toBeNull()
})

it('keeps off across remount; allows Help-only replay without authorizing a route', () => {
  const open = () => renderHook(({ view }) => useOnboarding('one', view), { initialProps: { view: 'help' } })
  const initial = open()
  act(() => initial.result.current.setEnabled(false))
  initial.unmount()
  const guide = open()
  expect(guide.result.current.automatic).toBe(false)
  act(() => guide.result.current.route('khata', false))
  guide.rerender({ view: 'khata' })
  expect(guide.result.current.active).toBeNull()
  guide.rerender({ view: 'help' })
  act(() => guide.result.current.route('daily', true))
  // A denied or redirected route cannot display this requested module's tutorial.
  guide.rerender({ view: 'workspace' })
  expect(guide.result.current.active).toBeNull()
  guide.rerender({ view: 'help' })
  act(() => guide.result.current.route('khata', true))
  guide.rerender({ view: 'khata' })
  expect(guide.result.current.active).toBe('khata')
})

it('remains one-time in the same runtime when storage is unavailable', () => {
  const storage = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
  try {
    const guide = renderHook(({ view }) => useOnboarding('one', view), { initialProps: { view: 'workspace' } })
    act(() => guide.result.current.route('customer', false))
    guide.rerender({ view: 'customer' })
    expect(guide.result.current.active).toBe('customer')
    act(() => guide.result.current.dismiss())
    guide.rerender({ view: 'workspace' })
    act(() => guide.result.current.route('customer', false))
    guide.rerender({ view: 'customer' })
    expect(guide.result.current.active).toBeNull()
  } finally { storage.mockRestore() }
})

it('recognizes exactly the implemented module guides and excludes shell screens and unknown routes', () => {
  const modules = ['khata', 'lottery', 'customer', 'daily', 'results']
  const otherViews = ['workspace', 'login', 'welcome', 'help', 'farm', 'Khata', '']
  expect(modules.filter(isModuleTour)).toEqual(modules)
  expect(otherViews.filter(isModuleTour)).toEqual([])
})
