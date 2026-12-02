import { Download, Printer, Share2 } from 'lucide-react'
import { useRef, useState } from 'react'
import type { Language } from '../i18n'
import { label } from './copy'

export function PersonStatementActions({ language, name, from, through, rows }: Readonly<{
  language: Language
  name: string
  from: string
  through: string
  rows: readonly { id: string; cells: string[] }[]
}>) {
  const busyRef = useRef(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const t = (key: Parameters<typeof label>[1]) => label(language, key)
  const headings = [t('showDate'), t('loanAction'), t('principal'), t('outstanding')]

  async function save(kind: 'pdf' | 'share') {
    if (busyRef.current || !rows.length) return
    busyRef.current = true
    setBusy(true)
    setFailed(false)
    try {
      const { exportLedger } = await import('../accounting/ledger-export')
      await exportLedger({ name, from: from || '—', to: through, headings, rows: rows.map(row => row.cells), totals: [] }, kind)
    } catch {
      setFailed(true)
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  return <>
    <table className="daily-person-print-table" aria-label={t('printPersonHistory')}>
      <thead><tr>{headings.map(heading => <th key={heading} scope="col">{heading}</th>)}</tr></thead>
      <tbody>{rows.map(({ id, cells: [date, description, principal, outstanding] }) => <tr key={id}>
        <td>{date}</td><td>{description}</td><td>{principal}</td><td>{outstanding}</td>
      </tr>)}</tbody>
    </table>
    <footer className="daily-statement-actions daily-print-hide" aria-busy={busy}>
      <button type="button" disabled={!rows.length || busy} onClick={() => { void save('share') }}>
        <Share2 size={16} aria-hidden="true"/> {t('statementShare')}
      </button>
      <button type="button" disabled={!rows.length} onClick={() => window.print()}>
        <Printer size={16} aria-hidden="true"/> {t('statementPrint')}
      </button>
      <button type="button" disabled={!rows.length || busy} onClick={() => { void save('pdf') }}>
        <Download size={16} aria-hidden="true"/> {t('statementPdf')}
      </button>
      {failed && <p role="alert">{t('statementError')}</p>}
    </footer>
  </>
}
