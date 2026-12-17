const light = (rgba: Uint8ClampedArray, offset: number) =>
  (rgba[offset] + 2 * rgba[offset + 1] + rgba[offset + 2]) >> 2

/** Only stretch genuinely weak contrast; a flat image has no ticket detail to recover. */
export function recoverQrContrast(image: ImageData): Uint8ClampedArray | undefined {
  const { data, width, height } = image
  const pixels = width * height
  let low = 255, high = 0
  for (let pixel = 0; pixel < pixels; pixel += 13) {
    const value = light(data, pixel * 4)
    low = Math.min(low, value)
    high = Math.max(high, value)
  }
  const spread = high - low
  if (spread < 8 || spread > 48) return
  const luma = new Uint8ClampedArray(pixels)
  const scale = 255 / spread
  for (let i = 0; i < pixels; i++) luma[i] = (light(data, i * 4) - low) * scale
  return luma
}
