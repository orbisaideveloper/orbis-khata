import { Download, Printer } from 'lucide-react'
import { downloadDailyLedgerCsv, personHistoryExport, settlementExport } from './settlement-export'
import { Fragment, useState } from 'react'
import type { Language } from '../i18n'
import { displayAmount, label, locale } from './copy'
import { householdView, occurrenceId, recurringAnchorDay } from './household'
import { loanDirection, type BillType, type Command, type Entry, type OpeningDueKind } from './journal'

export type HouseholdFlow =
  | { kind: 'person' }
  | { kind: 'billSeries' }
  | { kind: 'bill'; correctionOf?: string }
  | { kind: 'borrow' | 'lend'; personId: string; correctionOf?: string }
  | { kind: OpeningDueKind; personId: string; correctionOf?: string }
  | { kind: 'loanRepay' | 'billPay'; obligationId: string; correctionOf?: string }
  | { kind: 'billOccurrence'; seriesId: string }

type Action = HouseholdFlow | { kind: 'reversal'; originalId: string; offWallet?: boolean }
type Props = Readonly<{ entries: readonly Entry[]; day: string; language: Language; onAction(flow: Action): void; screen: 'people' | 'bills'; openingBalances?: boolean; group?: BillGroup; onGroup: (group?: BillGroup) => void }>

const hasCorrection = (history: readonly Command[], id: string) =>
  history.some(row => 'correctionOf' in row && row.correctionOf === id)

function PaymentHistory({ history, id, mayCorrect, language, onAction }: Readonly<{
  history: readonly Command[]; id: string; mayCorrect: boolean; language: Language; onAction(flow: Action): void
}>) {
  const [query, setQuery] = useState('')
  const [from, setFrom] = useState('')
  const [through, setThrough] = useState('')
  const payments = history.filter(row => (row.kind === 'loanRepay' || row.kind === 'billPay') && row.obligationId === id)
  const paymentIds = new Set(payments.map(row => row.id))
  const reversals = history.filter(row => row.kind === 'reversal' && paymentIds.has(row.originalId))
  const reversed = new Set(reversals.flatMap(row => row.kind === 'reversal' ? [row.originalId] : []))
  if (!payments.length) return null
  const needle = query.trim().toLocaleLowerCase(locale[language])
  const visible = [...payments, ...reversals].filter(row => (!from || row.date >= from) && (!through || row.date <= through) &&
    [row.note, row.date, row.id, label(language, row.kind)].join(' ').toLocaleLowerCase(locale[language]).includes(needle))
    .sort((a, b) => b.date.localeCompare(a.date))
  return <>
    <div className="daily-ledger-filters daily-ledger-controls">
      <label>{label(language, 'search')}<input type="search" value={query} onChange={event => setQuery(event.currentTarget.value)}/></label>
      <label>{label(language, 'periodFrom')}<input type="date" value={from} max={through || undefined}
        onChange={event => setFrom(event.currentTarget.value)}/></label>
      <label>{label(language, 'periodThrough')}<input type="date" value={through} min={from || undefined}
        onChange={event => setThrough(event.currentTarget.value)}/></label>
    </div>
    <button type="button" disabled={!visible.length} onClick={() => downloadDailyLedgerCsv(settlementExport(visible, id))}>
      {label(language, 'exportSettlements')}
    </button>
    {!visible.length && <p>{label(language, 'empty')}</p>}
    <ul className="daily-history">{visible.map(row =>
    <li key={row.id}>
      <span>{label(language, row.kind === 'reversal' ? 'reversed' : row.kind)} · <time dateTime={row.date}>{row.date}</time>
        {'amountMinor' in row && <> · {displayAmount(BigInt(row.amountMinor), language)}</>}
        {row.note && <small className="daily-home-recent-note">{row.note}</small>}
      </span>
      {row.kind !== 'reversal' && !reversed.has(row.id) &&
        <button type="button" onClick={() => onAction({ kind: 'reversal', originalId: row.id })}>{label(language, 'reversal')}</button>}
      {mayCorrect && (row.kind === 'loanRepay' || row.kind === 'billPay') && reversed.has(row.id) &&
        !hasCorrection(history, row.id) && <button type="button" onClick={() =>
          onAction({ kind: row.kind, obligationId: id, correctionOf: row.id })}>{label(language, 'correctEntry')}</button>}
    </li>)}</ul>
  </>
}

