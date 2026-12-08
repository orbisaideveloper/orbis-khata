import { act, renderHook } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { useOnboarding } from './onboarding'
import { isModuleTour } from './highlight-steps'

const manualKey = 'orbis-interactive-onboarding-v3:manual'
beforeEach(() => localStorage.clear())

it('ignores historical startup flags and never starts from ordinary navigation even when enabled', () => {
  localStorage.setItem('orbis-interactive-onboarding-v2:automatic', 'on')
  localStorage.setItem('orbis-khata-tutorial-v1', 'on')
  const guide = renderHook(({ owner, view }) => useOnboarding(owner, view), {
    initialProps: { owner: null as string | null, view: 'welcome' },
  })
  expect(guide.result.current.enabled).toBe(false)
  act(() => guide.result.current.updateEnabled(true))
  for (const view of ['login', 'workspace', 'khata', 'lottery', 'customer', 'daily', 'results']) {
    act(() => guide.result.current.clear())
    guide.rerender({ owner: view === 'login' ? null : 'one', view })
    expect(guide.result.current.active).toBeNull()
  }
  guide.unmount()
  const restored = renderHook(() => useOnboarding('one', 'results'))
  expect(restored.result.current.enabled).toBe(true)
  expect(restored.result.current.active).toBeNull()
})

it('requires explicit ON, Help, valid target and the initiating signed-in owner', () => {
  const guide = renderHook(({ owner, view }) => useOnboarding(owner, view), { initialProps: { owner: 'one', view: 'help' } })
  act(() => guide.result.current.requestReplay('khata'))
  guide.rerender({ owner: 'one', view: 'khata' })
  expect(guide.result.current.active).toBeNull()
  act(() => guide.result.current.updateEnabled(true))
  act(() => guide.result.current.requestReplay('khata'))
  expect(guide.result.current.active).toBeNull()
  guide.rerender({ owner: 'one', view: 'help' })
  act(() => guide.result.current.requestReplay('login'))
  guide.rerender({ owner: 'one', view: 'login' })
  expect(guide.result.current.active).toBeNull()
  guide.rerender({ owner: 'one', view: 'help' })
  act(() => guide.result.current.requestReplay('khata'))
  guide.rerender({ owner: 'one', view: 'khata' })
  expect(guide.result.current.active).toBe('khata')
  guide.rerender({ owner: 'two', view: 'khata' })
  expect(guide.result.current.active).toBeNull()
  guide.rerender({ owner: 'one', view: 'khata' })
  expect(guide.result.current.active).toBeNull()
})

it('closes immediately on OFF, persists it, and never resumes on another ON', () => {
  const guide = renderHook(({ view }) => useOnboarding('one', view), { initialProps: { view: 'help' } })
  act(() => guide.result.current.updateEnabled(true))
  act(() => guide.result.current.requestReplay('workspace'))
  guide.rerender({ view: 'workspace' })
  expect(guide.result.current.active).toBe('workspace')
  act(() => guide.result.current.updateEnabled(false))
  expect(guide.result.current.active).toBeNull()
  expect(localStorage.getItem(manualKey)).toBe('off')
  guide.unmount()
  const restored = renderHook(() => useOnboarding('one', 'workspace'))
  expect(restored.result.current.enabled).toBe(false)
  act(() => restored.result.current.updateEnabled(true))
  expect(restored.result.current.active).toBeNull()
})

it('honors OFF from another tab and works in memory when storage is unavailable', () => {
  localStorage.setItem(manualKey, 'on')
  const guide = renderHook(({ view }) => useOnboarding('one', view), { initialProps: { view: 'help' } })
  act(() => guide.result.current.requestReplay('customer'))
  guide.rerender({ view: 'customer' })
  expect(guide.result.current.active).toBe('customer')
  act(() => {
    localStorage.setItem(manualKey, 'off')
    window.dispatchEvent(new StorageEvent('storage', { key: manualKey, storageArea: localStorage }))
  })
  expect(guide.result.current.enabled).toBe(false)
  expect(guide.result.current.active).toBeNull()
  const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
  try {
    act(() => guide.result.current.updateEnabled(true))
    expect(guide.result.current.enabled).toBe(true)
    expect(guide.result.current.active).toBeNull()
  } finally { write.mockRestore() }
})

it('recognizes exactly the implemented module guide destinations', () => {
  const modules = ['khata', 'lottery', 'customer', 'daily', 'results']
  const otherViews = ['workspace', 'login', 'welcome', 'help', 'farm', 'Khata', '']
  expect(modules.filter(isModuleTour)).toEqual(modules)
  expect(otherViews.filter(isModuleTour)).toEqual([])
})
