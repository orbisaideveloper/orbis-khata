import { ChartNoAxesColumnIncreasing, House, ReceiptText, Users, WalletCards } from 'lucide-react'
import { recurringDueDate } from './calendar'
import { useEffect, useId, useRef, useState, type SubmitEvent } from 'react'
import { today } from '../accounting/model'
import type { Language } from '../i18n'
import { budgetBreakdown, budgetTransactions, budgets } from './budget'
import { displayAmount, label, locale, type LedgerKey } from './copy'
import { householdView } from './household'
import { HouseholdPanel, type HouseholdFlow, type BillGroup } from './HouseholdPanel'
import { billTypes, categories, normalize, isCategory, parseAmount, summarize, validDate, type BillType, type Category, type Command, type Entry, type Wallet } from './journal'
import type { LedgerStore } from './ledger-store'
import './daily-ledger.css'

const ledgerTabs = {
  home: 'homeTab', budget: 'budgetTab', bills: 'billsTab', people: 'peopleTab', reports: 'reportsTab',
} as const
const tabIcons = { home: House, budget: WalletCards, bills: ReceiptText, people: Users, reports: ChartNoAxesColumnIncreasing }
type LedgerPage = keyof typeof ledgerTabs | 'history'

function LedgerNavigation({ page, language, onSelect }: Readonly<{
  page: LedgerPage; language: Language; onSelect: (page: LedgerPage) => void
}>) {
  const t = text(language)
  return <nav className="daily-tab-bar" aria-label={t('dailyNavigation')}>
    {(Object.keys(ledgerTabs) as (keyof typeof ledgerTabs)[]).map(tab => {
      const Icon = tabIcons[tab]
      return <button key={tab} type="button" aria-current={page === tab ? 'page' : undefined}
        onClick={() => onSelect(tab)}><Icon size={19} aria-hidden="true"/>{t(ledgerTabs[tab])}</button>
    })}
  </nav>
}

type Flow = { kind: 'income' | 'expense' | 'transfer' } | { kind: 'opening'; wallet: Wallet; correctionOf?: string } | { kind: 'reversal'; originalId: string; offWallet?: boolean } | { kind: 'budget'; category: Category } | HouseholdFlow
type Props = Readonly<{
  store: LedgerStore
  language: Language
  preview?: boolean
  web?: boolean
  separateBackup?: boolean
  shareMonthlyReport?(entries: readonly Entry[], asOf: string): Promise<void>
}>
const text = (language: Language) => (key: LedgerKey) => label(language, key)

function field(form: FormData, name: string) {
  const value = form.get(name)
  return typeof value === 'string' ? value : ''
}

function commandDate(kind: Flow['kind'], form: FormData, currentDay: string) {
  if (kind === 'budget') return currentDay.slice(0, 7) + '-01'
  if (kind === 'billOccurrence') return currentDay
  return field(form, 'date')
}

function makeBill(flow: Extract<Flow, { kind: 'bill' | 'billSeries' }>, form: FormData,
  common: { version: 1; id: string; date: string; note: string }, amountMinor: string): Command {
  const billType = field(form, 'billType') as BillType
  const category = form.get('category')
  if (!billTypes.includes(billType) || !isCategory(category)) throw new Error('DAILY_COMMAND_INVALID')
  let note = common.note
  if (billType === 'mobileRecharge') {
    const name = field(form, 'rechargeName').trim()
    const digits = field(form, 'rechargeLastFour')
    if (!name || !/^\d{4}$/u.test(digits)) throw new Error('DAILY_COMMAND_INVALID')
    note = name + ' · •••• ' + digits
  }
  const terms = { ...common, note, amountMinor, billType, category }
  if (flow.kind === 'billSeries') {
    const anchorDay = Number(field(form, 'dueDay'))
    return { ...terms, kind: flow.kind, dueDate: recurringDueDate(common.date.slice(0, 7), anchorDay), anchorDay }
  }
  return { ...terms, kind: flow.kind, dueDate: field(form, 'dueDate'),
    ...(flow.correctionOf && { correctionOf: flow.correctionOf }) }
}

