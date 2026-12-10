import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LiveDraw } from './LiveDraw'
import { getLiveVideo } from './live-client'
vi.mock('./live-client', async importOriginal => ({
  ...await importOriginal<typeof import('./live-client')>(),
  getLiveVideo: vi.fn(),
}))
beforeEach(() => { vi.mocked(getLiveVideo).mockReset().mockResolvedValue(null) })
afterEach(() => { cleanup(); vi.useRealTimers() })
it('updates the upcoming slot at the boundary and removes its timer on exit', () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-11-22T12:19:59Z'))
  const view = render(<LiveDraw language="en"/>)
  expect(screen.getByText('2026-11-22 · 1PM IST')).toBeVisible()
  act(() => { vi.advanceTimersByTime(15000) })
  expect(screen.getByText('2026-11-22 · 6PM IST')).toBeVisible()
  expect(screen.getByRole('button')).toBeDisabled()
  view.unmount()
  expect(vi.getTimerCount()).toBe(0)
})

it('opens only the verified draw video and closes through both modal controls without a live provider', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-11-22T12:25:00Z'))
  vi.mocked(getLiveVideo).mockResolvedValue({
    date:'2026-11-22',slot:'6pm',videoId:'fixtureid01',status:'live',
    checkedAt:'2026-11-22T12:24:59Z',actualStart:'2026-11-22T12:24:00Z',scheduledStart:null,
  })
  render(<LiveDraw language="en"/>)
  await act(async () => {})
  expect(screen.getByRole('button',{name:/Watch live draw/u})).toBeEnabled()
  expect(screen.queryByRole('dialog')).toBeNull()
  fireEvent.click(screen.getByRole('button',{name:/Watch live draw/u}))
  expect(screen.getByRole('dialog',{name:'Draw broadcast'})).toBeVisible()
  const frame=screen.getByTitle('Draw broadcast')
  expect(frame).toHaveAttribute('src','https://www.youtube.com/embed/fixtureid01?playsinline=1')
  const link=screen.getByRole('link',{name:'Open on YouTube'})
  expect(link).toHaveAttribute('href','https://www.youtube.com/watch?v=fixtureid01')
  expect(link).toHaveAttribute('rel','noopener noreferrer')
  expect(screen.getByText('Loading video…')).toBeVisible()
  fireEvent.load(frame)
  expect(screen.queryByText('Loading video…')).toBeNull()
  fireEvent.click(screen.getByRole('button',{name:'Close broadcast'}))
  expect(screen.queryByRole('dialog')).toBeNull()
  fireEvent.click(screen.getByRole('button',{name:/Watch live draw/u}))
  const cancel=new Event('cancel',{cancelable:true})
  fireEvent(screen.getByRole('dialog'),cancel)
  expect(cancel.defaultPrevented).toBe(true)
  expect(screen.queryByRole('dialog')).toBeNull()
})
