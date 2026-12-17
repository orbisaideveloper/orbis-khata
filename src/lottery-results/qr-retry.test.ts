import { BrowserQRCodeReader } from '@zxing/browser'
import { NotFoundException, type Result } from '@zxing/library'
import { afterEach, expect, it, vi } from 'vitest'
import { TicketQrReader } from './qr-reader'

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers() })

function attempts(reader: BrowserQRCodeReader) {
  const video = document.createElement('video')
  const result = { getText: () => '35B12345' } as Result
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockReturnValue({ drawImage: vi.fn() } as unknown as CanvasRenderingContext2D)
  const decoder = vi.spyOn(reader, 'decodeFromCanvas')
    .mockImplementationOnce(() => { throw new NotFoundException() })
    .mockImplementationOnce(() => { throw new NotFoundException() })
    .mockReturnValue(result)
  const found = vi.fn()
  const controls = reader.scan(video, (match, _error, current) => {
    if (match) { current.stop(); found(match.getText()) }
  })
  return { decoder, found, controls }
}

it('retries after a blurred frame at 200 ms, not the pinned ZXing 500 ms default', () => {
  vi.useFakeTimers()
  const faster = attempts(new TicketQrReader())
  expect(faster.decoder).toHaveBeenCalledOnce()
  vi.advanceTimersByTime(199)
  expect(faster.decoder).toHaveBeenCalledOnce()
  vi.advanceTimersByTime(1)
  expect(faster.decoder).toHaveBeenCalledTimes(2)
  vi.advanceTimersByTime(200)
  expect(faster.found).toHaveBeenCalledExactlyOnceWith('35B12345')
  vi.advanceTimersByTime(1000)
  expect(faster.decoder).toHaveBeenCalledTimes(3)
  const baseline = attempts(new BrowserQRCodeReader())
  vi.advanceTimersByTime(499)
  expect(baseline.decoder).toHaveBeenCalledOnce()
  vi.advanceTimersByTime(501)
  expect(baseline.found).toHaveBeenCalledExactlyOnceWith('35B12345')
})

it('does not retry after the user closes the scanner', () => {
  vi.useFakeTimers()
  const scanner = attempts(new TicketQrReader())
  scanner.controls.stop()
  vi.advanceTimersByTime(1000)
  expect(scanner.decoder).toHaveBeenCalledOnce()
  expect(scanner.found).not.toHaveBeenCalled()
})