function makeCommand(flow: Flow, wallet: Wallet, form: FormData): Command {
  const currentDay = today()
  const date = commandDate(flow.kind, form, currentDay)
  if (!validDate(date) || date > currentDay) throw new Error('DAILY_DATE_INVALID')
  const common = { version: 1 as const, id: crypto.randomUUID(), date, note: field(form, 'note') }
  if (flow.kind === 'reversal') return { ...common, kind: flow.kind, originalId: flow.originalId }
  if (flow.kind === 'billOccurrence') return { ...common, ...flow }
  if (flow.kind === 'person') return { ...common, kind: flow.kind, name: field(form, 'name') }
  const amountMinor = parseAmount(field(form, 'amount'))
  switch (flow.kind) {
    case 'budget':
    case 'opening':
      return { ...common, ...flow, amountMinor }
    case 'borrow':
    case 'lend':
    case 'billPay':
    case 'loanRepay':
      return { ...common, ...flow, amountMinor, wallet }
    case 'transfer':
      return { ...common, kind: flow.kind, from: wallet, to: wallet === 'cash' ? 'bank' : 'cash', amountMinor }
    case 'bill':
    case 'billSeries':
      return makeBill(flow, form, common, amountMinor)
    case 'income':
    case 'expense': {
      const category = field(form, 'category')
      const categoryLabel = field(form, 'categoryLabel') || field(form, 'savedCategoryLabel')
      return { ...common, kind: flow.kind, wallet, amountMinor,
        ...(isCategory(category) && { category }), ...(categoryLabel && { categoryLabel }) }
    }
  }
}

const editableErrors: Readonly<Record<string, LedgerKey>> = {
  DAILY_SETTLEMENT_LIMIT: 'settlementLimit',
  DAILY_SETTLEMENT_EXISTS: 'correctFirst',
  DAILY_CORRECTION_INVALID: 'referenceInvalid',
  DAILY_REFERENCE_INVALID: 'referenceInvalid',
  DAILY_REVERSAL_INVALID: 'referenceInvalid',
  DAILY_OCCURRENCE_EXISTS: 'alreadyRecorded',
  DAILY_OCCURRENCE_MONTH: 'recurringMonth',
  DAILY_OPENING_EXISTS: 'alreadyRecorded',
}

type BillRow = ReturnType<typeof householdView>['billRows'][number]

function BillPaymentPicker({ rows, language, billType, billId, onType, onBill }: Readonly<{
  rows: readonly BillRow[]; language: Language; billType: BillType | ''; billId: string
  onType: (type: BillType) => void; onBill: (id: string) => void
}>) {
  const t = text(language)
  const choices = rows.filter(row => row.billType === billType)
  return <>
    <label>{t('billType')}<select required value={billType} onChange={event => onType(event.target.value as BillType)}>
      <option value="" disabled>{t('chooseBill')}</option>
      {billTypes.map(type => <option key={type} value={type}>{t(type)}</option>)}
    </select></label>
    <label>{t('chooseBill')}<select required value={billId} onChange={event => onBill(event.target.value)}>
      <option value="" disabled>{choices.length ? t('chooseBill') : t('noBillsToPay')}</option>
      {choices.map(row => <option key={row.command.id} value={row.command.id}>
        {row.reference || t(row.billType)} · {row.dueDate} · {displayAmount(BigInt(row.amountMinor) - row.paid, language)}
      </option>)}
    </select></label>
  </>
}

function CustomCategoryFields({ language, categoryLabels, addCategory, onToggle }: Readonly<{
  language: Language; categoryLabels: readonly string[]; addCategory: boolean; onToggle: () => void
}>) {
  const t = text(language)
  return <div className="daily-category-fields">
    {categoryLabels.length > 0 && !addCategory && <label>{t('customCategory')}
      <select name="savedCategoryLabel" defaultValue="">
        <option value="">{t('noCategory')}</option>
        {categoryLabels.map(name => <option key={name}>{name}</option>)}
      </select>
    </label>}
    {addCategory && <label>{t('customCategory')}<input name="categoryLabel" required maxLength={80}/></label>}
    <button type="button" aria-expanded={addCategory} onClick={onToggle}>
      {t(addCategory ? 'cancel' : 'addCategory')}
    </button>
  </div>
}

function useBillPaymentSelection(flow: Flow, billRows: readonly BillRow[]) {
  const [payBill, setPayBill] = useState(flow.kind === 'billPay')
  const [billId, setBillId] = useState(flow.kind === 'billPay' ? flow.obligationId : '')
  const [billType, setBillType] = useState<BillType | ''>(
    () => billRows.find(row => row.command.id === billId)?.billType ?? '',
  )
  const activeBill = billRows.find(row => row.command.id === billId)
  const singleRecharge = payBill && activeBill?.billType === 'mobileRecharge' && activeBill.paid === 0n
  const remainder = activeBill ? BigInt(activeBill.amountMinor) - activeBill.paid : 0n
  const choosePayment = flow.kind === 'expense'
  const pickBill = choosePayment && payBill
  const saveLabel = singleRecharge ? 'confirmRecharge' : 'save'
  return { payBill, setPayBill, billId, setBillId, billType, setBillType, activeBill,
    singleRecharge, remainder, choosePayment, pickBill, saveLabel } as const
}

