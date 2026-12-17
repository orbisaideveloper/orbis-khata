import { BarcodeFormat, BinaryBitmap, HybridBinarizer, QRCodeReader, QRCodeWriter, RGBLuminanceSource } from '@zxing/library'
import { describe, expect, it } from 'vitest'
import { recoverQrContrast } from './qr-contrast'

function pixels(width: number, height: number, value: (x: number, y: number) => number) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      data[i] = data[i + 1] = data[i + 2] = value(x, y)
      data[i + 3] = 255
    }
  }
  return { width, height, data } as ImageData
}
function read(gray: Uint8ClampedArray, size: number) {
  return new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(gray, size, size)))).getText()
}
describe('bounded dim QR recovery', () => {
  it('reads the exact encoded number in a synthetic low-contrast image missed by the normal decoder', () => {
    const size = 180
    const code = new QRCodeWriter().encode('36B 12345', BarcodeFormat.QR_CODE, size, size, new Map())
    const image = pixels(size, size, (x, y) => code.get(x, y) ? 82 : 94)
    const original = image.data.filter((_, index) => index % 4 === 0)
    expect(() => read(original, size)).toThrow()
    expect(read(recoverQrContrast(image)!, size)).toBe('36B 12345')
    expect(image.data.filter((_, index) => index % 4 === 0)).toEqual(original)
  })
  it('skips a flat or extremely faint frame and keeps strong-contrast input on the normal path', () => {
    expect(recoverQrContrast(pixels(100, 100, () => 82))).toBeUndefined()
    expect(recoverQrContrast(pixels(100, 100, (x) => x < 50 ? 80 : 83))).toBeUndefined()
    expect(recoverQrContrast(pixels(100, 100, (x) => x < 50 ? 20 : 230))).toBeUndefined()
  })
  it('does not treat contrast recovery as proof that a frame contains a QR', () => {
    const gray = recoverQrContrast(pixels(160, 160, (x, y) => 80 + ((x * 3 + y * 7) % 15)))!
    expect(() => read(gray, 160)).toThrow()
  })
})
