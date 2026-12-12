import { registerPlugin } from '@capacitor/core'
import { isNativeApp } from './platform'
import { cacheDocument } from './share-file'

const native = registerPlugin<{
  open: (input: { path: string; mime: string }) => Promise<{ opened: boolean }>
}>('OrbisDocumentOpen')

const openViewers = new Map<Window, string>()
let viewerTimer: ReturnType<typeof setInterval> | undefined

function trackPdfViewer(target: Window, url: string) {
  const previous = openViewers.get(target)
  if (previous) URL.revokeObjectURL(previous)
  openViewers.set(target, url)
  if (viewerTimer !== undefined) return
  // Keep one shared timer while any viewer needs a live URL.
  viewerTimer = setInterval(() => {
    for (const [window, uri] of openViewers) {
      if (!window.closed) continue
      URL.revokeObjectURL(uri)
      openViewers.delete(window)
    }
    if (openViewers.size) return
    clearInterval(viewerTimer)
    viewerTimer = undefined
  }, 1000)
}

export function downloadDocument(file: File) {
  const url = URL.createObjectURL(file), link = document.createElement('a')
  link.href = url
  link.download = file.name
  document.body.append(link)
  try { link.click() }
  finally {
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 60000)
  }
}

export function reservePdfWindow() {
  if (isNativeApp()) return null
  const target = window.open('', '_blank') ?? null
  if (target) target.opener = null
  return target
}

export async function openDocument(file: File, reserved?: Window | null): Promise<'opened' | 'downloaded' | 'no-viewer'> {
  if (isNativeApp()) {
    const { path } = await cacheDocument(file)
    const { opened } = await native.open({ path, mime: file.type })
    return opened ? 'opened' : 'no-viewer'
  }
  // Browsers cannot open arbitrary local XLSX viewers. Download is the explicit browser fallback.
  const target = file.type === 'application/pdf' ? (reserved === undefined ? reservePdfWindow() : reserved) : null
  if (!target || target.closed) {
    downloadDocument(file)
    return 'downloaded'
  }
  const url = URL.createObjectURL(file)
  try { target.location.replace(url) }
  catch {
    URL.revokeObjectURL(url)
    target.close()
    downloadDocument(file)
    return 'downloaded'
  }
  trackPdfViewer(target, url)
  return 'opened'
}
