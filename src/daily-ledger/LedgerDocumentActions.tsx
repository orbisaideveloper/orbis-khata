import { Download, Printer, Share2 } from 'lucide-react'
import { useRef, useState } from 'react'
import type { LedgerExport } from '../accounting/ledger-export'
import { inLanguage } from '../localize'
import type { Language } from '../i18n'
import { label, type LedgerKey } from './copy'

export function LedgerDocumentActions({ language, document, empty = false, downloadLabel = 'downloadStatement', printLabel = 'statementPrint' }: Readonly<{
  language: Language
  document: () => LedgerExport
  empty?: boolean
  downloadLabel?: LedgerKey
  printLabel?: LedgerKey
}>) {
  const locked = useRef(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [noViewer, setNoViewer] = useState(false)
  async function save(kind: 'xlsx' | 'share' | 'print') {
    if (locked.current || empty) return
    locked.current = true
    setBusy(true)
    setFailed(false)
    setNoViewer(false)
    try {
      const data = document()
      const { exportLedger } = await import('../accounting/ledger-export')
      const status = await exportLedger(data, kind)
      setNoViewer(status === 'no-viewer')
    } catch { setFailed(true) }
    finally { locked.current = false; setBusy(false) }
  }
  return <footer className="daily-statement-actions daily-print-hide daily-ledger-controls" aria-busy={busy}>
    <button type="button" disabled={empty || busy} aria-label={label(language, downloadLabel)}
      title={label(language, downloadLabel)} onClick={() => { void save('xlsx') }}><Download size={18} aria-hidden="true"/></button>
    <button type="button" disabled={empty || busy} aria-label={label(language, 'statementShare')}
      title={label(language, 'statementShare')} onClick={() => { void save('share') }}><Share2 size={18} aria-hidden="true"/></button>
    <button type="button" aria-label={label(language, printLabel)} title={label(language, printLabel)}
      disabled={empty || busy} onClick={() => { void save('print') }}><Printer size={18} aria-hidden="true"/></button>
    {noViewer && <p role="alert">{inLanguage(language, 'স্প্রেডশিট খোলার অ্যাপ ইনস্টল করে আবার চেষ্টা করুন।', 'स्प्रेडशीट ऐप इंस्टॉल करके फिर से कोशिश करें।', 'Install a spreadsheet app and retry.')}</p>}
    {failed && <p role="alert">{label(language, 'statementError')}</p>}
  </footer>
}
