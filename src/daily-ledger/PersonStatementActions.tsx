import { Download, Printer, Share2 } from 'lucide-react'
import { useRef, useState } from 'react'
import type { Language } from '../i18n'
import { displayAmount, label } from './copy'
import type { Entry } from './journal'
import { ledgerRows } from './ledger-rows'

function statementRows(entries: readonly Entry[], through: string, loanIds: readonly string[], language: Language) {
  const t = (key: Parameters<typeof label>[1]) => label(language, key)
  const eligible = entries.filter(({ command }) => command.date <= through)
  const ids = new Set(loanIds)
  for (const { command } of eligible) {
    if (command.kind === 'loanRepay' && ids.has(command.obligationId)) ids.add(command.id)
  }
  const relevant = eligible.filter(({ command }) =>
    ids.has(command.id) || (command.kind === 'reversal' && ids.has(command.originalId)))
  const byId = new Map(relevant.map(entry => [entry.command.id, entry]))
  const amount = (value: bigint) => displayAmount(value, language)
  let balance = 0n
  return ledgerRows(relevant).map(({ command, credit, debit }) => {
    for (const posting of byId.get(command.id)?.postings ?? []) {
      if (posting.account === 'receivable' || posting.account === 'payable') balance += BigInt(posting.delta)
    }
    return { id: command.id, cells: [
      command.date, [t(command.kind), command.note].filter(Boolean).join(' · '),
      credit ? amount(credit) : '—', debit ? amount(debit) : '—', amount(balance),
    ] }
  })
}

export function PersonStatementActions({ language, name, through, entries, loanIds }: Readonly<{
  language: Language
  name: string
  through: string
  entries: readonly Entry[]
  loanIds: readonly string[]
}>) {
  const busyRef = useRef(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const t = (key: Parameters<typeof label>[1]) => label(language, key)
  const headings = [t('date'), t('descriptionColumn'), t('personReceivedColumn'), t('personPaidColumn'), t('runningColumn')]
  const rows = statementRows(entries, through, loanIds, language)

  async function save(kind: 'pdf' | 'share') {
    if (busyRef.current || !rows.length) return
    busyRef.current = true
    setBusy(true)
    setFailed(false)
    try {
      const { exportLedger } = await import('../accounting/ledger-export')
      await exportLedger({ name, from: rows[0].cells[0], to: through, headings, rows: rows.map(row => row.cells), totals: [t('personBalanceHint')] }, kind)
    } catch {
      setFailed(true)
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  return <>
    {rows.length > 0 && <div className="daily-statement-summary">
      <small><time>{rows[0].cells[0]}</time> – <time>{through}</time></small>
      <p>{t('closingColumn')} <strong>{rows[rows.length - 1].cells[4]}</strong></p>
    </div>}
    <div className="daily-person-table-wrap" role="region" tabIndex={0} aria-label={t('printPersonHistory')}>
      <table className="daily-person-print-table" aria-label={t('printPersonHistory')}>
        <thead><tr>{headings.map(heading => <th key={heading} scope="col">{heading}</th>)}</tr></thead>
        <tbody>{rows.map(({ id, cells: [date, description, received, paid, running] }) => <tr key={id}>
          <td><time dateTime={date}>{date}</time></td><td>{description}</td>
          <td data-label={headings[2]} data-empty={received === '—'}>{received}</td>
          <td data-label={headings[3]} data-empty={paid === '—'}>{paid}</td>
          <td data-label={headings[4]}>{running}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <p className="daily-person-balance-hint">{t(rows.length ? 'personBalanceHint' : 'empty')}</p>
    <footer className="daily-statement-actions daily-print-hide" aria-busy={busy}>
      <button type="button" aria-label={t('statementShare')} title={t('statementShare')}
        disabled={!rows.length || busy} onClick={() => { void save('share') }}>
        <Share2 size={18} aria-hidden="true"/>
      </button>
      <button type="button" aria-label={t('statementPdf')} title={t('statementPdf')}
        disabled={!rows.length || busy} onClick={() => { void save('pdf') }}>
        <Download size={18} aria-hidden="true"/>
      </button>
      <button type="button" aria-label={t('statementPrint')} title={t('statementPrint')}
        disabled={!rows.length} onClick={() => window.print()}>
        <Printer size={18} aria-hidden="true"/>
      </button>
      {failed && <p role="alert">{t('statementError')}</p>}
    </footer>
  </>
}
