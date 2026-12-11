import { BrowserQRCodeReader } from '@zxing/browser'

/** Decode the visible central target first, then allow a QR elsewhere in the frame. */
export class TicketQrReader extends BrowserQRCodeReader {
  private guideCanvas?: HTMLCanvasElement

  override decodeFromCanvas(canvas: HTMLCanvasElement) {
    const side = Math.floor(Math.min(canvas.width, canvas.height) * 0.7)
    const target = this.guideCanvas ??= document.createElement('canvas')
    // Setting even the same dimensions clears/reallocates the backing store.
    if (target.width !== side) target.width = side
    if (target.height !== side) target.height = side
    const context = target.getContext('2d')
    if (context && side > 0) {
      context.clearRect(0, 0, side, side)
      context.drawImage(canvas, (canvas.width - side) / 2, (canvas.height - side) / 2, side, side, 0, 0, side, side)
      try { return super.decodeFromCanvas(target) }
      catch { /* A moving QR can be outside the guide: try the full frame too. */ }
    }
    return super.decodeFromCanvas(canvas)
  }
}
