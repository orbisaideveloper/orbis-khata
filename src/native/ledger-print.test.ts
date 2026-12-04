import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { printLedgerHtml } from './ledger-print'

const mocked = vi.hoisted(() => ({ native: vi.fn(), print: vi.fn() }))
vi.mock('@capacitor/core', () => ({ registerPlugin: () => ({ print: mocked.print }) }))
vi.mock('./platform', () => ({ isNativeApp: mocked.native }))
beforeEach(() => { vi.resetAllMocks(); mocked.native.mockReturnValue(false) })
afterEach(() => { vi.restoreAllMocks(); document.querySelectorAll('iframe').forEach(frame => frame.remove()) })
const title = 'Selected ledger'
const html = '<!doctype html><html><head><title>Selected ledger</title></head><body><p>Selected transaction</p></body></html>'

function observePrint(error?: Error) {
  const append = document.body.append.bind(document.body)
  const printed = vi.fn()
  vi.spyOn(document.body, 'append').mockImplementation((...nodes) => {
    append(...nodes)
    for (const frame of nodes) if (frame instanceof HTMLIFrameElement) {
      vi.spyOn(frame.contentWindow!, 'print').mockImplementation(() => {
        const rendered = new DOMParser().parseFromString(frame.srcdoc, 'text/html')
        printed(rendered.body.textContent, frame.title)
        if (error) throw error
      })
      expect(frame.getAttribute('sandbox')).toBe('allow-same-origin allow-modals')
      expect(frame.getAttribute('aria-hidden')).toBe('true')
      expect(printed).not.toHaveBeenCalled()
      frame.dispatchEvent(new Event('load'))
    }
  })
  return printed
}

it('prints only the scoped Web document and removes the hidden frame', async () => {
  const printed = observePrint()
  await printLedgerHtml(title, html)
  expect(printed).toHaveBeenCalledExactlyOnceWith('Selected transaction', title)
  expect(document.querySelector('iframe')).toBeNull()
  expect(mocked.print).not.toHaveBeenCalled()
})

it('removes the Web frame even if the print dialog throws', async () => {
  const printed = observePrint(new Error('Print blocked'))
  await expect(printLedgerHtml(title, html)).rejects.toThrow('Print blocked')
  expect(printed).toHaveBeenCalledOnce()
  expect(document.querySelector('iframe')).toBeNull()
})

it('fails safely when a browser has no frame context', async () => {
  vi.spyOn(document.body, 'append').mockImplementation(() => {})
  await expect(printLedgerHtml(title, html)).rejects.toThrow('PRINT_UNAVAILABLE')
  expect(document.querySelector('iframe')).toBeNull()
})

it('sends the exact selected document to Android and propagates native errors', async () => {
  mocked.native.mockReturnValue(true)
  mocked.print.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('Native print unavailable'))
  await printLedgerHtml(title, html)
  expect(mocked.print).toHaveBeenCalledExactlyOnceWith({ title, html })
  expect(document.querySelector('iframe')).toBeNull()
  await expect(printLedgerHtml(title, html)).rejects.toThrow('Native print unavailable')
})
