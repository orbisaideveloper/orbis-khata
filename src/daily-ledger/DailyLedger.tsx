import { flushSync } from 'react-dom'
import { BusinessEntryForm, type BusinessDraft } from './BusinessEntryForm'
import { businessText } from './business-copy'
import { businessHistory, businessRejectionConfirmed, BusinessIntentRejected, projectBusinessRows } from './business-accounts'
import { LedgerDocumentActions } from './LedgerDocumentActions'
import type { PartyCorrection } from './party-correction'
import { personOpeningCommands, type PersonOpening } from './person-opening'
import { effectiveLedgerEntries, ledgerHistoryReferences, ledgerPeriod, ledgerRows } from './ledger-rows'
import { Pencil, Trash2, ArrowDownToLine, ArrowLeftRight, ArrowUpFromLine, CircleAlert, CircleCheck, Clock3, Landmark, ListChecks, TrendingDown, TrendingUp, CalendarDays, CalendarRange, ChartNoAxesColumnIncreasing, Clapperboard, Coins, GraduationCap, HeartPulse, House, Plane, Plus, ReceiptText, ShoppingBag, Target, Users, Utensils, WalletCards } from 'lucide-react'
import { recurringDueDate } from './calendar'
import CategoryMasterPanel from './CategoryMasterPanel'
import type { CategoryAssignment, CategoryRecord } from './category-master'
import { categoryTotals } from './category-report'
import { useEffect, useId, useRef, useState, type ComponentType, type ReactNode, type SubmitEvent } from 'react'
import { today } from '../accounting/model'
import type { Language } from '../i18n'
import { budgetBreakdown, budgetLabels, budgetTransactions, budgetYearMonths, budgets, customBudgetNote, yearlyBudgets } from './budget'
import { displayAmount, label, locale, type LedgerKey } from './copy'
import { householdView } from './household'
import { HouseholdPanel, type HouseholdFlow, type BillGroup } from './HouseholdPanel'
import { billTypes, categories, normalize, isCategory, isOpeningDue, loanDirection, parseAmount, post, summarize, validDate, type BillType, type Category, type Command, type Entry, type Wallet } from './journal'
import type { LedgerStore, CategoryStore } from './ledger-store'
import './daily-ledger.css'
import type { DailyLedgerShellProps, LedgerContext, LedgerLayer } from './DailyLedgerShell'
import type { LedgerLocation, LedgerPage, LedgerSection, LedgerShellLinks } from './shell-navigation'

const ledgerTabs = {
  home: 'homeTab', budget: 'budgetTab', bills: 'billsTab', people: 'peopleTab', reports: 'reportsTab',
} as const
const tabIcons = { home: House, budget: WalletCards, bills: ReceiptText, people: Users, reports: ChartNoAxesColumnIncreasing }

function LedgerNavigation({ page, language, onSelect, inactive = false }: Readonly<{
  page: LedgerPage; language: Language; onSelect: (page: LedgerPage) => void; inactive?: boolean
}>) {
  const t = text(language)
  return <nav className="daily-tab-bar" aria-label={t('dailyNavigation')} inert={inactive} aria-hidden={inactive || undefined}>
    {(Object.keys(ledgerTabs) as (keyof typeof ledgerTabs)[]).map(tab => {
      const Icon = tabIcons[tab]
      return <button key={tab} type="button" aria-current={page === tab ? 'page' : undefined}
        onClick={() => onSelect(tab)}><Icon size={19} aria-hidden="true"/>{t(ledgerTabs[tab])}</button>
    })}
  </nav>
}

type Flow = ({ kind: 'income' | 'expense' | 'transfer'; correctionOf?: string; budgetCategory?: Category; budgetLabel?: string; shellContext?: LedgerContext } | { kind: 'opening'; wallet: Wallet; correctionOf?: string } | { kind: 'reversal'; originalId: string; offWallet?: boolean; confirmDelete?: boolean } | { kind: 'budget'; category: Category; budgetName?: string; addBudgetCategory?: boolean } | { kind: 'bankSavings' } | HouseholdFlow) & { atomicEdit?: true }
type Props = Readonly<{
  store: LedgerStore
  language: Language
  shell?: LedgerShellLinks
  shellView?: ComponentType<DailyLedgerShellProps>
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
  if (kind === 'billOccurrence' || kind === 'person') return currentDay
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

function correctionReference(correctionOf?: string) {
  return correctionOf ? { correctionOf } : {}
}

function makePersonCommand(common: { version: 1; id: string; date: string; note: string }, form: FormData): Command {
  const phone = field(form, 'phone')
  const address = field(form, 'address')
  return { ...common, kind: 'person', name: field(form, 'name'),
    ...(phone ? { phone } : {}), ...(address ? { address } : {}) }
}

function makeCommand(flow: Flow, wallet: Wallet, form: FormData): Command {
  const currentDay = today()
  const date = commandDate(flow.kind, form, currentDay)
  if (!validDate(date) || date > currentDay) throw new Error('DAILY_DATE_INVALID')
  const common = { version: 1 as const, id: crypto.randomUUID(), date, note: field(form, 'note') }
  if (flow.kind === 'reversal') return { ...common, kind: flow.kind, originalId: flow.originalId }
  if (flow.kind === 'billOccurrence') return { ...common, ...flow }
  if (flow.kind === 'person') return makePersonCommand(common, form)
  const rawAmount = field(form, 'amount')
  const clearSavings = flow.kind === 'bankSavings' && /^[0০०]{1,10}(\.[0০०]{1,2})?$/u.test(rawAmount.trim())
  const amountMinor = clearSavings ? '0' : parseAmount(rawAmount)
  switch (flow.kind) {
    case 'budget': {
      const name = flow.addBudgetCategory ? field(form, 'budgetName') : flow.budgetName
      const note = name !== undefined ? customBudgetNote(name) : common.note
      return { ...common, note, kind: 'budget', category: flow.category, amountMinor }
    }
    case 'opening':
    case 'openingReceivable':
    case 'openingPayable':
    case 'bankSavings':
      return { ...common, ...flow, amountMinor }
    case 'borrow':
    case 'lend':
    case 'billPay':
    case 'loanRepay':
      return { ...common, ...flow, amountMinor, wallet }
    case 'transfer':
      return { ...common, kind: flow.kind, from: wallet, to: wallet === 'cash' ? 'bank' : 'cash', amountMinor,
        ...correctionReference(flow.correctionOf) }
    case 'bill':
    case 'billSeries':
      return makeBill(flow, form, common, amountMinor)
    case 'income':
    case 'expense': {
      const category = field(form, 'category')
      const categoryLabel = field(form, 'categoryLabel') || field(form, 'savedCategoryLabel')
      return { ...common, kind: flow.kind, wallet, amountMinor,
        ...(isCategory(category) && { category }), ...(categoryLabel && { categoryLabel }), ...correctionReference(flow.correctionOf) }
    }
  }
}

const editableErrors: Readonly<Record<string, LedgerKey>> = {
  DAILY_SAVINGS_EXCEEDS_BANK: 'savingsExceedsBank',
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
  const availableTypes = [...new Set(rows.map(row => row.billType))]
  return <>
    <label>{t('billType')}<select required value={billType} onChange={event => onType(event.target.value as BillType)}>
      <option value="" disabled>{t('chooseBill')}</option>
      {availableTypes.map(type => <option key={type} value={type}>{t(type)}</option>)}
    </select></label>
    {billType && <label>{t('chooseBill')}<select required value={billId} onChange={event => onBill(event.target.value)}>
      <option value="" disabled>{choices.length ? t('chooseBill') : t('noBillsToPay')}</option>
      {choices.map(row => <option key={row.command.id} value={row.command.id}>
        {row.reference || t(row.billType)} · {row.dueDate} · {displayAmount(BigInt(row.amountMinor) - row.paid, language)} · {row.command.id.slice(0, 8)}
      </option>)}
    </select></label>}
  </>
}

function CustomCategoryFields({ language, categoryLabels, categoryRecords, addCategory, onToggle, defaultLabel, defaultId }: Readonly<{
  language: Language; categoryLabels: readonly string[]; categoryRecords: readonly CategoryRecord[]; addCategory: boolean; onToggle: () => void; defaultLabel?: string; defaultId?: string
}>) {
  const t = text(language)
  const activeRecords = categoryRecords.filter(row => !row.retired || row.id === defaultId)
  return <div className="daily-category-fields">
    {activeRecords.length > 0 && !addCategory && <label>{t('customCategory')}
      <select name="categoryMasterId" defaultValue={defaultId || (defaultLabel ? "legacy" : "")}>
        <option value="">{t('noCategory')}</option>
        {defaultLabel && !defaultId && <option value="legacy">{defaultLabel}</option>}
        {activeRecords.map(row => <option key={row.id} value={row.id}>
          {row.parentId ? categoryRecords.find(parent => parent.id === row.parentId)?.name + ' › ' : ''}{row.name}
        </option>)}
      </select>
    </label>}
    {categoryLabels.length > 0 && !addCategory && activeRecords.length === 0 && <label>{t('customCategory')}
      <select name="savedCategoryLabel" defaultValue={defaultLabel ?? ""}>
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
  const choosePayment = flow.kind === 'expense' && !flow.correctionOf && !flow.budgetCategory
  const pickBill = choosePayment && payBill
  const saveLabel = singleRecharge ? 'confirmRecharge' : 'save'
  return { payBill, setPayBill, billId, setBillId, billType, setBillType, activeBill,
    singleRecharge, remainder, choosePayment, pickBill, saveLabel } as const
}

function entryHeading(flow: Flow, t: ReturnType<typeof text>) {
  if (flow.kind === 'opening') return t('opening') + ' · ' + t(flow.wallet)
  if (flow.kind !== 'budget') return t(flow.kind)
  if (flow.addBudgetCategory) return t('addCategory')
  return t('plan') + ' · ' + (flow.budgetName || t(flow.category))
}

function defaultEntryCategory(kind: Flow['kind']) {
  if (kind === 'bill' || kind === 'billSeries') return 'monthlyBillBudget'
  if (kind === 'income') return ''
  return 'other'
}

type Household = ReturnType<typeof householdView>

function LoanEntryFields({ direction, people, loans, day, language, initialPerson, allowOpening, repayOnly, onSelect, onAdd }: Readonly<{
  direction: 'income' | 'expense'; people: readonly Extract<Command, { kind: 'person' }>[];
  loans: Household['loans']; day: string; language: Language;
  initialPerson: string; allowOpening: boolean; repayOnly?: boolean; onSelect: (flow?: Flow) => void; onAdd: () => void
}>) {
  const t = text(language)
  const [personId, setPersonId] = useState(initialPerson)
  const [action, setAction] = useState(repayOnly?'repay':'new')
  const repay = action === 'repay'
  const originalKind = direction === 'income' ? 'borrow' : 'lend'
  const settlementKind = direction === 'income' ? 'lend' : 'borrow'
  const openingKind = direction === 'income' ? 'openingPayable' : 'openingReceivable'
  const choices = loans.filter(row => row.command.personId === personId && loanDirection(row.command.kind) === settlementKind &&
    !row.reversed && row.command.date <= day && row.paid < BigInt(row.command.amountMinor))
  return <>
    <label>{t('personName')}<select required value={personId} onChange={event => {
      const id = event.currentTarget.value
      setPersonId(id)
      setAction(repayOnly?'repay':'new')
      onSelect(id && !repayOnly ? { kind: originalKind, personId: id } : undefined)
    }}>
      <option value="">{t('choosePerson')}</option>
      {people.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
    </select></label>
    {!repayOnly && <button type="button" onClick={onAdd}>{t('person')}</button>}
    {personId && !repayOnly && <label>{t('loanAction')}<select value={action} onChange={event => {
      const next = event.currentTarget.value
      setAction(next)
      onSelect(next === 'repay' ? undefined : { kind: next === 'opening' ? openingKind : originalKind, personId })
    }}>
      <option value="new">{t(originalKind)}</option>
      <option value="repay">{t(direction === 'income' ? 'repaymentReceived' : 'repaymentPaid')}</option>
      {allowOpening && <option value="opening">{t(openingKind)}</option>}
    </select></label>}
    {repay && (!repayOnly || personId) && <label>{t('outstanding')}<select key={personId} required defaultValue="" onChange={event => {
      const id = event.currentTarget.value
      onSelect(id ? { kind: 'loanRepay', obligationId: id } : undefined)
    }}>
      <option value="">{t('chooseLoan')}</option>
      {choices.map(({ command, paid }) => <option key={command.id} value={command.id}>
        {command.date} · {displayAmount(BigInt(command.amountMinor) - paid, language)} · {command.note || command.id.slice(0, 8)}
      </option>)}
    </select></label>}
  </>
}

function EntrySurface({ children, modal, title }: Readonly<{ children: ReactNode; modal: boolean; title: string }>) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { if (modal) dialog.current?.showModal?.() }, [modal])
  if (!modal) return <>{children}</>
  return <dialog ref={dialog} className="daily-entry-popup" aria-label={title}
    open={typeof HTMLDialogElement !== 'undefined' && !HTMLDialogElement.prototype.showModal ? true : undefined}
    onCancel={event => {
      event.preventDefault()
      if (!event.currentTarget.querySelector('fieldset:disabled')) window.dispatchEvent(new Event('orbis-daily-back', { cancelable: true }))
    }}>{children}</dialog>
}

function RelatedEntry({ kind, language, store, onAdded, onClose }: Readonly<{
  kind: 'bill' | 'person'; language: Language; store: LedgerStore; onAdded: (entry: Entry) => void; onClose: () => void
}>) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal?.() }, [])
  return <dialog ref={dialog} className="daily-detail-dialog daily-related-entry" aria-label={label(language, kind)}
    onCancel={event => { event.preventDefault() }}
    open={typeof HTMLDialogElement !== 'undefined' && !HTMLDialogElement.prototype.showModal ? true : undefined}>
    <EntryForm flow={{ kind }} store={store} language={language} entries={[]} categoryLabels={[]} billRows={[]}
      onSave={onAdded} onCancel={onClose}/>
  </dialog>
}

