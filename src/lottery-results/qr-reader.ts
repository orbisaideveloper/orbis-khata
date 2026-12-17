import { BrowserQRCodeReader } from '@zxing/browser'
import { BinaryBitmap, HybridBinarizer, RGBLuminanceSource } from '@zxing/library'
import { recoverQrContrast } from './qr-contrast'

type CameraPreference = MediaTrackConstraintSet & { focusMode?: 'continuous'; exposureMode?: 'continuous' }

export function ticketCameraConstraints(): MediaStreamConstraints {
  const advanced: CameraPreference[] = [{ focusMode: 'continuous' }, { exposureMode: 'continuous' }]
  return {
    audio: false,
    video: { width: { ideal: 1920 }, height: { ideal: 1080 }, facingMode: { ideal: 'environment' }, advanced },
  }
}

/** Decode the visible central target first, then allow a QR elsewhere in the frame. */
export class TicketQrReader extends BrowserQRCodeReader {
  private guideCanvas?: HTMLCanvasElement
  private nextContrastAt = 0

  constructor() {
    // Retry sooner when a ticket comes into focus. Keep the existing QR-only decoder,
    // serial frame processing, resolution and full-frame fallback.
    super(undefined, { delayBetweenScanAttempts: 200 })
  }

  override decodeFromCanvas(canvas: HTMLCanvasElement) {
    const side = Math.floor(Math.min(canvas.width, canvas.height) * 0.7)
    const target = this.guideCanvas ??= document.createElement('canvas')
    // Setting even the same dimensions clears/reallocates the backing store.
    if (target.width !== side) target.width = side
    if (target.height !== side) target.height = side
    const context = target.getContext('2d', { willReadFrequently: true })
    if (context && side > 0) {
      context.clearRect(0, 0, side, side)
      context.drawImage(canvas, (canvas.width - side) / 2, (canvas.height - side) / 2, side, side, 0, 0, side, side)
      try { return super.decodeFromCanvas(target) }
      catch { /* A moving QR can be outside the guide: try the full frame too. */ }
    }
    try { return super.decodeFromCanvas(canvas) }
    catch (original) {
      const now = performance.now()
      // Both normal scans found nothing usable. Recover a dim centered image at most
      // once per second, and never process an unbounded full-resolution frame again.
      if (!context || side < 1 || side > 800 || now < this.nextContrastAt) throw original
      this.nextContrastAt = now + 1000
      try {
        const gray = recoverQrContrast(context.getImageData(0, 0, side, side))
        if (gray) return this.decodeBitmap(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(gray, side, side))))
      } catch { /* Preserve the original failure and normal retry policy. */ }
      throw original
    }
  }
}