function EntryForm({ store, flow, language, onSave, onCancel, categoryLabels, billRows }: Props & Readonly<{
  categoryLabels: readonly string[]; billRows: readonly BillRow[]; flow: Flow; onSave: (entry: Entry) => void; onCancel: () => void
}>) {
  const t = text(language)
  const headingId = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  const [wallet, setWallet] = useState<Wallet>('cash')
  const [pending, setPending] = useState<Command>()
  const [saving, setSaving] = useState(false)
  const [issue, setIssue] = useState<LedgerKey>()
  const busy = useRef(false)
  const [addCategory, setAddCategory] = useState(false)
  const payment = useBillPaymentSelection(flow, billRows)
  const { payBill, setPayBill, billId, setBillId, billType, setBillType, activeBill,
    singleRecharge, remainder, choosePayment, pickBill, saveLabel } = payment
  const [newBillType, setNewBillType] = useState<BillType>(billTypes[0])
  const categorized = flow.kind === 'income' || (flow.kind === 'expense' && !payBill)

  const bill = flow.kind === 'bill' || flow.kind === 'billSeries'
  let noteLabel: LedgerKey = 'note'
  if (flow.kind === 'opening') noteLabel = 'openingSource'
  let defaultCategory = 'other'
  if (bill) defaultCategory = 'monthlyBillBudget'
  if (flow.kind === 'income') defaultCategory = ''
  const isNewRecharge = bill && newBillType === 'mobileRecharge'
  const money = flow.kind !== 'reversal' && flow.kind !== 'person' && flow.kind !== 'billOccurrence'
  const selectWallet = money && !bill && flow.kind !== 'budget' && flow.kind !== 'opening'
  useEffect(() => { heading.current?.focus() }, [])

  async function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy.current) return
    let input: Command
    try {
      const form = new FormData(event.currentTarget)
      let paymentFlow: Flow = flow
      if (pickBill) paymentFlow = { kind: 'billPay', obligationId: billId }
      if (singleRecharge) {
        // Full recharge records one payment through the same journal command.
        form.set('amount', (remainder / 100n).toString() + '.' + (remainder % 100n).toString().padStart(2, '0'))
      }
      input = pending ?? normalize(makeCommand(paymentFlow, wallet, form))
    }
    catch (error) {
      setIssue(error instanceof Error && error.message === 'DAILY_OPENING_SOURCE_REQUIRED' ? 'openingSource' : 'invalid')
      return
    }
    busy.current = true
    setPending(input)
    setSaving(true)
    setIssue(undefined)
    try { onSave(await store.save(input)) }
    catch (error) {
      const issueKey = error instanceof Error && Object.hasOwn(editableErrors, error.message) ? editableErrors[error.message] : undefined
      if (issueKey) setPending(undefined)
      setIssue(issueKey ?? 'saveFailed')
    }
    finally { busy.current = false; setSaving(false) }
  }

  return <form className="daily-panel daily-form" aria-labelledby={headingId} onSubmit={event => { void save(event) }}>
    <h2 id={headingId} tabIndex={-1} ref={heading}>{flow.kind === 'budget' ? t('plan') + ' · ' + t(flow.category) : t(flow.kind)}{flow.kind === 'opening' && ' · ' + t(flow.wallet)}</h2>
    <fieldset disabled={Boolean(pending)}>
      {flow.kind === 'reversal' && <p>{t(flow.offWallet ? 'billCancel' : 'confirm')}</p>}
      {flow.kind === 'billSeries' && <p>{t('recurringHelp')}</p>}
      {flow.kind === 'person' && <label>{t('personName')}<input name="name" maxLength={80} required /></label>}
      {choosePayment && <label>{t('payCategory')}
        <select value={payBill ? 'bills' : 'expense'} onChange={event => setPayBill(event.target.value === 'bills')}>
          <option value="expense">{t('expense')}</option><option value="bills">{t('monthlyBills')}</option>
        </select>
      </label>}
      {pickBill && <BillPaymentPicker rows={billRows} language={language} billType={billType} billId={billId}
        onType={type => { setBillType(type); setBillId('') }} onBill={setBillId}/>}
      {payBill && activeBill && <p>{activeBill.reference || t(activeBill.billType)} · {t('outstanding')} · {displayAmount(remainder, language)}</p>}
      {money && <>
        {!singleRecharge && <label>{t('amount')}<input name="amount" inputMode="decimal" maxLength={16} required /></label>}
        {selectWallet && <label>{t(flow.kind === 'transfer' ? 'from' : 'account')}
          <select value={wallet} onChange={event => setWallet(event.target.value === 'bank' ? 'bank' : 'cash')}>
            <option value="cash">{t('cash')}</option><option value="bank">{t('bank')}</option>
          </select>
        </label>}
        {flow.kind === 'transfer' && <p>{t('to')} · {t(wallet === 'cash' ? 'bank' : 'cash')}</p>}
        {bill && <label>{t('billType')}<select name="billType" value={newBillType} onChange={event => setNewBillType(event.target.value as BillType)}>
          {billTypes.map(type => <option key={type} value={type}>{t(type)}</option>)}
        </select></label>}
        {(bill || categorized) && <label>{t('category')}<select name="category" defaultValue={defaultCategory}>
          {flow.kind === 'income' && <option value="">{t('noCategory')}</option>}
          {categories.map(category => <option key={category} value={category}>{t(category)}</option>)}
        </select></label>}
      </>}
      {categorized && <CustomCategoryFields language={language} categoryLabels={categoryLabels}
        addCategory={addCategory} onToggle={() => setAddCategory(value => !value)}/>}
      {flow.kind === 'bill' && <label>{t('dueDate')}<input name="dueDate" type="date" defaultValue={today()} required /></label>}
      {flow.kind === 'billSeries' && <label>{t('monthlyAnchor')}<input name="dueDay" type="number" min={1} max={31} defaultValue={1} required /></label>}
      {flow.kind !== 'budget' && flow.kind !== 'billOccurrence' &&
        <label>{t('date')}<input name="date" type="date" defaultValue={today()} max={today()} required /></label>}
      {isNewRecharge ? <>
        <label>{t('rechargeName')}<input name="rechargeName" maxLength={80} required /></label>
        <label>{t('rechargeLastFour')}<input name="rechargeLastFour" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} required /></label>
      </> : <label>{t(noteLabel)}<input name="note" maxLength={240} required={noteLabel !== 'note'} /></label>}
    </fieldset>
    {issue && <p role="alert">{t(issue)}</p>}
    <div className="daily-actions">
      <button type="submit" className="daily-primary" disabled={saving}>{t(pending ? 'retry' : saveLabel)}</button>
      {!pending && <button type="button" onClick={onCancel}>{t('cancel')}</button>}
    </div>
  </form>
}

