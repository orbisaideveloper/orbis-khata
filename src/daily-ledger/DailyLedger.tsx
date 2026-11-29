import { recurringDueDate } from './calendar'
import { useEffect, useId, useRef, useState, type SubmitEvent } from 'react'
import { today } from '../accounting/model'
import type { Language } from '../i18n'
import { budgets } from './budget'
import { displayAmount, label, locale, type LedgerKey } from './copy'
import { householdView } from './household'
import { HouseholdPanel, type HouseholdFlow } from './HouseholdPanel'
import { billTypes, categories, normalize, isCategory, parseAmount, summarize, validDate, type BillType, type Category, type Command, type Entry, type Wallet } from './journal'
import type { LedgerStore } from './ledger-store'
import './daily-ledger.css'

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
        {(bill || categorized) && <label>{t('category')}<select name="category" defaultValue={flow.kind === 'income' ? '' : 'other'}>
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
  const [visible, setVisible] = useState(20)
  const dates = new Intl.DateTimeFormat(locale[language], { dateStyle: 'medium', timeZone: 'UTC' })
  const reversed = new Set(entries.flatMap(({ command }) => command.kind === 'reversal' ? [command.originalId] : []))
  const linked = new Set(entries.flatMap(({ command }) => command.kind === 'loanRepay' && !reversed.has(command.id)
    ? [command.obligationId] : []))
  const rows = entries.filter(({ command, postings }) => postings.length > 0 &&
    (command.note + ' ' + command.date + ' ' + ('categoryLabel' in command ? command.categoryLabel ?? '' : '')).toLocaleLowerCase(locale[language]).includes(query.trim().toLocaleLowerCase(locale[language])))
  return <section className="daily-panel" aria-labelledby={historyHeading}>
    <h2 id={historyHeading}>{t('history')}</h2>
    <label>{t('search')}<input type="search" value={query} onChange={event => { setQuery(event.target.value); setVisible(20) }} /></label>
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

function BudgetPanel({ entries, language, onPlan }: Readonly<{
  entries: readonly Entry[]; language: Language; onPlan: (category: Category) => void
}>) {
  const t = text(language)
  return <details className="daily-panel">
    <summary>{t('budget')}</summary>
    <ul className="daily-history">{budgets(entries, today()).map(row => <li key={row.category}>
      <div>
        <strong>{t(row.category)}</strong>
        {row.limit !== undefined && <p>{t('planned')} · {displayAmount(row.limit, language)}</p>}
        <p>{t('spent')} · {displayAmount(row.actual, language)}</p>
        <p>{t('previous')} · {displayAmount(row.previous, language)}</p>
        {row.remaining !== undefined && <p>
          {t(row.remaining < 0n ? 'over' : 'remaining')} · {displayAmount(row.remaining < 0n ? -row.remaining : row.remaining, language)}
        </p>}
      </div>
      <div><button type="button" onClick={() => onPlan(row.category)}>{t('plan')} · {t(row.category)}</button></div>
    </li>)}</ul>
  </details>
}

export default function DailyLedger({ store, language, preview = false, web = false, separateBackup = false, shareMonthlyReport }: Props) {
  const t = text(language)
  const [entries, setEntries] = useState<readonly Entry[] | 'failed'>()
  const [attempt, setAttempt] = useState(0)
  const [flow, setFlow] = useState<Flow>()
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
  const { balance, month, day } = summarize(entries, asOf)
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
  return <div className="daily-ledger">
    <section className="daily-panel daily-overview">
      <h1>{t('title')}</h1>
      {!preview && !web && <p>{t(separateBackup ? 'separateBackup' : 'backup')}</p>}
      {web && <p>{t('webStorage')}</p>}
      <p className="daily-balance-label">{t('balance')}</p>
      <strong className="daily-balance">{displayAmount(balance.cash + balance.bank, language)}</strong>
      <dl className="daily-summary">{([
        ['cash', balance.cash], ['bank', balance.bank], ['todayIn', day.income], ['todayOut', day.expense],
        ['monthIn', month.income], ['monthOut', month.expense],
      ] as const).map(([key, value]) => <div key={key}><dt>{t(key)}</dt><dd>{displayAmount(value, language)}</dd></div>)}</dl>
    </section>
    <div className="daily-actions">
      <button type="button" className="daily-primary" onClick={() => start({ kind: 'income' })}>{t('income')}</button>
      <button type="button" className="daily-primary" onClick={() => start({ kind: 'expense' })}>{t('expense')}</button>
      <button type="button" className="daily-transfer" onClick={() => start({ kind: 'transfer' })}>{t('transfer')}</button>
    </div>
    {billTotal > 0n && <section className="daily-panel daily-bill-overview" aria-label={t('monthlyBills')}>
      <h2>{t('monthlyBills')}</h2>
      <p>{t('paid')} · {displayAmount(billPaid, language)} / {displayAmount(billTotal, language)}</p>
      <progress className="daily-bill-progress" max={Number(billTotal)} value={Number(billPaid)} aria-label={t('paid')}/>
      <p>{t('outstanding')} · {displayAmount(billTotal - billPaid, language)}</p>
    </section>}
    {saved && <output>{t(savedLabel)}</output>}
    <div className="daily-details">
      <div className="daily-tools">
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
        {shareMonthlyReport && <details className="daily-panel">
          <summary>{t('monthlyReport')}</summary>
          <p>{t('reportHelp')}</p>
          <button type="button" disabled={shareStatus === 'pending'} onClick={() => { void shareReport(entries) }}>
            {t('shareReport')}
          </button>
          {shareStatus === 'failed' && <p role="alert">{t('shareFailed')}</p>}
        </details>}
        <BudgetPanel entries={entries} language={language} onPlan={category => start({ kind: 'budget', category })} />
        <HouseholdPanel entries={entries} day={today()} language={language} onAction={start} />
      </div>
      <History entries={entries} language={language} onReverse={originalId => start({ kind: 'reversal', originalId })} />
    </div>
  </div>
}