function entryFields(kind: Flow['kind'], loanMode: boolean, payBill: boolean, newBillType: BillType) {
  const bill = kind === 'bill' || kind === 'billSeries'
  const money = kind !== 'reversal' && kind !== 'person' && kind !== 'billOccurrence'
  return {
    bill,
    money,
    noteLabel: kind === 'opening' ? 'openingSource' as const : 'note' as const,
    selectWallet: money && !bill && kind !== 'budget' && kind !== 'opening' && kind !== 'bankSavings' && !isOpeningDue(kind),
    categorized: !loanMode && (kind === 'income' || (kind === 'expense' && !payBill)),
    isNewRecharge: bill && newBillType === 'mobileRecharge',
  }
}

function prepareEntry(flow: Flow | undefined, wallet: Wallet, form: FormData, fullRechargeAmount?: bigint) {
  if (!flow) throw new Error('DAILY_COMMAND_INVALID')
  if (fullRechargeAmount !== undefined) {
    // Full recharge records one payment through the same journal command.
    const whole = fullRechargeAmount / 100n
    const fraction = (fullRechargeAmount % 100n).toString().padStart(2, '0')
    form.set('amount', whole.toString() + '.' + fraction)
  }
  return normalize(makeCommand(flow, wallet, form))
}

function OpeningEntryHelp({ kind, language }: Readonly<{ kind: Flow['kind']; language: Language }>) {
  if (kind === 'bankSavings') return <p>{label(language, 'bankSavingsHelp')}</p>
  if (isOpeningDue(kind)) return <p>{label(language, 'openingDueHelp')}</p>
  return null
}

function correctionDefaults(entries: readonly Entry[], flow: Flow) {
  const source = 'correctionOf' in flow ? entries.find(row => row.command.id === flow.correctionOf)?.command : undefined
  const sourceWallet = source && 'wallet' in source ? source.wallet : 'cash'
  const wallet = source?.kind === 'transfer' ? source.from : sourceWallet
  const amount = source && 'amountMinor' in source
    ? (BigInt(source.amountMinor) / 100n).toString() + '.' + source.amountMinor.padStart(2, '0').slice(-2)
    : undefined
  return { wallet, amount, date: source?.date, note: source?.note, category: source && 'category' in source ? source.category : undefined,
    categoryLabel: source && 'categoryLabel' in source ? source.categoryLabel : undefined }
}

async function reconcileSavedEntry(store: LedgerStore, command: Command): Promise<Entry | undefined> {
  try {
    const receipt = (await store.list()).find(row => row.command.id === command.id)
    if (receipt && JSON.stringify(normalize(receipt.command)) === JSON.stringify(command)) return receipt
  } catch {
    // An unavailable or invalid snapshot leaves the original operation pending.
  }
  return undefined
}

async function savePersonWithOpening(store: LedgerStore, input: PersonOpening) {
  if (!store.savePersonOpening) throw new Error('DAILY_WEB_UPGRADE_REQUIRED')
  return store.savePersonOpening(input)
}

function personOpeningInput(store: LedgerStore, command: Command, form: FormData): PersonOpening | undefined {
  if (!store.atomicPersonOpening || command.kind !== 'person') return undefined
  const amount = field(form, 'openingAmount')
  if (!amount) return undefined
  const kind = field(form, 'openingKind') === 'openingReceivable' ? 'openingReceivable' : 'openingPayable'
  const input: PersonOpening = { person: command, due: { kind, id: crypto.randomUUID(), amountMinor: parseAmount(amount) } }
  personOpeningCommands(input)
  return input
}

async function saveWithReceipt(store: LedgerStore, command: Command, retrying: boolean) {
  if (retrying) {
    const existing = await reconcileSavedEntry(store, command)
    if (existing) return { receipt: existing }
  }
  try { return { receipt: await store.save(command) } }
  catch (error) {
    const issue = error instanceof Error && Object.hasOwn(editableErrors, error.message) ? editableErrors[error.message] : undefined
    if (issue) return { issue }
    return { receipt: await reconcileSavedEntry(store, command) }
  }
}

type EntryInput = { command: Command; opening?: PersonOpening; categoryId?: string; correction?: PartyCorrection }

async function reconcileEntryInput(store: LedgerStore, input: EntryInput): Promise<Entry | undefined> {
  try {
    const entries = await store.list()
    const matches = (command: Command) => entries.find(row => row.command.id === command.id &&
      JSON.stringify(normalize(row.command)) === JSON.stringify(normalize(command)))
    const receipt = matches(input.command)
    if (!receipt) return undefined
    if (input.correction && !matches(input.correction.reversal)) return undefined
    if (input.opening && !personOpeningCommands(input.opening).every(matches)) return undefined
    if (input.categoryId) {
      const links = await store.categoryAssignments?.()
      if (!links?.some(link => link.operationId === input.command.id && link.categoryId === input.categoryId)) return undefined
    }
    return receipt
  } catch {
    // Keep the original operation pending if its entire stored state cannot be verified.
    return undefined
  }
}

async function persistEntryInput(store: LedgerStore, { correction, categoryId, command, opening }: EntryInput) {
  if (correction) {
    if (!store.savePartyCorrection) throw new Error('DAILY_WEB_UPGRADE_REQUIRED')
    return store.savePartyCorrection(correction)
  }
  if (categoryId) {
    if (!store.saveCategorized) throw new Error('DAILY_WEB_UPGRADE_REQUIRED')
    return store.saveCategorized(command, categoryId)
  }
  if (!opening) throw new Error('DAILY_WEB_RESPONSE_INVALID')
  return savePersonWithOpening(store, opening)
}

async function writeBusinessEntry(store: LedgerStore, input: EntryInput, web: boolean) {
  const { command, correction } = input
  try {
    return correction ? await persistEntryInput(store, input) : await store.save(command)
  } catch (reason) {
    if (command.kind === 'businessCash' && await businessRejectionConfirmed(reason, command, correction, () => store.list(), web)) {
      throw new BusinessIntentRejected('DAILY_BUSINESS_NOT_POSTED')
    }
    throw reason
  }
}

async function saveEntryInput(store: LedgerStore, input: EntryInput, retrying: boolean): Promise<{ receipt?: Entry; issue?: LedgerKey }> {
  if (!input.categoryId && !input.opening && !input.correction) return saveWithReceipt(store, input.command, retrying)
  if (retrying) {
    const receipt = await reconcileEntryInput(store, input)
    if (receipt) return { receipt }
  }
  try {
    return { receipt: await persistEntryInput(store, input) }
  } catch (error) {
    const receipt = await reconcileEntryInput(store, input)
    if (receipt) return { receipt }
    const issue = error instanceof Error && Object.hasOwn(editableErrors, error.message) ? editableErrors[error.message] : undefined
    return { issue }
  }
}

function entryPaymentCategory(kind: Flow['kind'], payBill: boolean, loanMode: boolean) {
  if (loanMode) return 'loans'
  return payBill ? 'bills' : kind
}

function PersonOpeningFields({ t }: Readonly<{ t: (key: LedgerKey) => string }>) {
  return <>
    <label>{t('openingSource')}<select name="openingKind">
      <option value="openingPayable">{t('openingPayable')}</option>
      <option value="openingReceivable">{t('openingReceivable')}</option>
    </select></label>
    <label>{t('personOpeningOptional')}<input name="openingAmount" inputMode="decimal" maxLength={16}/></label>
  </>
}

function matchingCategoryRecord(form: FormData, records: readonly CategoryRecord[] | undefined,
  store: LedgerStore, selectedFlow: Flow | undefined, defaultCategoryId?: string) {
  const categoryId = field(form, 'categoryMasterId')
  if (categoryId === 'legacy') return undefined
  const categoryRecord = records?.find(row => row.id === categoryId && (!row.retired || row.id === defaultCategoryId))
  if (categoryId && (!categoryRecord || !store.saveCategorized ||
      (selectedFlow?.kind !== 'income' && selectedFlow?.kind !== 'expense'))) {
    throw new Error('DAILY_CATEGORY_REFERENCE_INVALID')
  }
  return categoryRecord
}

function EntryNoteFields({ t, kind, isNewRecharge, noteLabel, categorized, note }: Readonly<{
  t: (key: LedgerKey) => string; kind: Flow['kind']; isNewRecharge: boolean;
  noteLabel: 'note' | 'openingSource'; categorized: boolean; note: string | undefined
}>) {
  if (isNewRecharge) return <>
    <label>{t('rechargeName')}<input name="rechargeName" maxLength={80} required /></label>
    <label>{t('rechargeLastFour')}<input name="rechargeLastFour" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} required /></label>
  </>
  if (kind === 'budget') return null
  const title = noteLabel === 'note' && categorized ? 'entryNameNote' : noteLabel
  return <label>{t(title)}<input name="note" defaultValue={note} maxLength={240} required={noteLabel !== 'note'} /></label>
}