function History({ entries, language, onReverse }: Readonly<{
  entries: readonly Entry[]; language: Language; onReverse: (operation: string) => void
}>) {
  const t = text(language)
  const historyHeading = useId()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [visible, setVisible] = useState(20)
  const dates = new Intl.DateTimeFormat(locale[language], { dateStyle: 'medium', timeZone: 'UTC' })
  const reversed = new Set(entries.flatMap(({ command }) => command.kind === 'reversal' ? [command.originalId] : []))
  const linked = new Set(entries.flatMap(({ command }) => command.kind === 'loanRepay' && !reversed.has(command.id)
    ? [command.obligationId] : []))
  const rows = entries.filter(({ command, postings }) => postings.length > 0 &&
    (filter === 'all' || filter === command.kind) &&
    (command.note + ' ' + command.date + ' ' + ('categoryLabel' in command ? command.categoryLabel ?? '' : '')).toLocaleLowerCase(locale[language]).includes(query.trim().toLocaleLowerCase(locale[language])))
  return <section className="daily-panel" aria-labelledby={historyHeading}>
    <h2 id={historyHeading}>{t('history')}</h2>
    <label>{t('search')}<input type="search" value={query} onChange={event => { setQuery(event.target.value); setVisible(20) }} /></label>
    <div className="daily-history-filters">
      {(['all', 'income', 'expense', 'billPay'] as const).map(kind => <button type="button" key={kind}
        aria-pressed={filter === kind} onClick={() => { setFilter(kind); setVisible(20) }}>
        {t(kind === 'all' ? 'allHistory' : kind)}
      </button>)}
    </div>
    {!rows.length && <p>{t('empty')}</p>}
    <ul className="daily-history">{rows.slice(0, visible).map(({ command, postings }) => <li key={command.id}>
      <div><strong>{t(command.kind === 'reversal' ? 'reversed' : command.kind)}</strong><br />
         {('categoryLabel' in command && command.categoryLabel) && <span className="daily-category-label">{command.categoryLabel}</span>}
        <time dateTime={command.date}>{dates.format(new Date(command.date))}</time>
        {command.note && <p>{command.note}</p>}
      </div>
      <div><strong>{displayAmount(BigInt(postings[0].delta.replace(/^-/, '')), language)}</strong>
        {command.kind !== 'reversal' && !reversed.has(command.id) && !linked.has(command.id) &&
          <button type="button" onClick={() => onReverse(command.id)}>{t('reversal')}</button>}
      </div>
    </li>)}</ul>
    {visible < rows.length && <button type="button" onClick={() => setVisible(visible + 20)}>{t('more')}</button>}
  </section>
}

