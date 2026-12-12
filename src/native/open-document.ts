import { registerPlugin } from '@capacitor/core'
import { openDocument as openBrowserDocument, reservePdfWindow as reserveBrowserPdfWindow } from '../accounting/browser-document'
import { isNativeApp } from './platform'
import { cacheDocument } from './share-file'

export { downloadDocument } from '../accounting/browser-document'

const native = registerPlugin<{
  open: (input: { path: string; mime: string }) => Promise<{ opened: boolean }>
}>('OrbisDocumentOpen')

export function reservePdfWindow() {
  return isNativeApp() ? null : reserveBrowserPdfWindow()
}

export async function openDocument(file: File, reserved?: Window | null): Promise<'opened' | 'downloaded' | 'no-viewer'> {
  if (!isNativeApp()) return openBrowserDocument(file, reserved)
  const { path } = await cacheDocument(file)
  const { opened } = await native.open({ path, mime: file.type })
  return opened ? 'opened' : 'no-viewer'
}