const billGroups = {
  electricity: ['electricity'],
  mobileRecharge: ['mobileRecharge'],
  internet: ['internet'],
  gasWater: ['gas', 'water'],
  rentEmi: ['rent', 'emi'],
  schoolOther: ['school', 'other'],
} as const satisfies Record<string, readonly BillType[]>

export type BillGroup = keyof typeof billGroups

function BillListRow({ title, total, paid, language, onOpen, nested = false }: Readonly<{
  title: string; total: bigint; paid: bigint; language: Language; onOpen: () => void; nested?: boolean
}>) {
  return <button type="button" className={nested ? 'daily-bill-row daily-bill-row-nested' : 'daily-bill-row'}
    onClick={onOpen} aria-label={title}>
    <span>{title}</span>
    <span>{total > 0n && <progress className="daily-bill-progress" max={Number(total)} value={Number(paid)}
      aria-label={title + ' · ' + label(language, 'paid')}/>}</span>
    <strong>{displayAmount(total - paid, language)}</strong>
  </button>
}

function OpeningDueButtons({ personId, language, onAction }: Readonly<{
  personId: string; language: Language; onAction(flow: Action): void
}>) {
  return (['openingReceivable', 'openingPayable'] as const).map(kind =>
    <button type="button" key={kind} onClick={() => onAction({ kind, personId })}>{label(language, kind)}</button>)
}

function PeopleRows({ persons, loans, language, onSelect }: Readonly<{
  persons: readonly Extract<Command, { kind: 'person' }>[]
  loans: ReturnType<typeof householdView>['loans']
  language: Language
  onSelect: (personId: string) => void
}>) {
  const [query, setQuery] = useState('')
  const needle = query.trim().toLocaleLowerCase(locale[language])
  const matches = persons.filter(person => person.name.toLocaleLowerCase(locale[language]).includes(needle))
  const balances = new Map<string, { lend: bigint; borrow: bigint }>()
  for (const { command, paid, reversed } of loans) {
    if (reversed) continue
    const amount = balances.get(command.personId) ?? { lend: 0n, borrow: 0n }
    amount[loanDirection(command.kind)] += BigInt(command.amountMinor) - paid
    balances.set(command.personId, amount)
  }
  return <div className="daily-party-list">
    <label>{label(language, 'search')}<input type="search" value={query} onChange={event => setQuery(event.currentTarget.value)}/></label>
    {!matches.length && <p>{label(language, 'empty')}</p>}
    {matches.map(person => <button key={person.id} type="button" className="daily-party-row" onClick={() => onSelect(person.id)}>
      <strong>{person.name}</strong>
      <span><small>{label(language, 'receivable')}</small>{displayAmount(balances.get(person.id)?.lend ?? 0n, language)}</span>
      <span><small>{label(language, 'payable')}</small>{displayAmount(balances.get(person.id)?.borrow ?? 0n, language)}</span>
      <span aria-hidden="true">›</span>
    </button>)}
  </div>
}