function BudgetPanel({ entries, language, category, onCategory, onPlan }: Readonly<{
  entries: readonly Entry[]; language: Language; category?: Category; onCategory: (category?: Category) => void; onPlan: (category: Category) => void
}>) {
  const t = text(language)
  const currentDay = today()
  const currentMonth = currentDay.slice(0, 7)
  const [month, setMonth] = useState(currentMonth)
  const day = month === currentMonth ? currentDay : recurringDueDate(month, 31)
  const rows = budgets(entries, day)
  const selected = rows.find(row => row.category === category)
  const total = rows.reduce((sum, row) => sum + (row.limit ?? 0n), 0n)
  const spent = rows.reduce((sum, row) => sum + row.actual, 0n)
  const dialog = useRef<HTMLDialogElement>(null)
  const dialogTitle = useId()
  const [summaryOpen, setSummaryOpen] = useState(false)
  const detailOpen = Boolean(selected) || summaryOpen
  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (detailOpen && !element.open) element.showModal?.()
    if (!detailOpen && element.open) element.close?.()
  }, [detailOpen])
  function closeDetails() {
    setSummaryOpen(false)
    onCategory(undefined)
  }
  return <section className="daily-panel">
    <div className="daily-section-heading">
      <h1>{t('budget')}</h1>
      <label>{t('budgetMonth')}<input type="month" value={month} max={currentMonth} onChange={event => {
        const value = event.currentTarget.value
        if (validDate(value + '-01') && value <= currentMonth) setMonth(value)
      }}/></label>
    </div>
    <BudgetChartAmounts limit={total} actual={spent} language={language}/>
    <button className="daily-glass daily-card" type="button" onClick={() => setSummaryOpen(true)}>
      <strong>{t('planned')} · {displayAmount(total, language)}</strong>
    </button>
    <div className="daily-budget-list">{rows.map(row =>
      <button className="daily-glass daily-budget-row" type="button" key={row.category} onClick={() => onCategory(row.category)}
        aria-label={t(row.category)}>
        <strong>{t(row.category)}</strong>
        <BudgetMeter limit={row.limit ?? 0n} actual={row.actual} language={language}/>
        <span>{displayAmount(row.actual, language)}</span>
      </button>)}</div>
    <dialog className="daily-detail-dialog" ref={dialog} aria-labelledby={dialogTitle} onClose={closeDetails}
      open={detailOpen && typeof HTMLDialogElement !== 'undefined' && !HTMLDialogElement.prototype.showModal ? true : undefined}>
      <div className="daily-section-heading">
        <h2 id={dialogTitle}>{t(selected?.category ?? 'budget')}</h2>
        <button type="button" onClick={closeDetails}>{t('cancel')}</button>
      </div>
      {selected ? <>
        <p>{t('spent')} · {displayAmount(selected.actual, language)}</p>
        {selected.limit !== undefined && <BudgetProgress limit={selected.limit} actual={selected.actual} language={language}/>}
        <ul className="daily-breakdown">{budgetBreakdown(entries, day, selected.category).map(([key, row]) =>
          <li key={key}><span>{row.billType ? t(row.billType) : row.name || t(selected.category)}</span><strong>{displayAmount(row.amount, language)}</strong></li>)}</ul>
        <ul className="daily-breakdown">{budgetTransactions(entries, day, selected.category).map(row =>
          <li key={row.command.id}>
            <span><time dateTime={row.command.date}>{row.command.date}</time> · {row.command.note || (row.billType ? t(row.billType) : row.name || t(selected.category))}</span>
            <strong>{displayAmount(row.amount, language)}</strong>
          </li>)}</ul>
        {month === currentMonth && <button type="button" className="daily-primary" onClick={() => onPlan(selected.category)}>{t('plan')} · {t(selected.category)}</button>}
      </> : <ul className="daily-breakdown">{rows.map(row =>
        <li key={row.category}><button type="button" onClick={() => {
          setSummaryOpen(false)
          onCategory(row.category)
        }}>{t(row.category)}</button><strong>{displayAmount(row.limit ?? 0n, language)}</strong></li>)}</ul>}
    </dialog>
  </section>
}

function BudgetMeter({ limit, actual, language }: Readonly<{ limit: bigint; actual: bigint; language: Language }>) {
  return <progress className="daily-budget-meter" max={Number(limit > 0n ? limit : 1n)}
    value={Number(actual > 0n ? actual : 0n)} aria-label={text(language)('spent')}/>
}

