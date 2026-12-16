import type { Language } from '../i18n'
import type { BudgetCategoryScope } from './budget'
import { displayAmount, label, locale } from './copy'
import { summarizeDailyIncome, type Entry } from './journal'
import { TransactionPages } from './TransactionPages'
import { LedgerDocumentActions } from './LedgerDocumentActions'
import { effectiveLedgerEntries, ledgerHistoryReferences, ledgerPeriod, ledgerRows } from './ledger-rows'

function statementDate(day: string, language: Language) {
  const parts = new Intl.DateTimeFormat(locale[language], {
    day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC',
  }).formatToParts(new Date(day + 'T00:00:00Z'))
  return ['day', 'month', 'year'].map(type => parts.find(part => part.type === type)?.value).join('/')
}

export function TodayStatement({ entries, day, language, onReceive, onPay, onHistory, categoryScope }: Readonly<{
  entries: readonly Entry[]
  day: string
  language: Language
  onReceive: () => void
  onPay: () => void
  onHistory: () => void
  categoryScope: BudgetCategoryScope
}>) {
  const date = statementDate(day, language)
  const title = label(language, 'todayStatement')
  const received = label(language, 'r3Received')
  const paid = label(language, 'r3Paid')
  const opening = label(language, 'opening')
  const closing = label(language, 'closingColumn')
  const income = label(language, 'totalIncome')
  const expense = label(language, 'totalExpense')
  const dailyTotal = label(language, 'todayTotal')
  const name = label(language, 'statementName')
  const money = (value: bigint) => displayAmount(value, language)
  const docMoney = (value: bigint) => displayAmount(value, language, 'document')
  const references = ledgerHistoryReferences(entries)
  const effective = effectiveLedgerEntries(entries)
  const period = ledgerPeriod(ledgerRows(effective), day, day)
  const earnings = summarizeDailyIncome(effective, day).day
  const summary = [
    [opening, period.opening], [label(language, 'creditColumn'), period.credit],
    [label(language, 'debitColumn'), period.debit], [closing, period.closing],
    [income, earnings.income], [expense, earnings.expense],
  ] as const
  const categoryHeading = label(language, 'entryCategory')
  const headings = [label(language, 'date'), label(language, 'descriptionColumn'), name, categoryHeading, received, paid]
  const rows = period.rows.map(row => {
    const reference = references(row.command)
    const description = row.command.note.trim() || reference.reference?.trim() || label(language, row.command.kind)
    const categoryId = categoryScope.assignments.get(row.command.id)
    const assigned = categoryId ? categoryScope.catalog.get(categoryId) : undefined
    const parent = assigned?.parentId ? categoryScope.catalog.get(assigned.parentId) : undefined
    const legacy = 'categoryLabel' in row.command ? row.command.categoryLabel : undefined
    const base = reference.billType ?? reference.category
    const baseLabel = base ? label(language, base) : ''
    const category = assigned ? [parent?.name, assigned.name].filter(Boolean).join(' / ') : legacy || baseLabel
    return { ...row, description, person: reference.person ?? '', category }
  })
  const statement = () => {
    const statementSummary = [
      { label: opening, amount: docMoney(period.opening) },
      { label: label(language, 'todayTotalReceived'), amount: docMoney(period.credit) },
      { label: label(language, 'todayTotalPaid'), amount: docMoney(period.debit) },
      { label: label(language, 'todayNetTotal'), amount: docMoney(period.credit - period.debit) },
      { label: closing, amount: docMoney(period.closing) },
    ]
    return {
      name: title, from: date, to: date, layout: 'today-statement' as const,
      headings,
      rows: rows.map(row => [date, row.description, row.person, row.category,
        row.credit ? docMoney(row.credit) : '—', row.debit ? docMoney(row.debit) : '—']),
      totals: statementSummary.map(field => field.label + ': ' + field.amount),
      statementSummary,
    }
  }
  return <section className="daily-panel daily-today-statement" aria-label={title}>
    <header><h2>{title}</h2><time dateTime={day}>{date}</time></header>
    <div className="daily-today-actions daily-print-hide">
      <button type="button" onClick={onReceive}>{received}</button>
      <button type="button" onClick={onPay}>{paid}</button>
    </div>
    <dl className="daily-today-totals" aria-label={label(language, 'periodTotals')}>
      {summary.map(([caption, amount]) => <div key={caption}><dt>{caption}</dt><dd>{money(amount)}</dd></div>)}
    </dl>
    {!rows.length && <p>{label(language, 'empty')}</p>}
    <TransactionPages key={day} rows={rows.toReversed()} language={language}>{shown => <table aria-label={title}>
      <thead><tr>{headings.map((heading, i) => <th className={i === 2 || i === 3 ? 'daily-today-name-wide' : undefined}
        scope="col" key={heading}>{i === 1 ? <>
          <span className="daily-today-description">{heading}</span>
          <span className="daily-today-category-narrow">{categoryHeading}</span>
        </> : heading}</th>)}</tr></thead>
      <tbody>{shown.map(row => <tr key={row.command.id}>
        <td><time dateTime={day}>{date}</time></td>
        <td><span className="daily-today-description">{row.description}</span>
          <span className="daily-today-category-narrow">{row.category || row.person || '—'}</span>
          {row.category && row.person && <small className="daily-today-name-narrow">{row.person}</small>}</td>
        <td className="daily-today-name-wide">{row.person}</td>
        <td className="daily-today-name-wide">{row.category}</td>
        <td>{row.credit ? money(row.credit) : '—'}</td>
        <td>{row.debit ? money(row.debit) : '—'}</td>
      </tr>)}</tbody>
      <tfoot>
        <tr>
          <th scope="row" colSpan={2}>{dailyTotal}</th>
          <td className="daily-today-name-wide" colSpan={2}></td>
          <td>{money(period.credit)}</td><td>{money(period.debit)}</td>
        </tr>
        <tr>
          <th scope="row" colSpan={2}>{closing}</th>
          <td className="daily-today-name-wide" colSpan={2}></td>
          <td colSpan={2}>{money(period.closing)}</td>
        </tr>
      </tfoot>
    </table>}</TransactionPages>
    <div className="daily-today-footer daily-print-hide">
      <button type="button" onClick={onHistory}>{label(language, 'allHistory')}</button>
      <LedgerDocumentActions language={language} format="pdf" document={statement}/>
    </div>
  </section>
}