export function HouseholdPanel({ entries, day, language, onAction, screen, group, onGroup, openingBalances }: Props) {
  const t = (key: Parameters<typeof label>[1]) => label(language, key)
  const amount = (value: bigint) => displayAmount(value, language)
  const [month, setMonth] = useState(day.slice(0, 7))
  const [selectedBill, setSelectedBill] = useState<string>()
  const [selectedPerson, setSelectedPerson] = useState<string>()
  const [statementOpen, setStatementOpen] = useState(false)
  const [personFrom, setPersonFrom] = useState('')
  const [personThrough, setPersonThrough] = useState('')
  const openGroup = (key?: BillGroup, id?: string) => {
    setSelectedBill(id)
    onGroup(key)
  }
  const { history, billRows, loans } = householdView(entries, day)
  const dates = new Intl.DateTimeFormat(locale[language], { dateStyle: 'medium', timeZone: 'UTC' })
  const persons = history.filter(row => row.kind === 'person')
  const series = history.filter(row => row.kind === 'billSeries')
  const issued = new Set(history.flatMap(row => row.kind === 'billOccurrence' ? [occurrenceId(row.seriesId, row.date)] : []))
  const monthBills = billRows.filter(row => row.dueDate.startsWith(month))
  const groupTypes: readonly BillType[] = group ? billGroups[group] : []
  const currentBills = monthBills.filter(row => !row.reversed)
  const totalBilled = currentBills.reduce((sum, row) => sum + BigInt(row.amountMinor), 0n)
  const totalPaid = currentBills.reduce((sum, row) => sum + row.paid, 0n)
  const activeBills = monthBills.filter(row => groupTypes.includes(row.billType) && (!selectedBill || row.command.id === selectedBill))
  if (screen === 'people') return <section className="daily-panel">
      <h1>{t('people')}</h1>
      {!selectedPerson && <div className="daily-people-balances">{(['lend', 'borrow'] as const).map(kind => <div className="daily-glass daily-people-summary" key={kind}>
        <span>{t(kind === 'lend' ? 'receivable' : 'payable')}</span>
        <strong>{amount(loans.reduce((sum, row) => !row.reversed && loanDirection(row.command.kind) === kind
          ? sum + BigInt(row.command.amountMinor) - row.paid : sum, 0n))}</strong>
      </div>)}</div>}
      <button type="button" onClick={() => onAction({ kind: 'person' })}>{t('person')}</button>
      {!selectedPerson && <PeopleRows persons={persons} loans={loans} language={language} onSelect={personId => { setStatementOpen(false); setPersonFrom(''); setPersonThrough(''); setSelectedPerson(personId) }}/>}
      {selectedPerson && <button type="button" onClick={() => setSelectedPerson(undefined)}>{t('peopleTab')}</button>}
      {persons.filter(person => person.id === selectedPerson).map(person => {
        const rows = loans.filter(row => row.command.personId === person.id)
        const visibleRows = rows.filter(({ command }) => (!personFrom || command.date >= personFrom) &&
          (!personThrough || command.date <= personThrough))
        const statementRows = visibleRows.filter(row => !row.reversed)
        const outstanding = (kind: 'borrow' | 'lend') => rows.reduce((sum, row) =>
          !row.reversed && loanDirection(row.command.kind) === kind ? sum + BigInt(row.command.amountMinor) - row.paid : sum, 0n)
        return <section key={person.id} className="daily-household-record daily-print-person">
          <div className="daily-person-heading">
            <h3>{person.name}</h3>
            <div className="daily-person-tools daily-print-hide">
              <button type="button" disabled={!rows.length} aria-label={t('exportPersonHistory')} title={t('exportPersonHistory')}
                onClick={() => downloadDailyLedgerCsv(personHistoryExport(history, person.id))}>
                <Download size={20} aria-hidden="true"/>
              </button>
              <button type="button" disabled={!rows.length} aria-label={t('statementPeriod')} title={t('printPersonHistory')} aria-expanded={statementOpen}
                onClick={() => setStatementOpen(open => !open)}>
                <Printer size={20} aria-hidden="true"/>
              </button>
            </div>
          </div>
          {person.phone && <p>{t('personPhone')} · {person.phone}</p>}
          {person.address && <p>{t('personAddress')} · {person.address}</p>}
          {person.note && <p>{person.note}</p>}
          <div className="daily-people-balances">
            <div className="daily-glass daily-people-summary"><span>{t('receivable')}</span><strong>{amount(outstanding('lend'))}</strong></div>
            <div className="daily-glass daily-people-summary"><span>{t('payable')}</span><strong>{amount(outstanding('borrow'))}</strong></div>
          </div>
          {statementOpen && <div className="daily-ledger-filters daily-ledger-controls daily-print-hide">
            <label>{t('periodFrom')}<input type="date" value={personFrom} max={personThrough || undefined}
              onChange={event => setPersonFrom(event.currentTarget.value)}/></label>
            <label>{t('periodThrough')}<input type="date" value={personThrough} min={personFrom || undefined}
              onChange={event => setPersonThrough(event.currentTarget.value)}/></label>
            <button type="button" disabled={!statementRows.length} onClick={() => window.print()}>{t('printPersonHistory')}</button>
          </div>}
          <div className="daily-person-entry-actions daily-print-hide">
            <button type="button" onClick={() => onAction({ kind: 'lend', personId: person.id })}>{t('lend')}</button>
            <button type="button" onClick={() => onAction({ kind: 'borrow', personId: person.id })}>{t('borrow')}</button>
            {openingBalances && <OpeningDueButtons personId={person.id} language={language} onAction={onAction}/>}
          </div>
          <p className="daily-person-print-range" aria-label={t('statementPeriod')}>{t('statementPeriod')} · {personFrom || '—'} — {personThrough || day}</p>
          <table className="daily-person-print-table" aria-label={t('printPersonHistory')}>
            <thead><tr><th>{t('showDate')}</th><th>{t('loanAction')}</th><th>{t('principal')}</th><th>{t('outstanding')}</th></tr></thead>
            <tbody>{statementRows.map(({ command, paid }) => <tr key={command.id}>
              <td>{command.date}</td><td>{t(command.kind)}{command.note ? ' · ' + command.note : ''}</td>
              <td>{amount(BigInt(command.amountMinor))}</td><td>{amount(BigInt(command.amountMinor) - paid)}</td>
            </tr>)}</tbody>
          </table>
          {rows.map(({ command, paid, reversed }) =>
            <section key={command.id} className="daily-household-record daily-person-interactive-row">
            <strong>{t(command.kind)} · <time dateTime={command.date}>{dates.format(new Date(command.date))}</time></strong>
            {command.note && <p>{command.note}</p>}
            <p>{t('principal')} · {amount(BigInt(command.amountMinor))} · {reversed ? t('reversed') :
              t('outstanding') + ' · ' + amount(BigInt(command.amountMinor) - paid)}</p>
            {!reversed && <div className="daily-actions">
              {paid < BigInt(command.amountMinor) &&
                <button type="button" onClick={() => onAction({ kind: 'loanRepay', obligationId: command.id })}>{t('loanRepay')}</button>}
              {paid === 0n && <button type="button" onClick={() => onAction({ kind: 'reversal', originalId: command.id })}>{t('reversal')}</button>}
            </div>}
            {reversed && !hasCorrection(history, command.id) && <button type="button" onClick={() =>
              onAction({ kind: command.kind, personId: command.personId, correctionOf: command.id })}>{t('correctEntry')}</button>}
            <PaymentHistory mayCorrect={!reversed && paid < BigInt(command.amountMinor)} history={history} id={command.id} language={language} onAction={onAction} />
          </section>)}
        </section>
      })}
    </section>
  return <section className="daily-panel">
      <h1>{t('bills')}</h1>
      <div className="daily-actions">
        <button type="button" onClick={() => onAction({ kind: 'bill' })}>{t('bill')}</button>
        <button type="button" onClick={() => onAction({ kind: 'billSeries' })}>{t('billSeries')}</button>
      </div>
      {series.map(row => <div key={row.id} className="daily-household-record">
        <p>{t(row.billType)} · {amount(BigInt(row.amountMinor))}{row.note && ' · ' + row.note}</p>
        <p>{t('monthlyAnchor')} · {new Intl.NumberFormat(locale[language]).format(recurringAnchorDay(row))}</p>
        {!issued.has(occurrenceId(row.id, day)) &&
          <button type="button" onClick={() => onAction({ kind: 'billOccurrence', seriesId: row.id })}>{t('billOccurrence')}</button>}
      </div>)}
      <label>{t('billingMonth')}<input type="month" value={month} onChange={event => setMonth(event.target.value)} /></label>
      {!group && <details className="daily-glass daily-bills-summary">
        <summary><span>{t('monthlyBills')}</span><strong>{amount(totalBilled)}</strong></summary>
        <p>{t('paid')} · {amount(totalPaid)} · {t('outstanding')} · {amount(totalBilled - totalPaid)}</p>
        {totalBilled > 0n && <progress className="daily-bill-progress" max={Number(totalBilled)} value={Number(totalPaid)} aria-label={t('paid')}/>}
      </details>}
      {group ? <div className="daily-section-heading">
        <h2>{t(group)}</h2>
        <button type="button" onClick={() => openGroup()}>{t('allBillTypes')}</button>
      </div> : <div className="daily-bill-table">
        {(Object.keys(billGroups) as BillGroup[]).map(key => {
          const types: readonly BillType[] = billGroups[key]
          const rows = monthBills.filter(row => types.includes(row.billType))
          const current = rows.filter(row => !row.reversed)
          const total = current.reduce((sum, row) => sum + BigInt(row.amountMinor), 0n)
          const paid = current.reduce((sum, row) => sum + row.paid, 0n)
          return <Fragment key={key}>
            <BillListRow title={t(key)} total={total} paid={paid} language={language} onOpen={() => openGroup(key)}/>
            {current.map(row => <BillListRow key={row.command.id} nested
              title={row.reference || dates.format(new Date(row.dueDate))} total={BigInt(row.amountMinor)} paid={row.paid}
              language={language} onOpen={() => openGroup(key, row.command.id)}/>)}
          </Fragment>
        })}
      </div>}
      {group && !activeBills.length && <p>{t('noBills')}</p>}
      {activeBills.map(({ command, billType, dueDate, amountMinor, paid, reversed, reference }) => {
        const total = BigInt(amountMinor)
        let status: 'reversed' | 'paid' | 'partiallyPaid' | 'unpaid' = 'unpaid'
        if (reversed) status = 'reversed'
        else if (paid === total) status = 'paid'
        else if (paid > 0n) status = 'partiallyPaid'
        const reversedPayments = new Set(history.flatMap(row => row.kind === 'reversal' ? [row.originalId] : []))
        const activePayments = history.flatMap(row => row.kind === 'billPay' && row.obligationId === command.id && !reversedPayments.has(row.id) ? [row] : [])
        const printable = selectedBill === command.id && !reversed
        return <section key={command.id} className={printable ? 'daily-household-record daily-print-bill' : 'daily-household-record'}>
          <h3>{t(billType)} · {amount(total)}</h3>
          <p>{t('dueDate')} · <time dateTime={dueDate}>{dates.format(new Date(dueDate))}</time></p>
          {!reversed && paid < total && dueDate <= day && <p>{t(dueDate === day ? 'dueToday' : 'overdue')}</p>}
          {reference && <p>{reference}</p>}
          {!reversed && <progress className="daily-bill-progress" max={Number(total)} value={Number(paid)}
            aria-label={t(billType) + ' · ' + t('paid')}/>}
          {!reversed && <p>{t('paid')} · {amount(paid)} / {amount(total)}</p>}
          <p>{t(status)}{!reversed && ' · ' + t('outstanding') + ' · ' + amount(total - paid)}</p>
          {printable && <button type="button" className="daily-print-hide" onClick={() => window.print()}>{t('printBillStatement')}</button>}
          {printable && <table className="daily-bill-print-payments" aria-label={t('billPayments')}>
            <thead><tr><th>{t('showDate')}</th><th>{t('paid')}</th></tr></thead>
            <tbody>{activePayments.map(payment => <tr key={payment.id}>
              <td>{payment.date}</td><td>{displayAmount(BigInt(payment.amountMinor), language)}</td>
            </tr>)}</tbody>
          </table>}
          {!reversed && <div className="daily-actions">
            {paid < total && <button type="button" onClick={() => onAction({ kind: 'billPay', obligationId: command.id })}>{t('billPay')}</button>}
            {paid === 0n && <button type="button" onClick={() => onAction({ kind: 'reversal', originalId: command.id, offWallet: true })}>{t('reversal')}</button>}
          </div>}
          {reversed && command.kind === 'bill' && !hasCorrection(history, command.id) &&
            <button type="button" onClick={() => onAction({ kind: 'bill', correctionOf: command.id })}>{t('correctEntry')}</button>}
          <PaymentHistory mayCorrect={!reversed && paid < total} history={history} id={command.id} language={language} onAction={onAction} />
        </section>
      })}
    </section>
}
