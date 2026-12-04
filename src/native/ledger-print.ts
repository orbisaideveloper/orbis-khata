import { registerPlugin } from '@capacitor/core'
import { isNativeApp } from './platform'

const native = registerPlugin<{
  print(input: { title: string; html: string }): Promise<void>
}>('OrbisLedgerPrint')

export async function printLedgerHtml(title: string, html: string) {
  if (isNativeApp()) return native.print({ title, html })
  const frame = document.createElement('iframe')
  frame.title = title
  frame.setAttribute('aria-hidden', 'true')
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0'
  frame.setAttribute('sandbox', 'allow-same-origin allow-modals')
  const ready = new Promise<void>(resolve => frame.addEventListener('load', () => resolve(), { once: true }))
  frame.srcdoc = html
  document.body.append(frame)
  try {
    const target = frame.contentWindow
    if (!target) throw new Error('PRINT_UNAVAILABLE')
    await ready
    target.print()
  } finally {
    frame.remove()
  }
}