function HomeBudget({ rows, language, onOpen }: Readonly<{
  rows: ReturnType<typeof budgets>; language: Language; onOpen: () => void
}>) {
  const t = text(language)
  const chart = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const limit = rows.reduce((sum, row) => sum + (row.limit ?? 0n), 0n)
  const actual = rows.reduce((sum, row) => sum + row.actual, 0n)
  return <section className="daily-panel daily-home-budget">
    <button type="button" onClick={onOpen}>{t('budget')}</button>
    <button type="button" aria-label={t('budgetGraph')} onClick={() => chart.current?.showModal()}>
      <BudgetMeter limit={limit} actual={actual} language={language}/>
    </button>
    <span>{t('spent')} · {displayAmount(actual, language)}</span>
    <dialog ref={chart} className="daily-detail-dialog daily-budget-chart" aria-labelledby={titleId}>
      <div className="daily-section-heading">
        <h2 id={titleId}>{t('budgetGraph')}</h2>
        <button type="button" onClick={() => chart.current?.close()}>{t('cancel')}</button>
      </div>
      <BudgetChartAmounts limit={limit} actual={actual} language={language}/>
      {rows.map(row => <section key={row.category} className="daily-household-record">
        <h3>{t(row.category)}</h3>
        <BudgetChartAmounts limit={row.limit ?? 0n} actual={row.actual} language={language}/>
      </section>)}
    </dialog>
  </section>
}

function BudgetChartAmounts({ limit, actual, language }: Readonly<{ limit: bigint; actual: bigint; language: Language }>) {
  const t = text(language)
  return <>
    <p>{t('planned')} · {displayAmount(limit, language)}</p>
    <p>{t('spent')} · {displayAmount(actual, language)}</p>
    <BudgetMeter limit={limit} actual={actual} language={language}/>
    <p>{t(actual > limit ? 'over' : 'unusedBudget')} · {displayAmount(actual > limit ? actual - limit : limit - actual, language)}</p>
  </>
}

function BudgetProgress({ limit, actual, language }: Readonly<{ limit: bigint; actual: bigint; language: Language }>) {
  const t = text(language)
  const remaining = limit - actual
  return <>
    <progress className="daily-bill-progress" max={Number(limit)} value={Number(actual > 0n ? actual : 0n)} aria-label={t('spent')}/>
    <p>{t(remaining < 0n ? 'over' : 'remaining')} · {displayAmount(remaining < 0n ? -remaining : remaining, language)}</p>
  </>
}

function LedgerReports({ entries, language, day }: Readonly<{ entries: readonly Entry[]; language: Language; day: string }>) {
  const t = text(language)
  const [period, setPeriod] = useState(day.slice(0, 7))
  const end = recurringDueDate(period, 31)
  const cutoff = period === day.slice(0, 7) ? day : end
  const categoryRows = budgets(entries, cutoff).filter(row => row.actual !== 0n)
  const { month } = summarize(entries, cutoff)
  const weeks = [1, 8, 15, 22, 29].map(startDay => ({ startDay, amount: 0n }))
  for (const { command, postings } of entries) {
    if (!command.date.startsWith(period) || command.date > cutoff) continue
    const index = Math.floor((Number(command.date.slice(8)) - 1) / 7)
    for (const posting of postings) if (posting.account === 'expense') weeks[index].amount += BigInt(posting.delta)
  }
  const peak = weeks.reduce((max, { amount }) => {
    const magnitude = amount < 0n ? -amount : amount
    return magnitude > max ? magnitude : max
  }, 1n)
  return <section className="daily-panel">
    <h1>{t('reportsTab')}</h1>
    <label>{t('reportMonth')}<input type="month" value={period} max={day.slice(0, 7)}
      onChange={event => { if (event.target.value) setPeriod(event.target.value) }}/></label>
    <div className="daily-page-summary">
      <p>{t('monthIn')} · {displayAmount(month.income, language)}</p>
      <p>{t('monthOut')} · {displayAmount(month.expense, language)}</p>
    </div>
    {categoryRows.length > 0 && <ul className="daily-history">{categoryRows.map(row =>
      <li key={row.category}><span>{t(row.category)}</span><strong>{displayAmount(row.actual, language)}</strong></li>)}</ul>}
    <ol className="daily-report-weeks">{weeks.map(({ startDay, amount }, index) => {
      const weekLabel = t('week') + ' ' + (index + 1)
      return <li key={startDay}>
        <span>{weekLabel} · {displayAmount(amount, language)}</span>
        <progress max={Number(peak)} value={Number(amount < 0n ? -amount : amount)} aria-label={weekLabel}/>
      </li>
    })}</ol>
  </section>
}