function EntryForm({ store, web, flow, language, onSave, onCancel, categoryLabels, categoryRecords, billRows, entries, defaultCategoryId, onRelatedSaved }: Props & Readonly<{
  defaultCategoryId?: string; onRelatedSaved?: (entry: Entry) => void; entries: readonly Entry[]; categoryLabels: readonly string[]; categoryRecords?: readonly CategoryRecord[]; billRows: readonly BillRow[]; flow: Flow; onSave: (entry: Entry, refreshStoredHistory: boolean) => void; onCancel: () => void
}>) {
  const t = text(language)
  const headingId = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  const defaults = correctionDefaults(entries, flow)
  const [wallet, setWallet] = useState<Wallet>(defaults.wallet)
  const [pending, setPending] = useState<EntryInput>()
  const [saving, setSaving] = useState(false)
  const [issue, setIssue] = useState<LedgerKey>()
  const busy = useRef(false)
  const [addCategory, setAddCategory] = useState(false)
  const fixedContext = 'shellContext' in flow ? flow.shellContext : undefined
  const [loanMode, setLoanMode] = useState(fixedContext === 'dues' || fixedContext === 'newDues')
  const [loanFlow, setLoanFlow] = useState<Flow>()
  const [entryDate, setEntryDate] = useState(() => defaults.date ?? today())
  const [relatedKind, setRelatedKind] = useState<'person' | 'bill'>()
  const [addedPersonId, setAddedPersonId] = useState('')
  const household = householdView(entries, today())
  const people = household.history.filter((command): command is Extract<Command, { kind: 'person' }> => command.kind === 'person')

  const payment = useBillPaymentSelection(flow, billRows)
  const { payBill, setPayBill, billId, setBillId, billType, setBillType, activeBill,
    singleRecharge, remainder, choosePayment, pickBill, saveLabel } = payment
  const [newBillType, setNewBillType] = useState<BillType>(billTypes[0])
  const { bill, money, noteLabel, selectWallet, categorized, isNewRecharge } =
    entryFields(flow.kind, loanMode, payBill, newBillType)
  const defaultCategory = defaults.category ?? ('budgetCategory' in flow ? flow.budgetCategory : undefined) ?? defaultEntryCategory(flow.kind)
  const paymentCategory = entryPaymentCategory(flow.kind, payBill, loanMode)
  useEffect(() => { heading.current?.focus() }, [])

  function prepareInput(element: HTMLFormElement): EntryInput {
    const form = new FormData(element)
    const paymentFlow = loanMode ? loanFlow : flow
    const selectedFlow: Flow | undefined = pickBill && !loanMode
      ? { kind: 'billPay', obligationId: billId }
      : paymentFlow
    const categoryRecord = matchingCategoryRecord(form, categoryRecords, store, selectedFlow, defaultCategoryId)
    if (field(form, 'categoryMasterId') === 'legacy' && defaults.categoryLabel) form.set('savedCategoryLabel', defaults.categoryLabel)
    if (categoryRecord) {
      // Category label is an immutable display snapshot; the stable ID lives in a sidecar table.
      form.set('categoryLabel', categoryRecord.name)
      form.delete('savedCategoryLabel')
    }
    const command = pending?.command ?? prepareEntry(selectedFlow, wallet, form, singleRecharge ? remainder : undefined)
    const original = !pending && flow.atomicEdit && 'correctionOf' in command
      ? entries.find(row => row.command.id === command.correctionOf)?.command : undefined
    if (!pending && flow.atomicEdit && (!original || !store.savePartyCorrection)) throw new Error('DAILY_CORRECTION_INVALID')
    return pending ?? { command, opening: personOpeningInput(store, command, form),
      ...(categoryRecord && { categoryId: categoryRecord.id }),
      ...(original && { correction: { replacement: command, ...(categoryRecord && { categoryId: categoryRecord.id }), reversal: {
        version: 1, id: crypto.randomUUID(), kind: 'reversal', originalId: original.id, date: original.date, note: '',
      } } }) }
  }

  async function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy.current) return
    let input: EntryInput
    try {
      input = prepareInput(event.currentTarget)
    }
    catch (error) {
      setIssue(error instanceof Error && error.message === 'DAILY_OPENING_SOURCE_REQUIRED' ? 'openingSource' : 'invalid')
      return
    }
    busy.current = true
    setPending(input)
    setSaving(true)
    setIssue(undefined)
    try {
      const result = await saveEntryInput(store, input, Boolean(pending))
      if (result.receipt) onSave(result.receipt, Boolean(input.opening || input.categoryId))
      else {
        if (result.issue) setPending(undefined)
        setIssue(result.issue ?? 'saveFailed')
      }
    } finally {
      busy.current = false
      setSaving(false)
    }
  }

  function submitLabel(deleted: Command | undefined): LedgerKey {
    if (pending) return 'retry'
    return deleted ? 'confirmDeleteEntry' : saveLabel
  }

  function renderEntryFields(deletedCommand: Command | undefined, awaitingTarget: boolean) {
    return <div className="daily-entry-fields" hidden={awaitingTarget}>
      {money && <>
        {!singleRecharge && <label>{t('amount')}<input name="amount" inputMode="decimal" maxLength={16} defaultValue={defaults.amount} required /></label>}
        {selectWallet && !isOpeningDue(loanFlow?.kind ?? '') && <label>{t(flow.kind === 'transfer' ? 'from' : 'account')}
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
      {categorized && <CustomCategoryFields language={language} categoryLabels={categoryLabels} categoryRecords={categoryRecords ?? []}
        defaultId={defaultCategoryId} defaultLabel={defaults.categoryLabel ?? ('budgetLabel' in flow ? flow.budgetLabel : undefined)} addCategory={addCategory} onToggle={() => setAddCategory(value => !value)}/>}
      {flow.kind === 'bill' && <label>{t('dueDate')}<input name="dueDate" type="date" defaultValue={today()} required /></label>}
      {flow.kind === 'billSeries' && <label>{t('monthlyAnchor')}<input name="dueDay" type="number" min={1} max={31} defaultValue={1} required /></label>}
      {deletedCommand ? <input type="hidden" name="date" value={entryDate}/> :
      flow.kind !== 'budget' && flow.kind !== 'billOccurrence' && flow.kind !== 'person' &&
        <label>{t('date')}<input name="date" type="date" value={entryDate} min={flow.atomicEdit ? defaults.date : undefined} max={today()} required onChange={event => {
          setEntryDate(event.currentTarget.value)
          setAddedPersonId('')
          setLoanFlow(undefined)
        }} /></label>}
      {!deletedCommand && <EntryNoteFields t={t} kind={flow.kind} isNewRecharge={isNewRecharge} noteLabel={noteLabel}
        categorized={categorized} note={defaults.note}/>}
      </div>
  }

  const deletedCommand = flow.kind === 'reversal' && flow.confirmDelete
    ? entries.find(entry => entry.command.id === flow.originalId)?.command : undefined
  const deletedPerson = deletedCommand && ledgerHistoryReferences(entries)(deletedCommand).person
  const awaitingTarget = (pickBill && !activeBill) || (loanMode && !loanFlow)
  return <><form className="daily-panel daily-form" data-flow={flow.kind} aria-labelledby={headingId} onSubmit={event => { void save(event) }}>
    <h2 id={headingId} tabIndex={-1} ref={heading}>{deletedCommand ? t('cancelConfirmTitle') : entryHeading(flow, t)}</h2>
    <fieldset disabled={Boolean(pending)}>
      <OpeningEntryHelp kind={flow.kind} language={language}/>
      {flow.kind === 'reversal' && <p>{t(flow.offWallet ? 'billCancel' : 'confirm')}</p>}
      {deletedCommand && <p>{[t(deletedCommand.kind), deletedPerson,
        'amountMinor' in deletedCommand && displayAmount(BigInt(deletedCommand.amountMinor), language),
        deletedCommand.date, deletedCommand.note].filter(Boolean).join(' · ')}</p>}
      {flow.kind === 'budget' && flow.addBudgetCategory && <label>{t('budgetCategoryName')}
        <input name="budgetName" maxLength={80} required />
      </label>}
      {flow.kind === 'billSeries' && <p>{t('recurringHelp')}</p>}
      {flow.kind === 'person' && <div className="daily-person-create-fields">
        <label>{t('personName')}<input name="name" maxLength={80} required autoComplete="name" /></label>
        <label>{t('personPhone')}<input name="phone" maxLength={32} type="tel" autoComplete="tel" /></label>
        {store.atomicPersonOpening && <PersonOpeningFields t={t}/>}
        <label>{t('personAddress')}<textarea name="address" maxLength={240} rows={2} autoComplete="street-address" /></label>
      </div>}
      {!fixedContext && (choosePayment || (flow.kind === 'income' && !flow.correctionOf)) && <label>{t('payCategory')}
        <select value={paymentCategory} onChange={event => {
          const choice = event.currentTarget.value
          setPayBill(choice === 'bills')
          setBillId('')
          setBillType('')
          setLoanMode(choice === 'loans')
          setLoanFlow(undefined)
          setAddedPersonId('')
        }}>
          <option value={flow.kind}>{t(flow.kind)}</option>
          {choosePayment && <option value="bills">{t('monthlyBills')}</option>}
          <option value="loans">{t('people')}</option>
        </select>
      </label>}
      {loanMode && (flow.kind === 'income' || flow.kind === 'expense') &&
        <LoanEntryFields key={entryDate + addedPersonId} initialPerson={addedPersonId} direction={flow.kind} day={entryDate} people={people} loans={household.loans}
          language={language} allowOpening={!web || store.openingBalances === true} repayOnly={fixedContext==='dues'} onSelect={setLoanFlow} onAdd={() => setRelatedKind('person')}/>}
      {pickBill && <>
        <BillPaymentPicker rows={billRows} language={language} billType={billType} billId={billId}
          onType={type => { setBillType(type); setBillId('') }} onBill={setBillId}/>
        <button type="button" onClick={() => setRelatedKind('bill')}>{t('bill')}</button>
      </>}
      {payBill && activeBill && <output>✓ {activeBill.reference || t(activeBill.billType)} · {t('outstanding')} · {displayAmount(remainder, language)}</output>}
      {renderEntryFields(deletedCommand, awaitingTarget)}
    </fieldset>
    {issue && <p role="alert">{t(issue)}</p>}
    <div className="daily-actions">
      <button type="submit" className="daily-primary" disabled={saving || awaitingTarget}>{t(submitLabel(deletedCommand))}</button>
      {!pending && <button type="button" onClick={onCancel}>{t('cancel')}</button>}
    </div>
  </form>
  {relatedKind && <RelatedEntry kind={relatedKind} language={language} store={store} onClose={() => setRelatedKind(undefined)}
    onAdded={entry => {
      onRelatedSaved?.(entry)
      setRelatedKind(undefined)
      if (entry.command.kind === 'bill') {
        setBillType(entry.command.billType)
        setBillId(entry.command.id)
      } else if (entry.command.kind === 'person') {
        setAddedPersonId(entry.command.id)
        setLoanFlow({ kind: flow.kind === 'income' ? 'borrow' : 'lend', personId: entry.command.id })
      }
    }}/>}
  </>
}

function historyCorrection(command: Command, fullCorrectionSupport: boolean): Flow | undefined {
  const correctionOf = command.id
  switch (command.kind) {
    case 'opening': return fullCorrectionSupport ? { kind: command.kind, correctionOf, wallet: command.wallet } : undefined
    case 'income':
    case 'expense':
    case 'transfer':
      return fullCorrectionSupport ? { kind: command.kind, correctionOf } : undefined
    case 'borrow':
    case 'lend':
    case 'openingReceivable':
    case 'openingPayable': return { kind: command.kind, correctionOf, personId: command.personId }
    case 'billPay': return fullCorrectionSupport ? { kind: command.kind, correctionOf, obligationId: command.obligationId } : undefined
    case 'loanRepay': return { kind: command.kind, correctionOf, obligationId: command.obligationId }
    default: return undefined
  }
}

function LedgerEntryDetails({ command, language, personLinked = false }: Readonly<{ command: Command; language: Language; personLinked?: boolean }>) {
  const t = text(language)
  return <details className="daily-entry-details">
    <summary>{t('entryDetails')}</summary>
    <dl>
      <div><dt>{t('entryReference')}</dt><dd>{command.id}</dd></div>
      {'amountMinor' in command && <div><dt>{t('amount')}</dt><dd>{displayAmount(BigInt(command.amountMinor), language)}</dd></div>}
      {'wallet' in command && <div><dt>{t('account')}</dt><dd>{t(command.wallet)}</dd></div>}
      {command.kind === 'transfer' && <div><dt>{t('from')} / {t('to')}</dt><dd>{t(command.from)} → {t(command.to)}</dd></div>}
      {personLinked && <div><dt>{t(command.kind)}</dt><dd>{command.note || '—'}</dd></div>}
      {'obligationId' in command && <div><dt>{t('outstanding')}</dt><dd>{command.obligationId}</dd></div>}
      {command.kind === 'reversal' && <div><dt>{t('reversal')}</dt><dd>{command.originalId}</dd></div>}
      {'correctionOf' in command && command.correctionOf && <div><dt>{t('correctEntry')}</dt><dd>{command.correctionOf}</dd></div>}
    </dl>
  </details>
}

function historyReferenceLabel(reference: ReturnType<ReturnType<typeof ledgerHistoryReferences>>, t: (key: LedgerKey) => string) {
  return [reference.person, reference.billType && t(reference.billType),
    reference.category && t(reference.category), reference.reference].filter(Boolean).join(' · ')
}

function isAuditEntry(command: Command, reversed: ReadonlySet<string>) {
  return command.kind === 'reversal' || reversed.has(command.id) || ('correctionOf' in command && Boolean(command.correctionOf))
}

function History({ entries, language, atomicTransactionCorrection, onPerson, onDelete, onEdit }: Readonly<{
  entries: readonly Entry[]; language: Language; atomicTransactionCorrection: boolean; onPerson: (id: string) => void; onDelete: (command: Command) => void; onEdit?: (command: Command) => void
}>) {
  const t = text(language)
  const [query, setQuery] = useState('')
  const [from, setFrom] = useState('')
  const [through, setThrough] = useState('')
  const [auditOnly, setAuditOnly] = useState(false)
  const [visible, setVisible] = useState(20)
  const [browserPrinting, setBrowserPrinting] = useState(false)
  useEffect(() => {
    // Browser print snapshots the document synchronously after beforeprint.
    // The in-app Print/Export commands build a separate full document on demand.
    const prepare = () => flushSync(() => setBrowserPrinting(true))
    const release = () => flushSync(() => setBrowserPrinting(false))
    window.addEventListener('beforeprint', prepare)
    window.addEventListener('afterprint', release)
    return () => {
      window.removeEventListener('beforeprint', prepare)
      window.removeEventListener('afterprint', release)
    }
  }, [])
  const reversed = new Set(entries.flatMap(({ command }) => command.kind === 'reversal' ? [command.originalId] : []))
  // Normal history and its opening/closing totals must use the same effective transactions.
  // Keep immutable original/reversal pairs only in the separately selected audit view.
  const displayEntries = auditOnly ? entries : effectiveLedgerEntries(entries)
  const period = ledgerPeriod(ledgerRows(displayEntries), from, through)
  const earnings = { income: 0n, expense: 0n }
  const months = new Map<string, Entry[]>()
  for (const entry of displayEntries) {
    const date = entry.command.date
    if ((from && date < from) || (through && date > through)) continue
    const month = date.slice(0, 7)
    const group = months.get(month)
    if (group) group.push(entry)
    else months.set(month, [entry])
  }
  for (const [month, records] of months) {
    const totals = summarize(records, recurringDueDate(month, 31)).month
    earnings.income += totals.income
    earnings.expense += totals.expense
  }
  const needle = query.trim().toLocaleLowerCase(locale[language])
  const references = ledgerHistoryReferences(entries)
  const rows = period.rows.map(row => {
    const reference = references(row.command)
    return { ...row, person: reference.person, personId: reference.personId, description: historyReferenceLabel(reference, t) }
  })
    .filter(({ command }) => !auditOnly || isAuditEntry(command, reversed))
    .filter(({ command, description }) => [command.date, t(command.kind), command.note, description,
      'categoryLabel' in command ? command.categoryLabel : ''].join(' ').toLocaleLowerCase(locale[language]).includes(needle))
  const corrected = new Set(entries.flatMap(({ command }) => 'correctionOf' in command ? [command.correctionOf] : []))
  const linked = new Set(entries.flatMap(({ command }) => command.kind === 'loanRepay' && !reversed.has(command.id) ? [command.obligationId] : []))
  const money = (value: bigint) => displayAmount(value, language)
  const dates = new Intl.DateTimeFormat(locale[language], { dateStyle: 'medium', timeZone: 'UTC' })
  function canEdit(command: Command) {
    return Boolean(onEdit && !reversed.has(command.id) && !corrected.has(command.id) && !linked.has(command.id) &&
      historyCorrection(command, atomicTransactionCorrection) &&
      (atomicTransactionCorrection || references(command).personId))
  }
  function linkedAmount(amount: bigint, personId?: string) {
    if (!amount) return '—'
    const formatted = money(amount)
    return personId ? <button type="button" onClick={() => onPerson(personId)}>{formatted}</button> : formatted
  }
  const historyDocument = () => ({
    name: t('history'), from: from || period.rows[0].command.date, to: through || period.rows.at(-1)!.command.date,
    headings: [t('date'), t('descriptionColumn'), t('creditColumn'), t('debitColumn'), t('runningColumn')],
    rows: rows.map(row => [row.command.date, row.person || [t(row.command.kind), row.command.note, row.description].filter(Boolean).join(' · '),
      row.credit ? money(row.credit) : '—', row.debit ? money(row.debit) : '—', money(row.balance)]),
    totals: [t('periodTotals'), t('opening') + ': ' + money(period.opening),
      t('creditColumn') + ': ' + money(period.credit), t('debitColumn') + ': ' + money(period.debit),
      t('closingColumn') + ': ' + money(period.closing),
      ...(rows.length !== period.rows.length ? [t('filteredTotals'),
        t('creditColumn') + ': ' + money(rows.reduce((sum, row) => sum + row.credit, 0n)),
        t('debitColumn') + ': ' + money(rows.reduce((sum, row) => sum + row.debit, 0n))] : [])],
  })
  return <section className="daily-panel daily-print-ledger" aria-label={t('history')}>
    <h2>{t('history')}</h2>
    <dl className="daily-ledger-totals" aria-label={t('periodTotals')}>
      <div><dt>{t('opening')}</dt><dd>{money(period.opening)}</dd></div>
      <div><dt>{t('creditColumn')}</dt><dd>{money(period.credit)}</dd></div>
      <div><dt>{t('debitColumn')}</dt><dd>{money(period.debit)}</dd></div>
      <div><dt>{t('closingColumn')}</dt><dd>{money(period.closing)}</dd></div>
      <div><dt>{t('totalIncome')}</dt><dd>{money(earnings.income)}</dd></div>
      <div><dt>{t('totalExpense')}</dt><dd>{money(earnings.expense)}</dd></div>
    </dl>
    {(from || through) && <p>{t('periodTotals')} · {from || '—'} – {through || '—'}</p>}
    <div className="daily-ledger-controls daily-ledger-filters">
      <label>{t('periodFrom')}<input type="date" value={from} max={through || undefined}
        onChange={event => { setFrom(event.currentTarget.value); setVisible(20) }}/></label>
      <label>{t('periodThrough')}<input type="date" value={through} min={from || undefined}
        onChange={event => { setThrough(event.currentTarget.value); setVisible(20) }}/></label>
      <label>{t('search')}<input type="search" value={query} onChange={event => { setQuery(event.target.value); setVisible(20) }}/></label>
      <label className="daily-audit-filter"><input type="checkbox" checked={auditOnly} onChange={event => { setAuditOnly(event.currentTarget.checked); setVisible(20) }}/><span>{t('auditOnly')}</span></label>
    </div>
    {!rows.length && <p>{t('empty')}</p>}
    <section className="daily-history-scroll" aria-label={t('allHistory')}><table className="daily-ledger-table">
      <thead><tr>{(['date', 'descriptionColumn', 'creditColumn', 'debitColumn', 'runningColumn', 'editColumn', 'deleteColumn'] as const)
        .map(key => <th key={key} scope="col">{t(key)}</th>)}</tr></thead>
      <tbody>{(browserPrinting ? rows : rows.slice(0, visible)).map(({ command, credit, debit, opening, balance, description, person, personId }, index) => <tr key={command.id} className={index >= visible ? 'daily-print-only' : undefined}>
        <td><time dateTime={command.date}>{dates.format(new Date(command.date))}</time></td>
        <td><div className="daily-history-description">{personId && person ?
          <button type="button" onClick={() => onPerson(personId)}>{person}</button> :
          <><strong>{t(command.kind)}</strong>{command.note && <span>{command.note}</span>}{description && <span>{description}</span>}</>}
          {'categoryLabel' in command && command.categoryLabel && <small>{command.categoryLabel}</small>}<LedgerEntryDetails command={command} language={language} personLinked={Boolean(personId)}/></div></td>
        <td className="daily-ledger-number" data-label={t('creditColumn')}>{linkedAmount(credit, personId)}</td>
        <td className="daily-ledger-number" data-label={t('debitColumn')}>{linkedAmount(debit, personId)}</td>
        <td className="daily-ledger-number" data-label={t('runningColumn')}><details className="daily-entry-details">
          <summary>{money(balance)}</summary>
          <span>{money(opening)} + {money(credit)} − {money(debit)} = {money(balance)}</span>
        </details></td>
        <td><button type="button" aria-label={t('editColumn')} disabled={!canEdit(command)} onClick={() => onEdit?.(command)}><Pencil size={16} aria-hidden="true"/></button></td>
        <td><button type="button" aria-label={t('reversal')} disabled={command.kind === 'reversal' || reversed.has(command.id) || linked.has(command.id)}
          onClick={() => onDelete(command)}><Trash2 size={16} aria-hidden="true"/></button></td>
      </tr>)}</tbody>
    </table></section>
    <LedgerDocumentActions language={language} empty={!rows.length} document={historyDocument} downloadLabel="exportHistory" printLabel="printHistory"/>
    {visible < rows.length && <button type="button" className="daily-ledger-controls" onClick={() => setVisible(value => value + 20)}>{t('more')}</button>}
  </section>
}

type BudgetRow = ReturnType<typeof budgets>[number]

const budgetIcons = {
  food: <Utensils size={23}/>, monthlyBillBudget: <ReceiptText size={23}/>, travel: <Plane size={23}/>,
  health: <HeartPulse size={23}/>, education: <GraduationCap size={23}/>, home: <House size={23}/>,
  other: <WalletCards size={23}/>,
}

function budgetIcon(row: BudgetRow) {
  if (!row.name) return budgetIcons[row.category]
  if (/shopping|কেনাকাটা|खरीदारी/iu.test(row.name)) return <ShoppingBag size={23}/>
  if (/entertainment|বিনোদন|मनोरंजन/iu.test(row.name)) return <Clapperboard size={23}/>
  if (/emi|loan|ঋণ|किस्त/iu.test(row.name)) return <Coins size={23}/>
  return budgetIcons.other
}

function BudgetHero({ limit, actual, language, yearly }: Readonly<{
  limit: bigint; actual: bigint; language: Language; yearly: boolean
}>) {
  const t = text(language)
  const percent = limit > 0n && actual > 0n ? (actual * 100n + limit / 2n) / limit : 0n
  const fill = Number(percent > 100n ? 100n : percent)
  const remaining = limit - actual
  const balanceLabel = remaining < 0n ? 'over' : 'unusedBudget'
  const amounts = [
    { key: 'planned', icon: Target, amount: limit },
    { key: 'spent', icon: WalletCards, amount: actual },
    { key: balanceLabel, icon: Coins, amount: remaining < 0n ? -remaining : remaining },
  ] as const
  return <section className="daily-budget-hero" aria-label={t('budgetStatus')}>
    <div className="daily-budget-hero-main">
      <div className="daily-budget-ring">
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <circle className="daily-ring-track" cx="60" cy="60" r="51"/>
          <circle className="daily-ring-fill" cx="60" cy="60" r="51" pathLength="100" strokeDasharray={fill + ' 100'} transform="rotate(-90 60 60)"/>
        </svg>
        <div><strong>{limit > 0n ? new Intl.NumberFormat(locale[language], { style: 'percent' }).format(Number(percent) / 100) : '—'}</strong><span>{t('spent')}</span></div>
      </div>
      <dl className="daily-budget-totals">
        {amounts.map(({ key, icon: Icon, amount }) => <div key={key}>
          <dt><Icon size={20} aria-hidden="true"/>{t(key)}</dt>
          <dd>{displayAmount(amount, language)}</dd>
        </div>)}
      </dl>
    </div>
    <div className="daily-budget-status">
      <div><strong>{t('budgetStatus')}</strong><span>{displayAmount(actual, language)} / {displayAmount(limit, language)}</span></div>
      <BudgetMeter limit={limit} actual={actual} language={language}/>
      {yearly && <small>{t('budgetForecast')}</small>}
    </div>
  </section>
}

function BudgetCategoryButton({ row, language, onSelect }: Readonly<{
  row: BudgetRow; language: Language; onSelect: (key: string) => void
}>) {
  const name = row.name || label(language, row.category)
  const actual = displayAmount(row.actual, language)
  return <button className="daily-budget-row" type="button" onClick={() => onSelect(row.key)} aria-label={name}>
    <span className="daily-budget-row-name"><span aria-hidden="true">{budgetIcon(row)}</span><span>
      <strong>{name}</strong><small>{actual} / {displayAmount(row.limit ?? 0n, language)}</small>
    </span></span>
    <BudgetMeter limit={row.limit ?? 0n} actual={row.actual} language={language}/>
    <span>{actual}</span>
  </button>
}

function BudgetMonthBreakdown({ months, category, language, onSelect }: Readonly<{
  months: ReturnType<typeof budgetYearMonths>; category: string; language: Language; onSelect: (month: string) => void
}>) {
  const format = new Intl.DateTimeFormat(locale[language], { month: 'long', timeZone: 'UTC' })
  return <ul className="daily-breakdown">{months.map(({ month, forecast, rows }) => {
    const row = rows.find(item => item.key === category)
    return <li key={month}>
      <button type="button" disabled={forecast || !row} onClick={() => onSelect(month)}>
        {format.format(new Date(month + '-01'))}
      </button>
      <strong>{displayAmount(row?.actual ?? 0n, language)} / {displayAmount(row?.limit ?? 0n, language)}</strong>
    </li>
  })}</ul>
}

function BudgetPanel({ initialMonth, entries, language, category, onCategory, onPlan, onAdd, onSpend, categoryMaster, onCategoryUpdated }: Readonly<{
  initialMonth?: string; entries: readonly Entry[]; language: Language; category?: string; onCategory: (category?: string) => void;
  onPlan: (row: BudgetRow) => void; onAdd: () => void; onSpend: (row: BudgetRow) => void;
  categoryMaster?: CategoryStore; onCategoryUpdated: () => void
}>) {
  const t = text(language)
  const currentDay = today()
  const currentMonth = currentDay.slice(0, 7)
  const [month, setMonth] = useState(initialMonth ?? currentMonth)
  const [year, setYear] = useState(currentMonth.slice(0, 4))
  const [yearly, setYearly] = useState(false)
  const day = month === currentMonth ? currentDay : recurringDueDate(month, 31)
  const months = yearly ? budgetYearMonths(entries, year, currentDay) : []
  const rows = yearly ? yearlyBudgets(months) : budgets(entries, day)
  const selected = rows.find(row => row.key === category)
  const total = rows.reduce((sum, row) => sum + (row.limit ?? 0n), 0n)
  const spent = rows.reduce((sum, row) => sum + row.actual, 0n)
  const editable = !yearly && month === currentMonth
  const years = [...new Set([currentMonth.slice(0, 4), ...entries.map(row => row.command.date.slice(0, 4))])].sort((a, b) => b.localeCompare(a))
  return <section className="daily-budget-dashboard">
    <h1>{t('budget')}</h1>
    <div className="daily-budget-controls">
      <div className="daily-period-toggle">
        <button type="button" aria-pressed={!yearly} onClick={() => { setYearly(false); onCategory(undefined) }}><CalendarDays size={18} aria-hidden="true"/>{t('budgetMonth')}</button>
        <button type="button" aria-pressed={yearly} onClick={() => { setYearly(true); onCategory(undefined) }}><CalendarRange size={18} aria-hidden="true"/>{t('budgetYear')}</button>
      </div>
      {yearly ? <select aria-label={t('budgetYear')} value={year} onChange={event => setYear(event.currentTarget.value)}>
        {years.map(value => <option key={value}>{value}</option>)}
      </select> : <input type="month" aria-label={t('budgetMonth')} value={month} max={currentMonth} onChange={event => {
        const value = event.currentTarget.value
        if (validDate(value + '-01') && value <= currentMonth) setMonth(value)
      }}/>}
    </div>
    <BudgetHero limit={total} actual={spent} language={language} yearly={yearly && year === currentMonth.slice(0, 4)}/>
    <div className="daily-budget-category-heading">
      <h2>{t('budgetCategories')}</h2>
      {editable && <button type="button" onClick={onAdd}><Plus size={21} aria-hidden="true"/>{t('addCategory')}</button>}
    </div>
    <div className="daily-budget-list">{rows.map(row =>
      <BudgetCategoryButton key={row.key} row={row} language={language} onSelect={onCategory}/>)}</div>
    <LedgerDocumentActions language={language} empty={!rows.length} document={() => {
      const from = yearly ? year + '-01-01' : month + '-01'
      const yearEnd = year === currentMonth.slice(0, 4) ? currentDay : year + '-12-31'
      const to = yearly ? yearEnd : day
      const amount = (value: bigint) => displayAmount(value, language)
      return {
        name: t('budget'), from, to,
        headings: [t('category'), t('budget'), t('expense'), t('remaining')],
        rows: rows.map(row => [row.name || t(row.category), row.limit === undefined ? '—' : amount(row.limit),
          amount(row.actual), row.limit === undefined ? '—' : amount(row.limit - row.actual)]),
        totals: [t('budget'), amount(total), t('expense'), amount(spent), t('remaining'), amount(total - spent)],
      }
    }}/>
    <BudgetDetails row={selected} day={day} entries={entries} language={language}
      months={months} editable={editable} onClose={() => onCategory(undefined)} onPlan={onPlan} onSpend={onSpend}
      onMonth={period => { setMonth(period); setYearly(false) }}/>
    {editable && categoryMaster && <CategoryMasterPanel master={categoryMaster} language={language}
      onUpdated={onCategoryUpdated}/>}
  </section>
}

function BudgetDetails({ row, day, entries, language, months, editable, onClose, onPlan, onMonth, onSpend }: Readonly<{
  row?: BudgetRow; day: string; entries: readonly Entry[]; language: Language; months: ReturnType<typeof budgetYearMonths>
  editable: boolean; onClose: () => void; onPlan: (row: BudgetRow) => void; onMonth: (month: string) => void; onSpend: (row: BudgetRow) => void
}>) {
  const t = text(language)
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const open = Boolean(row)
  useEffect(() => {
    const element = dialog.current
    if (!element) return
    if (open && !element.open) element.showModal?.()
    if (!open && element.open) element.close?.()
  }, [open])
  const title = row ? row.name || t(row.category) : t('budget')
  return <dialog className="daily-detail-dialog" ref={dialog} aria-labelledby={titleId} onClose={onClose}
    open={open && typeof HTMLDialogElement !== 'undefined' && !HTMLDialogElement.prototype.showModal ? true : undefined}>
    <div className="daily-section-heading">
      <h2 id={titleId}>{title}</h2>
      <button type="button" onClick={onClose}>{t('cancel')}</button>
    </div>
    {row && <>
      <BudgetChartAmounts limit={row.limit ?? 0n} actual={row.actual} language={language}/>
      {months.length > 0 ? <BudgetMonthBreakdown months={months} category={row.key} language={language} onSelect={onMonth}/>
        : <BudgetEntries entries={entries} day={day} row={row} language={language}/>}
      <LedgerDocumentActions language={language} document={() => {
        const amount = (value: bigint) => displayAmount(value, language)
        const yearly = months.length > 0
        const year = months[0]?.month.slice(0, 4)
        const yearEnd = year === today().slice(0, 4) ? today() : year + '-12-31'
        return {
          name: t('budget') + ' · ' + title,
          from: yearly ? months[0].month + '-01' : day.slice(0, 7) + '-01',
          to: yearly ? yearEnd : day,
          headings: yearly ? [t('date'), t('budget'), t('expense')] : [t('date'), t('descriptionColumn'), t('expense')],
          rows: yearly ? months.map(({ month, rows }) => {
            const selected = rows.find(item => item.key === row.key)
            return [month, selected?.limit === undefined ? '—' : amount(selected.limit), selected ? amount(selected.actual) : '—']
          }) : budgetTransactions(entries, day, row.key).map(item => [item.command.date,
            item.command.note || (item.billType ? t(item.billType) : item.name || title), amount(item.amount)]),
          totals: [t('budget'), row.limit === undefined ? '—' : amount(row.limit), t('expense'), amount(row.actual)],
        }
      }}/>
      {editable && <button type="button" className="daily-primary" onClick={() => onPlan(row)}>{t('plan')} · {title}</button>}
      {editable && <button type="button" onClick={() => onSpend(row)}>{t('expense')} · {title}</button>}
    </>}
  </dialog>
}

function BudgetEntries({ entries, day, row, language }: Readonly<{
  entries: readonly Entry[]; day: string; row: BudgetRow; language: Language
}>) {
  const t = text(language)
  const title = row.name || t(row.category)
  return <>
    <ul className="daily-breakdown">{budgetBreakdown(entries, day, row.key).map(([key, item]) =>
      <li key={key}><span>{item.billType ? t(item.billType) : item.name || title}</span><strong>{displayAmount(item.amount, language)}</strong></li>)}</ul>
    <ul className="daily-breakdown">{budgetTransactions(entries, day, row.key).map(item =>
      <li key={item.command.id}>
        <span><time dateTime={item.command.date}>{item.command.date}</time> · {item.command.note || (item.billType ? t(item.billType) : item.name || title)}</span>
        <strong>{displayAmount(item.amount, language)}</strong>
      </li>)}</ul>
  </>
}

function BudgetMeter({ limit, actual, language }: Readonly<{ limit: bigint; actual: bigint; language: Language }>) {
  return <progress className="daily-budget-meter" max={Number(limit > 0n ? limit : 1n)}
    value={Number(limit > 0n && actual > 0n ? actual : 0n)} aria-label={text(language)('spent')}/>
}

function HomeBudget({ rows, language, onOpen }: Readonly<{
  rows: ReturnType<typeof budgets>; language: Language; onOpen: () => void
}>) {
  const t = text(language)
  const chart = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const limit = rows.reduce((sum, row) => sum + (row.limit ?? 0n), 0n)
  const actual = rows.reduce((sum, row) => sum + row.actual, 0n)
  return <section className="daily-home-card daily-home-budget">
    <button type="button" onClick={onOpen} aria-label={t('budget')}><CalendarDays aria-hidden="true"/>{t('budget')} ›</button>
    <dl className="daily-hero-amounts">
      <div><dt>{t('planned')}</dt><dd>{displayAmount(limit, language)}</dd></div>
      <div><dt>{t('spent')}</dt><dd>{displayAmount(actual, language)}</dd></div>
      <div><dt>{t(actual > limit ? 'over' : 'unusedBudget')}</dt><dd>{displayAmount(actual > limit ? actual - limit : limit - actual, language)}</dd></div>
    </dl>
    <button type="button" aria-label={t('budgetGraph')} onClick={() => chart.current?.showModal()}>
      <BudgetMeter limit={limit} actual={actual} language={language}/>
    </button>
    <dialog ref={chart} className="daily-detail-dialog daily-budget-chart" aria-labelledby={titleId}>
      <div className="daily-section-heading">
        <h2 id={titleId}>{t('budgetGraph')}</h2>
        <button type="button" onClick={() => chart.current?.close()}>{t('cancel')}</button>
      </div>
      <BudgetChartAmounts limit={limit} actual={actual} language={language}/>
      {rows.map(row => <section key={row.key} className="daily-household-record">
        <h3>{row.name || t(row.category)}</h3>
        <BudgetChartAmounts limit={row.limit ?? 0n} actual={row.actual} language={language}/>
      </section>)}
    </dialog>
  </section>
}

function HomeIcon({ children }: Readonly<{ children: ReactNode }>) {
  return <span className="daily-home-icon" aria-hidden="true">{children}</span>
}

function HomeDate({ day, max, language, onSelect }: Readonly<{
  day: string; max: string; language: Language; onSelect: (date: string) => void
}>) {
  const t = text(language)
  const title = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const [draft, setDraft] = useState(day)
  const formatted = new Intl.DateTimeFormat(locale[language], { day: '2-digit', month: 'short', timeZone: 'UTC' }).format(new Date(day))
  return <div className="daily-home-heading">
    <h1 className="daily-home-heading-name">{t('title')}</h1>
    <label className="daily-home-month">{t('budgetMonth')}<input type="month" value={day.slice(0, 7)} max={max.slice(0, 7)}
      onChange={event => {
        const month = event.currentTarget.value
        if (validDate(month + '-01') && month <= max.slice(0, 7)) onSelect(month === max.slice(0, 7) ? max : recurringDueDate(month, 31))
      }}/></label>
    <button type="button" className="daily-home-date" onClick={() => {
      setDraft(day)
      dialog.current?.showModal()
    }}><time dateTime={day}>{formatted}</time><CalendarDays aria-hidden="true" size={19}/></button>
    <dialog ref={dialog} className="daily-detail-dialog" aria-labelledby={title}>
      <form onSubmit={event => {
        event.preventDefault()
        if (!validDate(draft) || draft > max) return
        onSelect(draft)
        dialog.current?.close()
      }}>
        <h2 id={title}>{t('date')}</h2>
        <label>{t('date')}<input type="date" value={draft} max={max} required onChange={event => setDraft(event.currentTarget.value)}/></label>
        <div className="daily-actions">
          <button type="button" onClick={() => dialog.current?.close()}>{t('cancel')}</button>
          <button type="submit">{t('showDate')}</button>
        </div>
      </form>
    </dialog>
  </div>
}

function HomeBalances({ entries, day, historical, language }: Readonly<{
  entries: readonly Entry[]; day: string; historical: boolean; language: Language
}>) {
  const t = text(language)
  const { balance, month, day: daily } = summarize(entries, day)
  const previous = new Date(day)
  previous.setUTCDate(previous.getUTCDate() - 1)
  const opening = historical ? summarize(entries, previous.toISOString().slice(0, 10)).balance : undefined
  return <>
    <section className="daily-home-card daily-home-balance">
      <div className="daily-home-total"><HomeIcon><Coins/></HomeIcon>
        <div>{t('balance')}<strong className="daily-balance">{displayAmount(balance.cash + balance.bank, language)}</strong></div>
      </div>
      <dl className="daily-home-pair">
        <div><dt><HomeIcon><WalletCards/></HomeIcon>{t('cash')}</dt><dd>{displayAmount(balance.cash, language)}</dd></div>
        <div><dt><HomeIcon><Landmark/></HomeIcon>{t('bank')}</dt><dd>{displayAmount(balance.bank, language)}</dd></div>
      </dl>
    <dl className="daily-home-kpis">
      <div className="daily-home-card"><dt><HomeIcon><TrendingUp/></HomeIcon>{t('monthIn')}</dt><dd>{displayAmount(month.income, language)}</dd></div>
      <div className="daily-home-card"><dt><HomeIcon><TrendingDown/></HomeIcon>{t('monthOut')}</dt><dd>{displayAmount(month.expense, language)}</dd></div>
    </dl>
    </section>
    {opening && <section className="daily-home-card">
      <h2>{t('daySummary')}</h2>
      <dl className="daily-home-date-details">
        <div><dt>{t('opening')} · {t('cash')}</dt><dd>{displayAmount(opening.cash, language)}</dd></div>
        <div><dt>{t('opening')} · {t('bank')}</dt><dd>{displayAmount(opening.bank, language)}</dd></div>
        <div><dt>{t('dayIncome')}</dt><dd>{displayAmount(daily.income, language)}</dd></div>
        <div><dt>{t('dayExpense')}</dt><dd>{displayAmount(daily.expense, language)}</dd></div>
        <div><dt>{t('closing')} · {t('cash')}</dt><dd>{displayAmount(balance.cash, language)}</dd></div>
        <div><dt>{t('closing')} · {t('bank')}</dt><dd>{displayAmount(balance.bank, language)}</dd></div>
      </dl>
    </section>}
  </>
}

function BankSavings({ entries, day, language, onSet }: Readonly<{
  entries: readonly Entry[]; day: string; language: Language; onSet?: () => void
}>) {
  const t = text(language)
  const { balance } = summarize(entries, day)
  const latest = entries.find(({ command }) => command.kind === 'bankSavings' && command.date <= day)
  const planned = latest?.command.kind === 'bankSavings' ? BigInt(latest.command.amountMinor) : 0n
  const available = balance.bank > 0n ? balance.bank : 0n
  const savings = planned < available ? planned : available
  return <section className="daily-home-card daily-savings-overview">
    <h2><HomeIcon><Target/></HomeIcon>{t('savingsTitle')}</h2>
    <p>{t('bankSavings')} · {displayAmount(savings, language)}</p>
    {onSet && <button type="button" className="daily-home-primary" onClick={onSet}>{t('setBankSavings')}</button>}
  </section>
}

function HomeObligations({ entries, day, language, navigate }: Readonly<{
  entries: readonly Entry[]; day: string; language: Language; navigate: (page: LedgerPage) => void
}>) {
  const t = text(language)
  const amount = (value: bigint) => displayAmount(value, language)
  const { billRows, loans } = householdView(entries, day)
  const issuedBills = billRows.filter(row => !row.reversed)
  const outstandingBills = issuedBills.reduce((sum, row) => sum + BigInt(row.amountMinor) - row.paid, 0n)
  const bills = issuedBills.filter(row => row.dueDate.startsWith(day.slice(0, 7)))
  const total = bills.reduce((sum, row) => sum + BigInt(row.amountMinor), 0n)
  const paid = bills.reduce((sum, row) => sum + row.paid, 0n)
  const due = (kind: 'lend' | 'borrow') => loans.filter(row => !row.reversed && loanDirection(row.command.kind) === kind)
    .reduce((sum, row) => sum + BigInt(row.command.amountMinor) - row.paid, 0n)
  return <>
    <section className="daily-home-card daily-dues-overview">
      <h2><HomeIcon><Users/></HomeIcon>{t('allDues')}</h2>
      <dl className="daily-home-pair">
        <div><dt>{t('iReceive')}</dt><dd>{amount(due('lend'))}</dd></div>
        <div><dt>{t('iPay')}</dt><dd>{amount(due('borrow') + outstandingBills)}</dd></div>
      </dl>
      <button type="button" className="daily-home-primary" onClick={() => navigate('people')}>{t('peopleTab')} →</button>
    </section>
    <section className="daily-home-card daily-bill-overview" aria-label={t('monthlyBills')}>
      <h2><HomeIcon><ReceiptText/></HomeIcon>{t('monthlyBills')}</h2>
      <dl className="daily-home-pair">
        <div><dt><HomeIcon><CircleCheck/></HomeIcon>{t('paid')}</dt><dd>{amount(paid)} / {amount(total)}</dd></div>
        <div><dt><HomeIcon><CircleAlert/></HomeIcon>{t('outstanding')}</dt><dd>{amount(total - paid)}</dd></div>
      </dl>
      {total > 0n && <progress className="daily-bill-progress" max={Number(total)} value={Number(paid)} aria-label={t('paid')}/>}
      <button type="button" className="daily-home-primary" onClick={() => navigate('bills')}>{t('billsTab')} →</button>
    </section>

  </>
}

function HomeRecent({ entries, day, language, onOpen }: Readonly<{
  entries: readonly Entry[]; day: string; language: Language; onOpen: () => void
}>) {
  const t = text(language)
  const asOf = entries.filter(row => row.command.date <= day)
  const references = ledgerHistoryReferences(asOf)
  const recent = ledgerRows(asOf).slice(-3).reverse()
  return <section className="daily-home-card">
    <h2><HomeIcon><Clock3/></HomeIcon>{t('recentEntries')}</h2>
    {recent.length ? <ul className="daily-history daily-recent-compact">{recent.map(({ command, credit, debit }) => {
      const linkedName = historyReferenceLabel(references(command), t)
      const categoryName = 'categoryLabel' in command ? command.categoryLabel : undefined
      const primary = linkedName || command.note?.trim() || categoryName || t(command.kind)
      return <li key={command.id}>
        <time dateTime={command.date}>{command.date.split('-').reverse().join('/')}</time>
        <span className="daily-recent-description" title={primary}>{primary}</span>
        <strong className="daily-recent-amount">{displayAmount(credit - debit, language)}</strong>
      </li>
    })}</ul>
      : <div className="daily-home-empty"><HomeIcon><ListChecks/></HomeIcon><p>{t('empty')}</p></div>}
    <button type="button" className="daily-home-primary" onClick={onOpen}>{t('allHistory')} →</button>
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

function LedgerReports({ entries, language, day, categoryRecords, categoryAssignments }: Readonly<{
  entries: readonly Entry[]; language: Language; day: string;
  categoryRecords: readonly CategoryRecord[]; categoryAssignments: readonly CategoryAssignment[]
}>) {
  const t = text(language)
  const [period, setPeriod] = useState(day.slice(0, 7))
  const [yearly, setYearly] = useState(false)
  const [year, setYear] = useState(day.slice(0, 4))
  const end = recurringDueDate(period, 31)
  const cutoff = period === day.slice(0, 7) ? day : end
  const categoryRows = budgets(entries, cutoff).filter(row => row.actual !== 0n)
  const stableRows = categoryTotals(entries, period, categoryRecords, categoryAssignments)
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
  const yearRows = yearly ? yearlyBudgets(budgetYearMonths(entries, year, day)) : []
  const money = (amount: bigint) => displayAmount(amount, language)
  const report = () => yearly ? {
    name: t('reportsTab'), from: year + '-01-01', to: year === day.slice(0, 4) ? day : year + '-12-31',
    headings: [t('budgetCategories'), t('monthOut'), t('budget')],
    rows: yearRows.map(row => [row.name || t(row.category), money(row.actual), money(row.limit ?? 0n)]),
    totals: [money(yearRows.reduce((total, row) => total + row.actual, 0n))],
  } : {
    name: t('reportsTab'), from: period + '-01', to: cutoff,
    headings: [t('descriptionColumn'), t('amount')],
    rows: [
      ...categoryRows.map(row => [row.name || t(row.category), money(row.actual)]),
      ...stableRows.map(row => [row.parent ? row.parent + ' › ' + row.name : row.name, money(row.amount)]),
      ...weeks.map(({ amount }, index) => [t('week') + ' ' + (index + 1), money(amount)]),
    ],
    totals: [t('monthIn') + ': ' + money(month.income), t('monthOut') + ': ' + money(month.expense)],
  }
  return <section className="daily-panel daily-report-page">
    <h1>{t('reportsTab')}</h1>
    <div className="daily-period-toggle">
      <button type="button" aria-pressed={!yearly} onClick={() => setYearly(false)}>{t('budgetMonth')}</button>
      <button type="button" aria-pressed={yearly} onClick={() => setYearly(true)}>{t('budgetYear')}</button>
    </div>
    {yearly ? <>
      <select aria-label={t('budgetYear')} value={year} onChange={event => setYear(event.target.value)}>
        {Array.from(new Set([day.slice(0, 4), ...entries.map(({ command }) => command.date.slice(0, 4))])).sort((a, b) => b.localeCompare(a)).map(value => <option key={value}>{value}</option>)}
      </select>
      <h2>{t('budgetCategories')}</h2>
      <ul className="daily-history">{yearRows.map(row =>
        <li key={row.key}><span>{row.name || t(row.category)}</span><strong>{displayAmount(row.actual, language)} / {displayAmount(row.limit ?? 0n, language)}</strong>
          <BudgetMeter actual={row.actual} limit={row.limit ?? 0n} language={language}/></li>)}</ul>
    </> : <>
    <label>{t('reportMonth')}<input type="month" value={period} max={day.slice(0, 7)}
      onChange={event => { if (event.target.value) setPeriod(event.target.value) }}/></label>
    <div className="daily-page-summary">
      <p>{t('monthIn')} · {displayAmount(month.income, language)}</p>
      <p>{t('monthOut')} · {displayAmount(month.expense, language)}</p>
    </div>
    {stableRows.length > 0 && <section aria-label={t('customCategory')}>
      <h2>{t('customCategory')}</h2>
      <ul className="daily-history">{stableRows.map(row => <li key={row.id}>
        <span>{row.parent ? row.parent + ' › ' : ''}{row.name}</span>
        <strong>{displayAmount(row.amount, language)}</strong>
      </li>)}</ul>
    </section>}
    {categoryRows.length > 0 && <ul className="daily-history">{categoryRows.map(row =>
      <li key={row.key}><span>{row.name || t(row.category)}</span><strong>{displayAmount(row.actual, language)}</strong></li>)}</ul>}
    <ol className="daily-report-weeks">{weeks.map(({ startDay, amount }, index) => {
      const weekLabel = t('week') + ' ' + (index + 1)
      return <li key={startDay}>
        <span>{weekLabel} · {displayAmount(amount, language)}</span>
        <progress max={Number(peak)} value={Number(amount < 0n ? -amount : amount)} aria-label={weekLabel}/>
      </li>
    })}</ol>
    </>}
    <LedgerDocumentActions document={report} language={language}/>
  </section>
}

function opensEntryModal(flow: Flow | undefined) {
  return flow?.kind === 'income' || flow?.kind === 'expense' || (flow?.kind === 'reversal' && Boolean(flow.confirmDelete))
}

const ledgerPages = ['home','budget','bills','people','reports','history','business','savings','categories','balances'] as const satisfies readonly LedgerPage[]

function currentLocation(): LedgerLocation {
  const state = window.history.state as {khataView?:unknown; dailyLocation?:LedgerLocation}|null
  const route = state?.khataView==='daily' ? state.dailyLocation : undefined
  return route && ledgerPages.includes(route.page) ? route : {page:'home'}
}

function useLedgerNavigation(inApp: boolean) {
  const [location, setLocation] = useState<LedgerLocation>(() => inApp ? currentLocation() : {page:'home'})
  useEffect(() => {
    if (!inApp) return
    const pop = () => setLocation(currentLocation())
    window.addEventListener('popstate', pop)
    return () => window.removeEventListener('popstate', pop)
  }, [inApp])
  function open(page:LedgerPage, section?:LedgerSection) {
    if (page===location.page && section===location.section) return
    const next = {page, section}
    if (inApp) window.history.pushState({khataView:'daily',dailyLocation:next}, '')
    setLocation(next)
  }
  return {location, open}
}

export default function DailyLedger({ store, language, shell, shellView: Shell, preview = false, web = false, separateBackup = false, shareMonthlyReport }: Props) {
  const t = text(language)
  const [entries, setEntries] = useState<readonly Entry[] | 'failed'>()
  const [attempt, setAttempt] = useState(0)
  const [flow, setFlow] = useState<Flow>()
  const [businessDraft, setBusinessDraft] = useState<BusinessDraft>()
  const [businessDeleteId, setBusinessDeleteId] = useState<string>()
  const {location,open:openLedger} = useLedgerNavigation(Boolean(shell))
  const {page,section} = location
  const [layer,setLayer] = useState<LedgerLayer>()
  const [personSelection,setPersonSelection] = useState<string>()
  const onShellHome = shell?.onHome
  function setPage(target:LedgerPage, targetSection?:LedgerSection) {
    if (pendingLedgerEntry()) return
    setBusinessDeleteId(undefined)
    setFlow(undefined)
    setBusinessDraft(undefined)
    setBudgetCategory(undefined)
    setBillGroup(undefined)
    setHistoryPersonId(undefined)
    setPersonSelection(undefined)
    openLedger(target,targetSection)
  }
  function shellHome() {
    if (pendingLedgerEntry()) return
    if (page==='home') onShellHome?.()
    else setPage('home')
  }
  const [homeDate, setHomeDate] = useState<string>()
  const [budgetCategory, setBudgetCategory] = useState<string>()
  const [billGroup, setBillGroup] = useState<BillGroup>()
  const [historyPersonId, setHistoryPersonId] = useState<string>()
  useEffect(() => {
    const draftOpen = Boolean(businessDraft || flow)
    function closeDraft() {
      if (pendingLedgerEntry()) return
      if (businessDraft) setBusinessDraft(undefined)
      else setFlow(undefined)
    }
    function back(event: Event) {
      if (event.defaultPrevented || document.querySelector('.workspace-menu[open]')) return
      if (layer) { setLayer(undefined); event.preventDefault(); return }
      if (document.querySelector('.daily-related-entry[open]')) {
        event.preventDefault()
        return
      }
      const dateDialog = document.querySelector<HTMLDialogElement>('.daily-home-heading dialog[open]')
      if (dateDialog) dateDialog.close()
      else if (businessDeleteId) setBusinessDeleteId(undefined)
      else if (draftOpen) closeDraft()
      else if (!closeLedgerDetail({personSelection, historyPersonId, billGroup, budgetCategory, page}, {
        person: setPersonSelection, history: setHistoryPersonId, bills: setBillGroup, budget: setBudgetCategory,
      })) {
        if (onShellHome) window.history.back()
        else if (page !== 'home') openLedger('home')
        else return
      }
      event.preventDefault()
    }
    function navigate(event: Event) {
      const target = (event as CustomEvent<LedgerPage>).detail
      if (!ledgerPages.includes(target) || pendingLedgerEntry()) return
      setFlow(undefined)
      setBusinessDraft(undefined)
      setBusinessDeleteId(undefined)
      setBudgetCategory(undefined)
      setBillGroup(undefined)
      setHistoryPersonId(undefined)
      setPersonSelection(undefined)
      openLedger(target)
    }
    window.addEventListener('orbis-daily-navigate', navigate)
    window.addEventListener('orbis-daily-back', back)
    window.addEventListener('orbis-native-back', back)
    return () => {
      window.removeEventListener('orbis-daily-navigate', navigate)
      window.removeEventListener('orbis-daily-back', back)
      window.removeEventListener('orbis-native-back', back)
    }
  }, [flow, businessDraft, businessDeleteId, page, billGroup, budgetCategory, historyPersonId, personSelection, layer, onShellHome, openLedger])
  useEffect(() => { document.scrollingElement?.scroll?.({ top: 0 }) }, [page, flow, businessDraft?.original?.id, historyPersonId])
  const [saved, setSaved] = useState(false)
  const [refreshFailed, setRefreshFailed] = useState(false)
  const [shareStatus, setShareStatus] = useState<'pending' | 'failed'>()
  const [categoryRevision, setCategoryRevision] = useState(0)
  const [categoryRecords, setCategoryRecords] = useState<readonly CategoryRecord[]>([])
  const [categoryAssignments, setCategoryAssignments] = useState<readonly CategoryAssignment[]>([])
  useEffect(() => {
    if (!Array.isArray(entries) || !store.categoryMaster) return
    let current = true
    void store.categoryMaster.list().then(records => {
      if (current) setCategoryRecords(records)
    }, () => { if (current) setCategoryRecords([]) })
    return () => { current = false }
  }, [store, entries, categoryRevision])
  useEffect(() => {
    let current = true
    void (async () => {
      let entriesFromStore: readonly Entry[]
      try { entriesFromStore = await store.list() }
      catch {
        if (current) {
          setEntries(prior => prior ?? 'failed')
          setRefreshFailed(true)
        }
        return
      }
      if (!current) return
      setEntries(entriesFromStore)
      setRefreshFailed(false)
      if (store.categoryAssignments) {
        try {
          const links = await store.categoryAssignments()
          if (current) setCategoryAssignments(links)
        } catch { if (current) setCategoryAssignments([]) }
      }
    })()
    return () => { current = false }
  }, [store, attempt])
  const retry = () => { setEntries(undefined); setAttempt(value => value + 1) }
  const loadNotice = entries === 'failed' ? <div role="alert">{t('failed')} <button type="button" onClick={retry}>{t('retry')}</button></div>
    : <output>{t('loading')}</output>
  function startFromContext(direction:'receive'|'payment',context:LedgerContext) {
    if (pendingLedgerEntry()) return
    setSaved(false)
    if (context === 'business') {
      if (store.businessAccounts && !refreshFailed) {
        if (page !== 'business') openLedger('business')
        setBusinessDraft(prior=>({ ...prior, direction }))
      }
      return
    }
    setFlow({kind:direction==='receive'?'income':'expense',shellContext:context})
  }
  function renderShell(content:ReactNode, journal?:readonly Entry[]) {
    if (!shell || !Shell) return content
    const editable = Boolean(store.businessAccounts && journal && !refreshFailed)
    const lookup = (id:string) => journal && businessHistory(journal).find(command => command.id === id)
    return <Shell page={page} entries={journal} language={language} links={shell} layer={layer} setLayer={setLayer}
      businessRows={store.businessAccounts && journal && !refreshFailed ? projectBusinessRows(journal) : undefined}
      businessEntry={businessDraft?.direction} businessWritable={editable && !flow}
      onBusinessEdit={editable ? id => {
        const original = lookup(id)
        if (original) { setSaved(false); setBusinessDraft({ direction: original.direction, original }) }
      } : undefined}
      onBusinessDelete={editable ? id => { if (lookup(id)) { setSaved(false); setBusinessDeleteId(id) } } : undefined}
      open={setPage} onBack={()=>window.dispatchEvent(new Event('orbis-daily-back',{cancelable:true}))}
      onHome={shellHome} onTransaction={(direction,context)=>{if(journal) startFromContext(direction,context)}}
      onMonth={month=>setHomeDate(month+'-01')} busy={Boolean(flow ?? businessDeleteId)}>{content}
      {businessDeleteId && <BusinessDeletePrompt language={language} onCancel={()=>setBusinessDeleteId(undefined)}
        onContinue={()=>{setFlow({kind:'reversal',originalId:businessDeleteId,confirmDelete:true});setBusinessDeleteId(undefined)}}/>}
    </Shell>
  }
  if (!entries || entries==='failed') return renderShell(loadNotice)

  if (businessDraft) return renderShell(<BusinessEntryForm draft={businessDraft} entries={entries} language={language} intents={store.businessIntents}
    onDirection={direction => setBusinessDraft(prior => prior && { ...prior, direction })}
    write={async (command, correction, retrying) => {
      const input = {command, correction}
      const saved = (retrying ? await reconcileEntryInput(store, input) : undefined) ??
        await writeBusinessEntry(store, input, web)
      if (JSON.stringify(normalize(saved.command)) !== JSON.stringify(normalize(command))) throw new Error('DAILY_WEB_RESPONSE_INVALID')
      const original = correction?.reversal
      const reversal = original?.kind === 'reversal' && entries.find(row => row.command.id === original.originalId)
      const additions = reversal && original ? [saved, post(original, reversal)] : [saved]
      setEntries(prior => Array.isArray(prior) ? [...additions, ...prior.filter(row =>
        additions.every(added => added.command.id !== row.command.id))] : prior)
    }}
    onDone={()=>{setBusinessDraft(undefined);setSaved(true);setAttempt(value=>value+1)}}/>,entries)

  const openingBalances = !web || store.openingBalances === true
  const billRows = householdView(entries, today()).billRows
  const start = (next: Flow) => { setSaved(false); setFlow(next) }
  const modalEntry = opensEntryModal(flow)
  const editEntry = (command: Command) => {
    const next = historyCorrection(command, store.atomicTransactionCorrection === true)
    if (next && store.savePartyCorrection) start({ ...next, atomicEdit: true })
  }
  const deleteEntry = (command: Command) => {
    start({ kind: 'reversal', originalId: command.id, confirmDelete: true })
  }
  function renderEntrySurface(flow: Flow, journal: readonly Entry[]) {
    return <EntrySurface modal={modalEntry} title={t(flow.kind === 'reversal' && flow.confirmDelete ? 'cancelConfirmTitle' : flow.kind)}><EntryForm key={flow.kind} store={store} web={web} flow={flow} language={language} entries={journal}
    categoryRecords={store.saveCategorized ? categoryRecords : []}
    defaultCategoryId={'correctionOf' in flow ? categoryAssignments.find(link => link.operationId === flow.correctionOf)?.categoryId : undefined}
    billRows={billRows.filter(row => !row.reversed && row.paid < BigInt(row.amountMinor))}
    categoryLabels={[...new Set([...journal.flatMap(({ command }) => 'categoryLabel' in command && command.categoryLabel ? [command.categoryLabel] : []), ...(flow.kind === 'expense' ? budgetLabels(journal, today()) : []), ...categoryRecords.filter(row => !row.retired).map(row => row.name)])].sort((a, b) => a.localeCompare(b, locale[language]))}
    onRelatedSaved={entry => setEntries(prior => Array.isArray(prior)
      ? [entry, ...prior.filter(row => row.command.id !== entry.command.id)] : prior)}
    onCancel={() => setFlow(undefined)} onSave={(entry, refreshStoredHistory) => {
      const next = [entry, ...journal.filter(row => row.command.id !== entry.command.id)]
      next.sort((a, b) => b.command.date.localeCompare(a.command.date))
      if (!flow.atomicEdit) setEntries(next)
      if (web || refreshStoredHistory || flow.atomicEdit) setAttempt(value => value + 1)
      setFlow(undefined)
      setSaved(true)
    }} /></EntrySurface>
  }
  const entrySurface = flow && renderEntrySurface(flow, entries)
  if (flow && !modalEntry && !shell) return <div className="daily-ledger" lang={language}>{entrySurface}</div>

  const localSavedLabel = preview ? 'sampleSaved' : 'saved'
  const savedLabel = web ? 'webSaved' : localSavedLabel
  const asOf = today()
  const homeDay = homeDate ?? asOf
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
  // Resolve deletions before selecting a date/month so every normal view agrees.
  const effectiveEntries = effectiveLedgerEntries(entries)
  const budgetRows = page === 'home' ? budgets(effectiveEntries, homeDay) : []
  function renderHome(journal: readonly Entry[]) {
      return <>
      <HomeDate day={homeDay} max={asOf} language={language} onSelect={setHomeDate}/>
      <HomeBudget rows={budgetRows} language={language} onOpen={() => setPage('budget')}/>
      <HomeBalances entries={effectiveEntries} day={homeDay} historical={homeDate !== undefined} language={language}/>
      <fieldset className="daily-home-actions" aria-label={t('quickEntry')}>
        <button type="button" className="daily-home-primary" onClick={() => start({ kind: 'income' })}><ArrowDownToLine aria-hidden="true"/>{t('income')}</button>
        <button type="button" className="daily-home-primary" onClick={() => start({ kind: 'expense' })}><ArrowUpFromLine aria-hidden="true"/>{t('expense')}</button>
      </fieldset>
      <div className="daily-home-summaries">
      <HomeObligations entries={effectiveEntries} day={homeDay} language={language} navigate={setPage}/>
      {openingBalances && <BankSavings entries={effectiveEntries} day={homeDay} language={language} onSet={() => start({ kind: 'bankSavings' })}/>}
      </div>
      <HomeRecent entries={effectiveEntries} day={homeDay} language={language} onOpen={() => setPage('history')}/>
      <button type="button" className="daily-home-card daily-transfer-shortcut" onClick={() => start({ kind: 'transfer' })}><HomeIcon><ArrowLeftRight/></HomeIcon>{t('transfer')}</button>
          <details className="daily-home-card daily-opening-panel">
            <summary><HomeIcon><Coins/></HomeIcon>{t('opening')}</summary>
            <p>{t('openingHelp')}</p>
            {(['cash', 'bank'] as const).map(wallet => {
              const original = journal.find(({ command }) => command.kind === 'opening' && command.wallet === wallet)
              const reversed = original && journal.some(({ command }) => command.kind === 'reversal' && command.originalId === original.command.id)
              return <button type="button" key={wallet} disabled={Boolean(original && !reversed)}
                onClick={() => start({ kind: 'opening', wallet, ...(original && { correctionOf: original.command.id }) })}>
                {t(wallet)}
              </button>
            })}
          </details>
      <p className="daily-storage-note">{web && t('webStorage')}{!preview && !web && t(separateBackup ? 'separateBackup' : 'backup')}</p>
      </>
  }
  function renderHistory(journal: readonly Entry[]) {
    const selectedJournal = section==='duesHistory' ? journal.filter(({command})=>['person','lend','borrow','openingReceivable','openingPayable','loanRepay'].includes(command.kind) || (command.kind==='reversal' && journal.some(row=>row.command.id===command.originalId && ['lend','borrow','openingReceivable','openingPayable','loanRepay'].includes(row.command.kind)))) : journal
    return historyPersonId ?
        <HouseholdPanel screen="people" entries={journal} day={asOf} language={language} onAction={start}
          onGroup={setBillGroup} onPersonEdit={store.savePartyCorrection ? editEntry : undefined} onPersonDelete={deleteEntry} historyPersonId={historyPersonId} onBackToHistory={() => setHistoryPersonId(undefined)}/> :
        <History entries={selectedJournal} language={language} atomicTransactionCorrection={store.atomicTransactionCorrection === true}
          onPerson={setHistoryPersonId} onDelete={deleteEntry} onEdit={store.savePartyCorrection ? editEntry : undefined}/>
  }
  function renderReports() {
      return <>
        <LedgerReports entries={effectiveEntries} language={language} day={asOf}
          categoryRecords={categoryRecords} categoryAssignments={categoryAssignments}/>
        <button type="button" onClick={() => setPage('history')}>{t('allHistory')}</button>
        {shareMonthlyReport && <section className="daily-panel">
          <h2>{t('monthlyReport')}</h2>
          <p>{t('reportHelp')}</p>
          <button type="button" disabled={shareStatus === 'pending'} onClick={() => { void shareReport(effectiveEntries) }}>
            {t('shareReport')}
          </button>
          {shareStatus === 'failed' && <p role="alert">{t('shareFailed')}</p>}
        </section>}
      </>
  }
  const direction = section === 'receivable' ? 'lend' : undefined
  const peopleDirection = section === 'payable' ? 'borrow' : direction
  function renderPanels(journal:readonly Entry[]) {
    return <>
      {page === 'home' && !shell && renderHome(journal)}
      {page === 'budget' && <BudgetPanel initialMonth={homeDate?.slice(0, 7)} onSpend={row => start({ kind: 'expense', budgetCategory: row.category, budgetLabel: row.name || undefined })} entries={effectiveEntries} language={language} category={budgetCategory} onCategory={setBudgetCategory} onPlan={row => start({ kind: 'budget', category: row.category, budgetName: row.name || undefined })}
        onAdd={() => start({ kind: 'budget', category: 'other', addBudgetCategory: true })}
        categoryMaster={store.categoryMaster} onCategoryUpdated={() => setCategoryRevision(value => value + 1)}/>}
      {(page === 'people' || page === 'bills') && <HouseholdPanel key={page+section} initialDirection={peopleDirection}
        onPersonSelect={shell ? setPersonSelection : undefined} personSelection={personSelection} onBackToHistory={personSelection ? ()=>setPersonSelection(undefined) : undefined} screen={page} group={billGroup} onGroup={setBillGroup} entries={journal} day={asOf} language={language} onAction={start}
        onPersonEdit={store.savePartyCorrection ? editEntry : undefined} onPersonDelete={deleteEntry}/>}
      {page==='people' && shell && !personSelection && <div className="daily-actions">
        <button type="button" onClick={()=>startFromContext('receive','newDues')}>{t('borrow')}</button>
        <button type="button" onClick={()=>startFromContext('payment','newDues')}>{t('lend')}</button>
      </div>}
      {page === 'reports' && renderReports()}
      {page === 'savings' && <BankSavings entries={effectiveEntries} day={asOf} language={language} onSet={openingBalances ? ()=>start({kind:'bankSavings'}) : undefined}/>}
      {page === 'categories' && (store.categoryMaster ? <CategoryMasterPanel master={store.categoryMaster} language={language}
        onUpdated={()=>setCategoryRevision(value=>value+1)}/> : <button type="button" onClick={()=>setPage('budget')}>{t('budgetCategories')}</button>)}
      {page === 'balances' && <><HomeBalances entries={effectiveEntries} day={asOf} historical={false} language={language}/>
        <button type="button" onClick={()=>start({kind:'transfer'})}>{t('transfer')}</button>
        {openingBalances && (['cash','bank'] as const).map(wallet=>{
          const original=journal.find(({command})=>command.kind==='opening' && command.wallet===wallet)
          const reversed=original && journal.some(({command})=>command.kind==='reversal' && command.originalId===original.command.id)
          return <button key={wallet} type="button" disabled={Boolean(original && !reversed)} onClick={()=>start({kind:'opening',wallet,...(original && {correctionOf:original.command.id})})}>{t('opening')} · {t(wallet)}</button>
        })}</>}
      {page === 'history' && renderHistory(journal)}
    </>
  }

  const legacyClass = page === 'home' ? 'daily-ledger daily-v3 daily-home' : 'daily-ledger daily-v3'
  const content = <div className={shell ? 'daily-ledger daily-shell-inner' : legacyClass} lang={language}>
    <div className="daily-v3-content" inert={modalEntry} aria-hidden={modalEntry || undefined}>
      {saved && <output>{t(savedLabel)}</output>}
      {refreshFailed && <div role="alert">{t('refreshFailed')}
        <button type="button" onClick={() => setAttempt(value => value + 1)}>{t('retryRefresh')}</button>
      </div>}
      {renderPanels(entries)}
    </div>
    {!shell && <LedgerNavigation page={page} language={language} onSelect={setPage} inactive={modalEntry}/>}
    {entrySurface}
  </div>
  return renderShell(content,entries)
}

function BusinessDeletePrompt({language,onCancel,onContinue}:Readonly<{
  language:Language;onCancel:()=>void;onContinue:()=>void
}>) {
  const b = (key:Parameters<typeof businessText>[1])=>businessText(language,key)
  return <EntrySurface modal title={b('deleteQuestion')}>
    <section className="daily-panel">
      <h2>{b('deleteQuestion')}</h2>
      <p>{b('deleteImpact')}</p>
      <div className="daily-actions">
        <button type="button" onClick={onCancel}>{b('cancel')}</button>
        <button type="button" onClick={onContinue}>{b('continue')}</button>
      </div>
    </section>
  </EntrySurface>
}

function pendingLedgerEntry() {
  return Boolean(document.querySelector('.daily-form fieldset:disabled, .daily-related-entry[open], .dl-business-entry[data-pending-nav="true"]'))
}

function closeLedgerDetail(state: Readonly<{page: LedgerPage; personSelection?: string; historyPersonId?: string; billGroup?: BillGroup; budgetCategory?: string}>,
  clear: Readonly<Record<'person' | 'history' | 'bills' | 'budget', (value: undefined) => void>>) {
  if (state.personSelection) clear.person(undefined)
  else if (state.historyPersonId && state.page === 'history') clear.history(undefined)
  else if (state.billGroup && state.page === 'bills') clear.bills(undefined)
  else if (state.budgetCategory && state.page === 'budget') clear.budget(undefined)
  else return false
  return true
}
