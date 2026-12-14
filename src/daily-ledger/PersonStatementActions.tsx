import { TransactionPages } from './TransactionPages'
import { Download, Pencil, Printer, Share2, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { reservePdfWindow } from '../native/open-document'
import { inLanguage } from '../localize'
import type { Language } from '../i18n'
import { displayAmount, label } from './copy'
import type { Command, Entry } from './journal'
import { effectiveLedgerEntries, ledgerRows } from './ledger-rows'

function statementRows(entries: readonly Entry[], through: string, loanIds: readonly string[]) {
  const eligible = effectiveLedgerEntries(entries).filter(({ command }) => command.date <= through)
  const ids = new Set(loanIds)
  for (const { command } of eligible) {
    if (command.kind === 'loanRepay' && ids.has(command.obligationId)) ids.add(command.id)
  }
  const relevant = eligible.filter(({ command }) => ids.has(command.id))
  const byId = new Map(relevant.map(entry => [entry.command.id, entry]))
  let balance = 0n
  return ledgerRows(relevant).map(({ command, credit, debit }) => {
    for (const posting of byId.get(command.id)?.postings ?? []) {
      if (posting.account === 'receivable' || posting.account === 'payable') balance += BigInt(posting.delta)
    }
    return { command, credit, debit, balance }
  })
}

function shortDate(date: string, language: Language) {
  const value = date.slice(8, 10) + '/' + date.slice(5, 7) + '/' + date.slice(2, 4)
  return language === 'bn' ? value.replace(/\d/gu, digit => '০১২৩৪৫৬৭৮৯'[Number(digit)]) : value
}

function movement(value: bigint, amount: (value: bigint) => string) {
  return value ? amount(value) : '—'
}

function statementDocument(name: string, through: string, language: Language, rows: ReturnType<typeof statementRows>) {
  const t = (key: Parameters<typeof label>[1]) => label(language, key)
  const amount = (value: bigint) => displayAmount(value, language, 'document')
  const last = rows.at(-1)
  return {
    name, from: rows[0].command.date, to: through, layout: 'party-statement' as const,
    headings: [t('date'), t('descriptionColumn'), t('personReceivedColumn'), t('personPaidColumn'), t('runningColumn')],
    rows: rows.map(({ command, credit, debit, balance }) => [
      command.date,
      [t(command.kind), 'wallet' in command ? t(command.wallet) : '', command.note].filter(Boolean).join(' · '),
      movement(credit, amount), movement(debit, amount), amount(balance),
    ]),
    totals: [
      t('personReceivedColumn') + ': ' + amount(rows.reduce((sum, row) => sum + row.credit, 0n)),
      t('personPaidColumn') + ': ' + amount(rows.reduce((sum, row) => sum + row.debit, 0n)),
      t('closingColumn') + ': ' + amount(last?.balance ?? 0n),
      t('personBalanceHint'),
    ],
  }
}

export function PersonStatementActions({ language, name, through, entries, loanIds, onEdit, onDelete, readStatementIssuer }: Readonly<{
  language: Language
  name: string
  through: string
  entries: readonly Entry[]
  loanIds: readonly string[]
  readStatementIssuer?: (signal: AbortSignal) => Promise<string | undefined>
  onEdit?: (command: Command) => void
  onDelete?: (command: Command) => void
}>) {
  const busyRef = useRef(false)
  const exportOperation = useRef<AbortController | null>(null)
  useEffect(() => () => exportOperation.current?.abort(), [])
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [noViewer, setNoViewer] = useState(false)
  const t = (key: Parameters<typeof label>[1]) => label(language, key)
  const headings = [t('date'), t('account'), t('personReceivedColumn'), t('personPaidColumn')]
  const rows = statementRows(entries, through, loanIds)
  const amount = (value: bigint) => displayAmount(value, language)
  const reversed = new Set(entries.flatMap(({ command }) => command.kind === 'reversal' ? [command.originalId] : []))
  const settled = new Set(entries.flatMap(({ command }) => command.kind === 'loanRepay' && !reversed.has(command.id) ? [command.obligationId] : []))
  const corrected = new Set(entries.flatMap(({ command }) => 'correctionOf' in command && command.correctionOf ? [command.correctionOf] : []))
  const showActions = Boolean(onEdit || onDelete)

  async function save(kind: 'pdf' | 'share' | 'print') {
    if (busyRef.current || !rows.length) return
    busyRef.current = true
    setBusy(true)
    setFailed(false)
    setNoViewer(false)
    const operation = new AbortController()
    exportOperation.current = operation
    let target: Window | null = null
    try {
      if (kind === 'pdf') target = reservePdfWindow()
      const { exportLedger } = await import('../accounting/ledger-export')
      const data = { ...statementDocument(name, through, language, rows), numberedA4: true }
      const issuer = await readStatementIssuer?.(operation.signal)
      operation.signal.throwIfAborted()
      const pdfTarget = kind === 'pdf' ? [target] as const : [] as const
      const status = readStatementIssuer
        ? await exportLedger({ ...data, statementHeading: {
            issuer: issuer || inLanguage(language, 'অ্যাকাউন্টের নাম পাওয়া যায়নি', 'अकाउंट का नाम उपलब्ध नहीं', 'Account name unavailable'),
            partyLabel: inLanguage(language, 'পার্টির স্টেটমেন্ট', 'पार्टी का विवरण', 'Party statement'),
          } }, kind, target, operation.signal)
        : await exportLedger(data, kind, ...pdfTarget)
      setNoViewer(status === 'no-viewer')
    } catch {
      target?.close()
      if (!operation.signal.aborted) setFailed(true)
    } finally {
      busyRef.current = false
      if (!operation.signal.aborted) setBusy(false)
    }
  }

  return <>
    {rows.length > 0 && <div className="daily-statement-summary">
      <small className="daily-party-statement-period"><time dateTime={rows[0].command.date}>{shortDate(rows[0].command.date, language)}</time> – <time dateTime={through}>{shortDate(through, language)}</time></small>
      <p>{t('closingColumn')} <strong>{amount(rows.at(-1)?.balance ?? 0n)}</strong></p>
    </div>}
    <TransactionPages key={name+through} language={language} rows={rows.toReversed()}>{shown => <section className="daily-person-table-wrap" aria-label={t('printPersonHistory')}>
      <table className="daily-person-print-table daily-party-statement-table" aria-label={t('printPersonHistory')}>
        <thead><tr>{headings.map(heading => <th key={heading} scope="col">{heading}</th>)}{showActions && <th scope="col" className="daily-print-hide"><span className="daily-party-row-caption">{t('editColumn')} / {t('deleteEntry')}</span></th>}</tr></thead>
        <tbody>{shown.map(({ command, credit, debit }) => <tr key={command.id}>
          <td><time dateTime={command.date}>{shortDate(command.date, language)}</time></td>
          <td>{'wallet' in command
            ? <>{t(command.wallet)}<span className="daily-party-row-caption"> {t(command.kind)}</span></>
            : t(command.kind)}</td>
          <td>{movement(credit, amount)}</td><td>{movement(debit, amount)}</td>
          {showActions && <td className="daily-print-hide">
            <div className="daily-party-row-controls">
              {onEdit && <button type="button" aria-label={t('editColumn')} title={t('editColumn')} disabled={settled.has(command.id) || corrected.has(command.id)} onClick={() => onEdit(command)}><Pencil size={15} aria-hidden="true"/></button>}
              {onDelete && <button type="button" aria-label={t('deleteEntry')} title={t('deleteEntry')} disabled={settled.has(command.id) || corrected.has(command.id)} onClick={() => onDelete(command)}><Trash2 size={15} aria-hidden="true"/></button>}
            </div>
          </td>}
        </tr>)}</tbody>
      </table>
    </section>}</TransactionPages>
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
        disabled={!rows.length || busy} onClick={() => { void save('print') }}>
        <Printer size={18} aria-hidden="true"/>
      </button>
      {noViewer && <p role="alert">{inLanguage(language, 'PDF খোলার অ্যাপ নেই। শেয়ার বেছে নিন।', 'PDF खोलने वाला ऐप नहीं है। शेयर चुनें।', 'No compatible PDF viewer. Choose Share.')}</p>}
      {failed && <p role="alert">{t('statementError')}</p>}
    </footer>
  </>
}
