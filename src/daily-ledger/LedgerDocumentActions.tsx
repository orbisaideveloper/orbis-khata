import { Download, Printer, Share2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { reservePdfWindow } from '../native/open-document'
import type { LedgerExport } from '../accounting/ledger-export'
import { inLanguage } from '../localize'
import type { Language } from '../i18n'
import { label, type LedgerKey } from './copy'

export function LedgerDocumentActions({ language, document, empty = false, downloadLabel, format = 'xlsx', downloadOnly = false, printLabel = 'statementPrint' }: Readonly<{
  language: Language
  document: () => LedgerExport
  empty?: boolean
  format?: 'pdf' | 'xlsx'
  downloadLabel?: LedgerKey
  printLabel?: LedgerKey
  downloadOnly?: boolean
}>) {
  const locked = useRef(false)
  const operation = useRef<AbortController | null>(null)
  const download = downloadLabel ?? (format === 'pdf' ? 'statementPdf' : 'downloadStatement')
  useEffect(() => () => operation.current?.abort(), [])
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [noViewer, setNoViewer] = useState(false)
  async function save(kind: 'pdf' | 'xlsx' | 'share' | 'print') {
    if (locked.current || empty) return
    locked.current = true
    setBusy(true)
    setFailed(false)
    setNoViewer(false)
    const controller = new AbortController()
    operation.current = controller
    let target: Window | null | undefined
    try {
      if (kind === 'pdf') target = reservePdfWindow()
      const data = { ...document(), numberedA4: true }
      const { exportLedger } = await import('../accounting/ledger-export')
      const status = format === 'pdf'
        ? await exportLedger(data, kind, target, controller.signal)
        : await exportLedger(data, kind)
      if (!controller.signal.aborted) setNoViewer(status === 'no-viewer')
    } catch {
      target?.close()
      if (!controller.signal.aborted) setFailed(true)
    }
    finally { locked.current = false; if (!controller.signal.aborted) setBusy(false) }
  }
  return <footer className="daily-statement-actions daily-print-hide daily-ledger-controls" aria-busy={busy}>
    <button type="button" disabled={empty || busy} aria-label={label(language, download)}
      title={label(language, download)} onClick={() => { void save(format) }}><Download size={18} aria-hidden="true"/></button>
    {!downloadOnly && <><button type="button" disabled={empty || busy} aria-label={label(language, 'statementShare')}
      title={label(language, 'statementShare')} onClick={() => { void save('share') }}><Share2 size={18} aria-hidden="true"/></button>
    <button type="button" aria-label={label(language, printLabel)} title={label(language, printLabel)}
      disabled={empty || busy} onClick={() => { void save('print') }}><Printer size={18} aria-hidden="true"/></button></>}
    {noViewer && <p role="alert">{format === 'pdf'
      ? inLanguage(language, 'PDF খোলার অ্যাপ নেই। শেয়ার বেছে নিন।', 'PDF खोलने वाला ऐप नहीं है। शेयर चुनें।', 'No compatible PDF viewer. Choose Share.')
      : inLanguage(language, 'স্প্রেডশিট খোলার অ্যাপ ইনস্টল করে আবার চেষ্টা করুন।', 'स्प्रेडशीट ऐप इंस्टॉल करके फिर से कोशिश करें।', 'Install a spreadsheet app and retry.')}</p>}
    {failed && <p role="alert">{label(language, 'statementError')}</p>}
  </footer>
}