export default function DailyLedger({ store, language, preview = false, web = false, separateBackup = false, shareMonthlyReport }: Props) {
  const t = text(language)
  const [entries, setEntries] = useState<readonly Entry[] | 'failed'>()
  const [attempt, setAttempt] = useState(0)
  const [flow, setFlow] = useState<Flow>()
  const [page, setPage] = useState<LedgerPage>('home')
  const [budgetCategory, setBudgetCategory] = useState<Category>()
  const [billGroup, setBillGroup] = useState<BillGroup>()
  useEffect(() => {
    function back(event: Event) {
      if (event.defaultPrevented || document.querySelector('.workspace-menu[open]')) return
      if (flow) {
        const pending = document.querySelector('.daily-form fieldset:disabled')
        if (!pending) setFlow(undefined)
      } else if (page === 'bills' && billGroup) setBillGroup(undefined)
      else if (page === 'budget' && budgetCategory) setBudgetCategory(undefined)
      else if (page !== 'home') setPage('home')
      else return
      event.preventDefault()
    }
    function navigate(event: Event) {
      const target = (event as CustomEvent<LedgerPage>).detail
      if (document.querySelector('.daily-form fieldset:disabled')) return
      setFlow(undefined)
      setBudgetCategory(undefined)
      setBillGroup(undefined)
      setPage(target)
    }
    window.addEventListener('orbis-daily-navigate', navigate)
    window.addEventListener('orbis-daily-back', back)
    window.addEventListener('orbis-native-back', back)
    return () => {
      window.removeEventListener('orbis-daily-navigate', navigate)
      window.removeEventListener('orbis-daily-back', back)
      window.removeEventListener('orbis-native-back', back)
    }
  }, [flow, page, billGroup, budgetCategory])
  useEffect(() => { document.scrollingElement?.scroll?.({ top: 0 }) }, [page, flow])
  const [saved, setSaved] = useState(false)
  const [shareStatus, setShareStatus] = useState<'pending' | 'failed'>()
  useEffect(() => {
    let current = true
    void store.list().then(
      value => { if (current) setEntries(value) },
      () => { if (current) setEntries('failed') },
    )
    return () => { current = false }
  }, [store, attempt])
  if (!entries) return <output>{t('loading')}</output>
  if (entries === 'failed') return <div role="alert">{t('failed')} <button type="button" onClick={() => {
    setEntries(undefined)
    setAttempt(value => value + 1)
  }}>{t('retry')}</button></div>

  const billRows = householdView(entries, today()).billRows
  const start = (next: Flow) => { setSaved(false); setFlow(next) }
  if (flow) return <div className="daily-ledger"><EntryForm store={store} flow={flow} language={language}
    billRows={billRows.filter(row => !row.reversed && row.paid < BigInt(row.amountMinor))}
    categoryLabels={[...new Set(entries.flatMap(({ command }) => 'categoryLabel' in command && command.categoryLabel ? [command.categoryLabel] : []))].sort((a, b) => a.localeCompare(b, locale[language]))}
    onCancel={() => setFlow(undefined)} onSave={entry => {
      if (web) {
        setEntries(undefined)
        setAttempt(value => value + 1)
        setFlow(undefined)
        setSaved(true)
        return
      }
      const next = [entry, ...entries.filter(row => row.command.id !== entry.command.id)]
      next.sort((a, b) => b.command.date.localeCompare(a.command.date))
      setEntries(next)
      setFlow(undefined)
      setSaved(true)
    }} /></div>

  const localSavedLabel = preview ? 'sampleSaved' : 'saved'
  const savedLabel = web ? 'webSaved' : localSavedLabel
  const asOf = today()
  const { balance, month } = summarize(entries, asOf)
  const dueThisMonth = billRows.filter(row => !row.reversed && row.dueDate.startsWith(asOf.slice(0, 7)))
  const billTotal = dueThisMonth.reduce((sum, row) => sum + BigInt(row.amountMinor), 0n)
  const billPaid = dueThisMonth.reduce((sum, row) => sum + row.paid, 0n)
  async function shareReport(entriesToReport: readonly Entry[]) {
    if (!shareMonthlyReport) return
    setShareStatus('pending')
    try {
      await shareMonthlyReport(entriesToReport, asOf)
      setShareStatus(undefined)
    } catch {
      setShareStatus('failed')
    }
  }
  const budgetRows = page === 'home' ? budgets(entries, asOf) : []
  return <div className="daily-ledger daily-v3">
    <div className="daily-v3-content">
      {saved && <output>{t(savedLabel)}</output>}
      {page === 'home' && <>
      <div className="daily-section-heading">
        <h1>{t('title')}</h1>
        <time className="daily-date-slot" dateTime={asOf}>{new Intl.DateTimeFormat(locale[language], { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(asOf))}</time>
      </div>
      <details className="daily-panel daily-overview" open>
        <summary><span>{t('balance')}</span><strong className="daily-balance">{displayAmount(balance.cash + balance.bank, language)}</strong></summary>
        <dl className="daily-wallets">{([['cash', balance.cash], ['bank', balance.bank]] as const).map(([key, value]) =>
          <div key={key}><dt>{t(key)}</dt><dd>{displayAmount(value, language)}</dd></div>)}</dl>
      </details>
      <dl className="daily-month-kpis">{([['monthIn', month.income], ['monthOut', month.expense]] as const).map(([key, value]) =>
        <div key={key}><dt>{t(key)}</dt><dd>{displayAmount(value, language)}</dd></div>)}</dl>
      <h2 className="daily-block-title">{t('quickEntry')}</h2>
      <div className="daily-actions">
        <button type="button" className="daily-primary" onClick={() => start({ kind: 'income' })}>{t('income')}</button>
        <button type="button" className="daily-primary" onClick={() => start({ kind: 'expense' })}>{t('expense')}</button>
        <button type="button" className="daily-transfer" onClick={() => start({ kind: 'transfer' })}>{t('transfer')}</button>
      </div>
      <HomeBudget rows={budgetRows} language={language} onOpen={() => setPage('budget')}/>
      <section className="daily-panel daily-bill-overview" aria-label={t('monthlyBills')}>
        <div className="daily-section-heading"><h2>{t('monthlyBills')}</h2><button type="button" onClick={() => setPage('bills')}>{t('billsTab')} →</button></div>
        <p>{t('paid')} · {displayAmount(billPaid, language)} / {displayAmount(billTotal, language)}</p>
        {billTotal > 0n && <progress className="daily-bill-progress" max={Number(billTotal)} value={Number(billPaid)} aria-label={t('paid')}/>}
        <p>{t('outstanding')} · {displayAmount(billTotal - billPaid, language)}</p>
      </section>
      <section className="daily-panel">
        <div className="daily-section-heading"><h2>{t('recentEntries')}</h2><button type="button" onClick={() => setPage('history')}>{t('allHistory')} →</button></div>
        <ul className="daily-history">{entries.filter(row => row.postings.length).slice(0, 3).map(({ command, postings }) =>
          <li key={command.id}><span>{command.note || ('categoryLabel' in command && command.categoryLabel) || t(command.kind)}</span>
            <strong>{displayAmount(BigInt(postings[0].delta), language)}</strong></li>)}</ul>
        {!entries.some(row => row.postings.length) && <p>{t('empty')}</p>}
      </section>
          <details className="daily-panel">
            <summary>{t('opening')}</summary>
            <p>{t('openingHelp')}</p>
            {(['cash', 'bank'] as const).map(wallet => {
              const original = entries.find(({ command }) => command.kind === 'opening' && command.wallet === wallet)
              const reversed = original && entries.some(({ command }) => command.kind === 'reversal' && command.originalId === original.command.id)
              return <button type="button" key={wallet} disabled={Boolean(original && !reversed)}
                onClick={() => start({ kind: 'opening', wallet, ...(original && { correctionOf: original.command.id }) })}>
                {t(wallet)}
              </button>
            })}
          </details>
      <p className="daily-storage-note">{web && t('webStorage')}{!preview && !web && t(separateBackup ? 'separateBackup' : 'backup')}</p>
      </>}
      {page === 'budget' && <BudgetPanel entries={entries} language={language} category={budgetCategory} onCategory={setBudgetCategory} onPlan={category => start({ kind: 'budget', category })}/>}
      {(page === 'people' || page === 'bills') && <HouseholdPanel key={page} screen={page} group={billGroup} onGroup={setBillGroup} entries={entries} day={asOf} language={language} onAction={start}/>}
      {page === 'reports' && <>
        <LedgerReports entries={entries} language={language} day={asOf}/>
        <button type="button" onClick={() => setPage('history')}>{t('allHistory')}</button>
        {shareMonthlyReport && <section className="daily-panel">
          <h2>{t('monthlyReport')}</h2>
          <p>{t('reportHelp')}</p>
          <button type="button" disabled={shareStatus === 'pending'} onClick={() => { void shareReport(entries) }}>
            {t('shareReport')}
          </button>
          {shareStatus === 'failed' && <p role="alert">{t('shareFailed')}</p>}
        </section>}
      </>}
      {page === 'history' && <History entries={entries} language={language} onReverse={originalId => start({ kind: 'reversal', originalId })}/>}
    </div>
    <LedgerNavigation page={page} language={language} onSelect={setPage}/>
  </div>
}
