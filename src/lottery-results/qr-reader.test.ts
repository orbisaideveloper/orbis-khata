import { afterEach, expect, it, vi } from 'vitest'
import { TicketQrReader } from './qr-reader'
const decoder = vi.hoisted(() => vi.fn())
vi.mock('@zxing/browser', () => ({ BrowserQRCodeReader: class { decodeFromCanvas(canvas: HTMLCanvasElement) { return decoder(canvas) } } }))
afterEach(() => { vi.restoreAllMocks(); decoder.mockReset() })

const result = { getText: () => 'ticket' }

function cropFixture(width: number, height: number) {
  const drawImage = vi.fn()
  const clearRect = vi.fn()
  const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockReturnValue({ drawImage, clearRect } as unknown as CanvasRenderingContext2D)
  const frame = document.createElement('canvas')
  frame.width = width
  frame.height = height
  return { frame, drawImage, clearRect, context }
}

it('tries the central camera guide and falls back to the complete image', () => {
  const { frame, drawImage } = cropFixture(1920, 1080)
  decoder.mockImplementationOnce(() => { throw new Error('not found') }).mockReturnValueOnce(result)
  expect(new TicketQrReader().decodeFromCanvas(frame)).toBe(result)
  expect(drawImage).toHaveBeenCalledWith(frame, 582, 162, 756, 756, 0, 0, 756, 756)
  expect(decoder.mock.calls[1][0]).toBe(frame)
})

it('returns a centered match directly and supports canvas context failure', () => {
  const { frame, context } = cropFixture(100, 100)
  decoder.mockReturnValue(result)
  expect(new TicketQrReader().decodeFromCanvas(frame)).toBe(result)
  expect(decoder).toHaveBeenCalledOnce()
  decoder.mockClear(); context.mockReturnValue(null)
  expect(new TicketQrReader().decodeFromCanvas(frame)).toBe(result)
  expect(decoder).toHaveBeenCalledWith(frame)
})

it('reuses one crop canvas for a scanner and resizes it on frame size change', () => {
  const { frame, drawImage, clearRect } = cropFixture(1920, 1080)
  decoder.mockReturnValue(result)
  const scanner = new TicketQrReader()
  expect(scanner.decodeFromCanvas(frame)).toBe(result)
  const target = decoder.mock.calls[0][0] as HTMLCanvasElement
  expect(target.width).toBe(756)
  const width = vi.spyOn(target, 'width', 'set')
  const height = vi.spyOn(target, 'height', 'set')
  expect(scanner.decodeFromCanvas(frame)).toBe(result)
  expect(decoder.mock.calls[1][0]).toBe(target)
  expect(width).not.toHaveBeenCalled()
  expect(height).not.toHaveBeenCalled()
  expect(clearRect).toHaveBeenCalledTimes(2)
  expect(clearRect).toHaveBeenLastCalledWith(0, 0, 756, 756)
  frame.width = 720; frame.height = 1280
  expect(scanner.decodeFromCanvas(frame)).toBe(result)
  expect(decoder.mock.calls[2][0]).toBe(target)
  expect(width).toHaveBeenLastCalledWith(503)
  expect(height).toHaveBeenLastCalledWith(503)
  expect(drawImage).toHaveBeenLastCalledWith(frame, 108.5, 388.5, 503, 503, 0, 0, 503, 503)
  expect(new TicketQrReader().decodeFromCanvas(frame)).toBe(result)
  expect(decoder.mock.calls[3][0]).not.toBe(target)
})

it('limits the extra contrast attempt to once per second, and never uses it after a good read', () => {
  const { frame, context } = cropFixture(1920, 1080)
  const getImageData = vi.fn().mockReturnValue({ width: 1, height: 1, data: new Uint8ClampedArray([80, 80, 80, 255]) })
  context.mockReturnValue({ drawImage: vi.fn(), clearRect: vi.fn(), getImageData } as unknown as CanvasRenderingContext2D)
  const clock = vi.spyOn(performance, 'now').mockReturnValue(100)
  const reader = new TicketQrReader()
  decoder.mockImplementation(() => { throw new Error('no QR') })
  expect(() => reader.decodeFromCanvas(frame)).toThrow('no QR')
  clock.mockReturnValue(300)
  expect(() => reader.decodeFromCanvas(frame)).toThrow('no QR')
  expect(getImageData).toHaveBeenCalledOnce()
  clock.mockReturnValue(1100)
  expect(() => reader.decodeFromCanvas(frame)).toThrow('no QR')
  expect(getImageData).toHaveBeenCalledTimes(2)
  decoder.mockReturnValue(result)
  expect(reader.decodeFromCanvas(frame)).toBe(result)
  expect(getImageData).toHaveBeenCalledTimes(2)
})
