import { afterEach, expect, it, vi } from 'vitest'
import { Capacitor } from '@capacitor/core'

const bridge = vi.hoisted(() => vi.fn())
const cacheDocument = vi.hoisted(() => vi.fn())
vi.mock('@capacitor/core', async (original) => ({
  ...await original<typeof import('@capacitor/core')>(),
  registerPlugin: () => ({ open: bridge }),
}))
vi.mock('./share-file', () => ({ cacheDocument }))

import { openDocument, reservePdfWindow } from './open-document'
import { openDocument as openBrowserDocument } from '../accounting/browser-document'

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); cacheDocument.mockReset(); bridge.mockReset() })

it.each([
  ['test.pdf', 'application/pdf'],
  ['test.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
])('opens native %s with a relative cache filename and exact MIME, without invoking Share', async (name, type) => {
  vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true)
  const file = new File(['test'], name, { type })
  const path = 'shares/12345678-abcd-1234-abcd-123456789012/' + name
  cacheDocument.mockResolvedValue({ path, uri: 'file:///private/' + name })
  bridge.mockResolvedValueOnce({ opened: true }).mockResolvedValueOnce({ opened: false })
  await expect(openDocument(file)).resolves.toBe('opened')
  expect(cacheDocument).toHaveBeenCalledWith(file)
  expect(bridge).toHaveBeenCalledWith({ path, mime: type })
  await expect(openDocument(file)).resolves.toBe('no-viewer')
})

it('opens a Web PDF in a reserved viewer and only revokes its URL when closed', async () => {
  vi.useFakeTimers()
  const location = { replace: vi.fn() }
  const popup = { opener: window, location, closed: false }
  vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window)
  const revokeObjectURL = vi.fn()
  vi.stubGlobal('URL', { createObjectURL: () => 'blob:pdf', revokeObjectURL })
  const target = reservePdfWindow()
  expect(popup.opener).toBeNull()
  await expect(openDocument(new File(['pdf'], 'a.pdf', { type: 'application/pdf' }), target)).resolves.toBe('opened')
  expect(location.replace).toHaveBeenCalledWith('blob:pdf')
  vi.advanceTimersByTime(2000)
  expect(revokeObjectURL).not.toHaveBeenCalled()
  popup.closed = true
  vi.advanceTimersByTime(1000)
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:pdf')
})

it('tracks repeated Web PDF opens with one timer and releases each closed viewer', async () => {
  vi.useFakeTimers()
  const first = { location: { replace: vi.fn() }, closed: false }
  const second = { location: { replace: vi.fn() }, closed: false }
  const revokeObjectURL = vi.fn()
  const createObjectURL = vi.fn().mockReturnValueOnce('blob:first').mockReturnValueOnce('blob:second')
  vi.stubGlobal('URL', { createObjectURL, revokeObjectURL })
  const file = new File(['pdf'], 'b.pdf', { type: 'application/pdf' })
  await openDocument(file, first as unknown as Window)
  await openDocument(file, second as unknown as Window)
  expect(vi.getTimerCount()).toBe(1)
  first.closed = true
  vi.advanceTimersByTime(1000)
  expect(revokeObjectURL.mock.calls).toEqual([['blob:first']])
  second.closed = true
  vi.advanceTimersByTime(1000)
  expect(revokeObjectURL.mock.calls).toEqual([['blob:first'], ['blob:second']])
  expect(vi.getTimerCount()).toBe(0)
})


it('uses only browser download for spreadsheets in the isolated preview even when native detection is true', () => {
  vi.useFakeTimers()
  vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true)
  const popup = vi.spyOn(window, 'open').mockReturnValue(null)
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  const revokeObjectURL = vi.fn()
  vi.stubGlobal('URL', { createObjectURL: () => 'blob:preview-xlsx', revokeObjectURL })
  const file = new File(['preview'], 'ledger.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  expect(openBrowserDocument(file)).toBe('downloaded')
  expect(click).toHaveBeenCalledOnce()
  expect(popup).not.toHaveBeenCalled()
  expect(cacheDocument).not.toHaveBeenCalled()
  expect(bridge).not.toHaveBeenCalled()
  vi.runOnlyPendingTimers()
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:preview-xlsx')
})

it('falls back to one browser download if the reserved PDF window rejects navigation', () => {
  vi.useFakeTimers()
  const open = vi.spyOn(window, 'open').mockReturnValue(null)
  const close = vi.fn()
  const target = { location: { replace: () => { throw new Error('navigation rejected') } }, close, closed: false }
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  const revokeObjectURL = vi.fn()
  const createObjectURL = vi.fn().mockReturnValueOnce('blob:viewer').mockReturnValueOnce('blob:download')
  vi.stubGlobal('URL', { createObjectURL, revokeObjectURL })
  const file = new File(['pdf'], 'failure.pdf', { type: 'application/pdf' })

  expect(openBrowserDocument(file, target as unknown as Window)).toBe('downloaded')
  expect(open).not.toHaveBeenCalled()
  expect(close).toHaveBeenCalledOnce()
  expect(click).toHaveBeenCalledOnce()
  expect(revokeObjectURL.mock.calls).toEqual([['blob:viewer']])
  vi.runOnlyPendingTimers()
  expect(revokeObjectURL.mock.calls).toEqual([['blob:viewer'], ['blob:download']])
})

it('keeps browser errors as rejected promises at the native-aware public boundary', async () => {
  vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(false)
  const failure = new Error('browser cannot create a URL')
  vi.stubGlobal('URL', { createObjectURL: () => { throw failure } })
  const file = new File(['pdf'], 'failure.pdf', { type: 'application/pdf' })
  await expect(openDocument(file, null)).rejects.toBe(failure)
  expect(bridge).not.toHaveBeenCalled()
})
