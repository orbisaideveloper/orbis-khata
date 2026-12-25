import { householdAssignments, householdRemovalPlan, removalMarkers, visibleHouseholdLedger, type HouseholdRemovalRequest } from './household-removal'
import { HouseholdCardActions, householdCardPreferences, saveHouseholdCardPreference, useHouseholdCardGesture, type HouseholdCardPreferences } from './HouseholdCardActions'
import { TransactionPages } from './TransactionPages'
import { ReportOverview } from './ReportOverview'
import { TodayStatement } from './TodayStatement'
import { BillReviewNotice } from './BillReviewNotice'
import { billReviewIssues } from './bill-review'
import { createPortal, flushSync } from 'react-dom'
import { BusinessEntryForm, type BusinessDraft } from './BusinessEntryForm'
import { businessText } from './business-copy'
import { businessHistory, businessRejectionConfirmed, BusinessIntentRejected, projectBusinessRows } from './business-accounts'
import { LedgerDocumentActions } from './LedgerDocumentActions'
import type { PartyCorrection } from './party-correction'
import { personOpeningCommands, type PersonOpening } from './person-opening'
import { effectiveLedgerEntries, ledgerHistoryReferences, ledgerPeriod, ledgerRows } from './ledger-rows'
import { ChevronRight, Pencil, Trash2, ArrowDownToLine, ArrowLeftRight, ArrowUpFromLine, CircleAlert, CircleCheck, Clock3, Landmark, ListChecks, TrendingDown, TrendingUp, CalendarDays, CalendarRange, ChartNoAxesColumnIncreasing, Clapperboard, Coins, GraduationCap, HeartPulse, House, Plane, Plus, ReceiptText, ShoppingBag, Target, Users, Utensils, WalletCards } from 'lucide-react'
import { recurringDueDate } from './calendar'
import CategoryMasterPanel from './CategoryMasterPanel'
import type { CategoryAssignment, CategoryChange, CategoryRecord } from './category-master'
import { categoryTotals } from './category-report'
import { useEffect, useId, useMemo, useRef, useState, type ComponentType, type ReactNode, type KeyboardEvent } from 'react'
import { today } from '../accounting/model'
import type { Language } from '../i18n'
import { budgetBillTransactions, budgetBreakdown, budgetCategoryScope, budgetLabels, budgetSpentPercent, budgetStart, budgetTransactions, budgetYearMonths, budgets, customBudgetNote, foodCategoryTransactions, foodSpending, foodSpendingKind, foodSpendingKinds, foodSpendingLabels, householdBudgetNote, householdCategoryName, householdCategoryRoot, rangeExpenses, yearlyBudgets, type BudgetCategoryScope, type BudgetSpan, type FoodSpendingKind } from './budget'
import { displayAmount, label, locale, type LedgerKey } from './copy'
import { shellText } from './shell-copy'
import { householdView } from './household'
import { HouseholdPanel, type HouseholdFlow, type BillGroup } from './HouseholdPanel'
import { billTypes, categories, normalize, isCategory, isOpeningDue, loanDirection, parseAmount, post, summarize, summarizeDailyIncome, businessWalletOperations, validDate, type BillType, type Category, type Command, type Entry, type Wallet } from './journal'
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

type FoodEntryKind = FoodSpendingKind | 'plain'

type Flow = ({ kind: 'income' | 'expense' | 'transfer'; correctionOf?: string; budgetCategory?: Category; budgetLabel?: string; householdId?: string; shellContext?: LedgerContext; initialPartyId?: string } | { kind: 'opening'; wallet: Wallet; correctionOf?: string } | { kind: 'reversal'; originalId: string; offWallet?: boolean; confirmDelete?: boolean } | { kind: 'budget'; category: Category; budgetName?: string; householdId?: string; addBudgetCategory?: boolean } | { kind: 'bankSavings' } | HouseholdFlow) & { atomicEdit?: true; budgetCategory?: Category; foodEntry?: FoodEntryKind; budgetBillType?: BillType }
type PreviewHouseholdRemoval = (key: string, householdId?: string) => Promise<readonly Entry[]>
type Props = Readonly<{
  store: LedgerStore
  language: Language
  shell?: LedgerShellLinks
  shellView?: ComponentType<DailyLedgerShellProps>
  preview?: boolean
  web?: boolean
  separateBackup?: boolean
  householdCardOwner?: string
  previewHouseholdRemoval?: PreviewHouseholdRemoval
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
  if (kind === 'person') {
    const historical = field(form, 'openingAmount').trim() ? field(form, 'openingDueDate') : ''
    return historical || currentDay
  }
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

type CommandFields = { version: 1; id: string; date: string; note: string }

function makeMoneyCommand(kind: 'income' | 'expense', flow: Extract<Flow, { kind: 'income' | 'expense' | 'transfer' }>, wallet: Wallet, form: FormData, common: CommandFields, amountMinor: string): Command {
  const foodEntry = kind === 'expense' && flow.foodEntry !== undefined
  const category = foodEntry ? 'food' : field(form, 'category')
  const suppliedFoodKind = foodEntry ? field(form, 'foodKind') : 'plain'
  const foodKind = foodSpendingKinds.find(kind => kind === suppliedFoodKind)
  if (foodEntry && suppliedFoodKind !== 'plain' && !foodKind) throw new Error('DAILY_CATEGORY_REFERENCE_INVALID')
  const categoryLabel = foodEntry ? (foodKind && foodSpendingLabels[foodKind])
    : field(form, 'categoryLabel') || field(form, 'savedCategoryLabel')
  return { ...common, kind, wallet, amountMinor,
    ...(isCategory(category) && { category }), ...(categoryLabel && { categoryLabel }), ...correctionReference(flow.correctionOf) }
}

function budgetCommandNote(flow: Extract<Flow, { kind: 'budget' }>, form: FormData, fallback: string) {
  if (flow.householdId) return householdBudgetNote(flow.householdId)
  const name = flow.addBudgetCategory ? field(form, 'budgetName') : flow.budgetName
  return name === undefined ? fallback : customBudgetNote(name)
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
      const note = budgetCommandNote(flow, form, common.note)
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
    case 'expense':
      return makeMoneyCommand(flow.kind, flow, wallet, form, common, amountMinor)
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

async function ensureHouseholdCategoryRoot(master: CategoryStore) {
  const isRoot = (row: CategoryRecord) => row.id === householdCategoryRoot && row.parentId === null && !row.retired
  if ((await master.list()).some(isRoot)) return
  try {
    const row = await master.save({id: householdCategoryRoot, parentId:null, name:householdCategoryName, expectedRevision:0, retire:false})
    if (!isRoot(row)) throw new Error('DAILY_CATEGORY_SAVE_FAILED')
  } catch (reason) {
    if (!(await master.list()).some(isRoot)) throw reason
  }
}

function QuickCategoryCreate({master, parentId, language, onSaved, onCancel, household = false}: Readonly<{
  master:CategoryStore; parentId:string|null; language:Language; onSaved:(row:CategoryRecord)=>void; onCancel:()=>void; household?:boolean
}>) {
  const dialog=useRef<HTMLDialogElement>(null)
  const busy=useRef(false)
  const attempted=useRef<CategoryChange>(undefined)
  const [saving,setSaving]=useState(false)
  const [failed,setFailed]=useState(false)
  const t=text(language)
  const title=t(parentId && !household ? 'r3AddSubcategory' : 'addCategory')
  useEffect(()=>{dialog.current?.showModal?.()},[])
  function matches(row:CategoryRecord,change:CategoryChange) {
    return row.id===change.id && row.parentId===change.parentId && row.name===change.name && !row.retired
  }
  async function persist(name:string) {
    if (busy.current || !name) return
    busy.current=true
    setSaving(true)
    setFailed(false)
    const change=attempted.current?.name===name ? attempted.current : {id:crypto.randomUUID(),parentId,name,expectedRevision:0,retire:false}
    attempted.current=change
    try {
      if (household) await ensureHouseholdCategoryRoot(master)
      const row=await master.save(change)
      if (!matches(row,change)) throw new Error('DAILY_CATEGORY_SAVE_FAILED')
      onSaved(row)
    } catch {
      try {
        const row=(await master.list()).find(item=>matches(item,change))
        if (row) {onSaved(row);return}
      } catch {
        // Preserve the same draft identity after an uncertain acknowledgement.
      }
      setFailed(true)
    } finally {busy.current=false;setSaving(false)}
  }
  return createPortal(<dialog ref={dialog} className="daily-ledger daily-detail-dialog daily-related-entry"
    aria-label={title} open={typeof HTMLDialogElement!=='undefined' && !HTMLDialogElement.prototype.showModal ? true : undefined}
    onCancel={event=>{event.preventDefault();if(!busy.current)onCancel()}}>
    <form className="daily-panel daily-form" onSubmit={event=>{
      event.preventDefault();event.stopPropagation()
      const name=field(new FormData(event.currentTarget),'name').trim().normalize('NFC')
      void persist(name)
    }}>
      <h2>{title}</h2>
      <label>{t('r3CategoryName')}<input name="name" required maxLength={80} disabled={saving}/></label>
      {failed && <p role="alert">{t('r3CategoryNotSaved')}</p>}
      <div className="daily-actions">
        <button type="button" disabled={saving} onClick={onCancel}>{t('cancel')}</button>
        <button type="submit" disabled={saving}>{t('save')}</button>
      </div>
    </form>
  </dialog>,document.body)
}

function QuickCategoryFields({language, records, legacyLabels, defaultCategory, master, onCategoryAdded}: Readonly<{
  language: Language; records: readonly CategoryRecord[]; legacyLabels: readonly string[]; defaultCategory: Category | '';
  master?:CategoryStore; onCategoryAdded?:(row:CategoryRecord)=>void
}>) {
  const t=text(language)
  const [choice,setChoice]=useState('base:'+defaultCategory)
  const [child,setChild]=useState('')
  const [creating,setCreating]=useState<{parentId:string|null}>()
  const active=records.filter(record=>!record.retired)
  const ids=new Set(active.map(record=>record.id))
  const roots=active.filter(record=>!record.parentId || !ids.has(record.parentId))
  const masterId=choice.startsWith('master:') ? choice.slice(7) : ''
  const children=active.filter(record=>record.parentId===masterId)
  const legacyLabel=choice.startsWith('label:') ? choice.slice(6) : ''
  const baseCategory=choice.startsWith('base:') ? choice.slice(5) : defaultCategory
  const canAdd=Boolean(master && onCategoryAdded)
  const canAddChild=canAdd && active.some(row=>row.id===masterId && row.parentId===null)
  function chooseCategory(value:string) {
    if (value==='add-root') {setCreating({parentId:null});return}
    if (value==='add-child') {setCreating({parentId:masterId});return}
    setChoice(value);setChild('')
  }
  function chooseChild(value:string) {
    if (value==='add-child') {setCreating({parentId:masterId});return}
    setChild(value)
  }
  function saved(row:CategoryRecord) {
    onCategoryAdded?.(row)
    if (row.parentId) setChild(row.id)
    else {setChoice('master:'+row.id);setChild('')}
    setCreating(undefined)
  }
  return <div className="dl-r3-category-choice">
    <label>{paymentFieldCaption(true,t('entryCategory'),'tag')}<select value={choice} onChange={event=>chooseCategory(event.currentTarget.value)}>
      {canAdd && <option value="add-root">+ {t('addCategory')}</option>}
      {canAddChild && children.length===0 && <option value="add-child">+ {t('r3AddSubcategory')}</option>}
      {defaultCategory==='' && <option value="base:">{t('noCategory')}</option>}
      {categories.map(category=><option key={category} value={'base:'+category}>{t(category)}</option>)}
      {roots.length > 0 && <optgroup label={t('customCategory')}>
        {roots.map(record=><option key={record.id} value={'master:'+record.id}>{record.name}</option>)}
      </optgroup>}
      {!active.length && legacyLabels.map(name=><option key={name} value={'label:'+name}>{name}</option>)}
    </select></label>
    {children.length > 0 && <label>{shellText(language,'businessSubcategory')}<select value={child} onChange={event=>chooseChild(event.currentTarget.value)}>
      {canAddChild && <option value="add-child">+ {t('r3AddSubcategory')}</option>}
      <option value="">{t('r3NoSubcategory')}</option>
      {children.map(record=><option key={record.id} value={record.id}>{record.name}</option>)}
    </select></label>}
    <input type="hidden" name="category" value={baseCategory}/>
    <input type="hidden" name="categoryMasterId" value={child || masterId}/>
    {legacyLabel && <input type="hidden" name="savedCategoryLabel" value={legacyLabel}/>}
    {creating && master && <QuickCategoryCreate master={master} parentId={creating.parentId} language={language}
      onSaved={saved} onCancel={()=>setCreating(undefined)}/>}
  </div>
}

function CustomCategoryFields({ language, categoryLabels, categoryRecords, addCategory, onToggle, defaultLabel, defaultId }: Readonly<{
  language: Language; categoryLabels: readonly string[]; categoryRecords: readonly CategoryRecord[]; addCategory: boolean; onToggle: () => void; defaultLabel?: string; defaultId?: string
}>) {
  const t = text(language)
  const activeRecords = categoryRecords.filter(row => !row.retired || row.id === defaultId)
  const selectMaster = activeRecords.length > 0 && !addCategory
  return <div className="daily-category-fields">
    {selectMaster && <label>{t('customCategory')}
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
type DailyPerson = Extract<Command, { kind: 'person' }>
const normalizedPartySearch = (value: string, language: Language) => value.trim().normalize('NFC').toLocaleLowerCase(locale[language])
const partySearchLabel = { bn: 'নাম বা ফোন দিয়ে খুঁজুন', hi: 'नाम या फ़ोन से खोजें', en: 'Search by name or phone' } as const

function LoanPartySummary({ person, loans, language }: Readonly<{
  person: DailyPerson; loans: Household['loans']; language: Language
}>) {
  const totals = { lend: 0n, borrow: 0n }
  for (const { command, paid, reversed } of loans) {
    if (command.personId === person.id && !reversed) {
      totals[loanDirection(command.kind)] += BigInt(command.amountMinor) - paid
    }
  }
  return <div className="daily-loan-party-summary" aria-live="polite">
    <strong>{person.name}</strong>
    <span>{label(language,'receivable')} · <b>{displayAmount(totals.lend,language)}</b></span>
    <span>{label(language,'payable')} · <b>{displayAmount(totals.borrow,language)}</b></span>
  </div>
}

function LoanPartySelect({ people, selected, language, onSelect, required = true }: Readonly<{
  people: readonly DailyPerson[]; selected?: DailyPerson; language: Language; onSelect: (id: string) => void; required?: boolean
}>) {
  const [query, setQuery] = useState('')
  const t = text(language)
  const needle = normalizedPartySearch(query, language)
  const options = people.filter(person => person.id === selected?.id ||
    [person.name,person.phone ?? ''].some(value => normalizedPartySearch(value,language).includes(needle)))
  return <>
    <label><span>{partySearchLabel[language]}</span><input type="search" value={query} maxLength={80}
      onChange={event => setQuery(event.currentTarget.value)} /></label>
    <label><span>{t('personName')}</span><select required={required} value={selected?.id ?? ''} onChange={event => {
      onSelect(event.currentTarget.value)
      setQuery('')
    }}>
      <option value="">{t('choosePerson')}</option>
      {options.map(person => <option key={person.id} value={person.id}>
        {person.name}{person.phone && ' · '+person.phone}
      </option>)}
    </select></label>
  </>
}

function R3PartyIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="7" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/></svg>
}

function R3PaymentArrow({ incoming }: Readonly<{incoming: boolean}>) {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d={incoming ? 'm18 6-12 12M6 9v9h9' : 'M6 18 18 6M9 6h9v9'}/></svg>
}

function partyChoices(people: readonly DailyPerson[], draft: string | undefined, language: Language, allowClear: boolean) {
  const query=normalizedPartySearch(draft ?? '',language)
  const count=new Map<string,number>()
  const contact=(person:DailyPerson)=>JSON.stringify([person.name,person.phone])
  for (const person of people) count.set(contact(person),(count.get(contact(person)) ?? 0)+1)
  const options=people.filter(person=>[person.name,person.phone ?? ''].some(value=>normalizedPartySearch(value,language).includes(query)))
    .map(person=>({id:person.id,label:[person.name,person.phone,(count.get(contact(person)) ?? 0)>1 && person.id.slice(-8)].filter(Boolean).join(' · ')}))
  if (allowClear && !query) options.unshift({id:'',label:text(language)('r3NoParty')})
  return options
}

function R3PartyPicker({people, selected, language, onSelect, onAdd}: Readonly<{
  people: readonly DailyPerson[]; selected?: DailyPerson; language: Language; onSelect: (id: string) => void; onAdd: () => void
}>) {
  const id=useId()
  const [open,setOpen]=useState(false)
  const [draft,setDraft]=useState<string>()
  const [index,setIndex]=useState(-1)
  const t=text(language)
  const options=[{id:'add-party',label:'+ '+t('r3AddParty')},...partyChoices(people,draft,language,Boolean(selected))]
  function closePicker() {setOpen(false);setDraft(undefined);setIndex(-1)}
  function commitChoice(person?: {id: string}) {
    if (!person) return
    closePicker()
    if (person.id==='add-party') onAdd()
    else onSelect(person.id)
  }
  function step(delta: number) {
    setOpen(true)
    setIndex(previous=>{
      if (!options.length) return -1
      if (previous < 0) return delta > 0 ? 0 : options.length - 1
      return (previous + delta + options.length) % options.length
    })
  }
  function onKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return
    switch(event.key) {
      case 'ArrowDown': event.preventDefault(); step(1); break
      case 'ArrowUp': event.preventDefault(); step(-1); break
      case 'Enter': event.preventDefault(); if (open) commitChoice(options[index]); else setOpen(true); break
      case 'Escape':
        if (open) {event.preventDefault();event.stopPropagation();closePicker()}
        break
      default: break
    }
  }
  useEffect(()=>{
    if (open && index >= 0) document.getElementById(id+'-'+index)?.scrollIntoView?.({block:'nearest'})
  },[open,index,id])
  const listId=id+'-options'
  return <div className="dl-r3-party-picker">
    <label className="dl-r3-party-label" htmlFor={id}><R3PartyIcon/>{t('r3PartyName')}</label>
    <div className="dl-r3-party-combo">
      <input id={id} role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls={listId}
        aria-activedescendant={open && options[index] ? id+'-'+index : undefined}
        autoComplete="off" maxLength={80} placeholder={t('r3ChooseParty')} value={draft ?? selected?.name ?? ''}
        onFocus={()=>setOpen(true)} onClick={()=>setOpen(true)} onBlur={closePicker} onKeyDown={onKey}
        onChange={event=>{setDraft(event.currentTarget.value);setOpen(true);setIndex(-1)}}/>
      <button type="button" className="dl-r3-party-arrow" tabIndex={-1} aria-label={t('r3ChooseParty')}
        onPointerDown={event=>event.preventDefault()} onClick={()=>{document.getElementById(id)?.focus();setOpen(true)}}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
      </button>
      <div className="dl-r3-party-list" role="listbox" id={listId} aria-label={t('r3PartyName')} hidden={!open}>
        {options.map((person,i)=><button type="button" role="option" key={person.id} id={id+'-'+i} aria-selected={person.id===selected?.id}
          data-highlighted={i===index} tabIndex={-1} onPointerDown={event=>event.preventDefault()} onClick={()=>commitChoice(person)}>
          {person.label}
        </button>)}
      </div>
    </div>
  </div>
}

function QuickPartyHeader({ people, loans, selected, language, direction, onSelect, onAdd, onDirection }: Readonly<{
  people: readonly DailyPerson[]; loans: Household['loans']; selected?: DailyPerson; language: Language;
  direction: 'income' | 'expense'; onSelect: (id: string) => void; onAdd: () => void;
  onDirection: (kind: 'income' | 'expense') => void
}>) {
  const t = text(language)
  const incoming = direction === 'income'
  const dueKind = incoming ? 'lend' : 'borrow'
  const activeLoans = loans.filter(({command,reversed}) =>
    command.personId === selected?.id && !reversed && loanDirection(command.kind) === dueKind)
  const principal = activeLoans.reduce((sum,row)=>sum + BigInt(row.command.amountMinor),0n)
  const repaid = activeLoans.reduce((sum,row)=>sum + row.paid,0n)
  const money = (amount: bigint) => selected ? displayAmount(amount,language) : '—'
  return <div className="dl-r3-payment-top">
    <div className="dl-r3-party-card" aria-live="polite">
      <div><span className="dl-r3-party-badge"><R3PartyIcon/></span><div><strong>{selected?.name ?? t('r3SelectParty')}</strong><small>{t('r3PartyRole')}</small></div></div>
      <dl>
        <div><dt>{t(incoming ? 'totalPartyReceivable' : 'totalPartyPayable')}:</dt><dd>{money(principal)}</dd></div>
        <div><dt>{t('r3PartySettled')}:</dt><dd>{money(repaid)}</dd></div>
        <div><dt>{t('remainingDue')}:</dt><dd>{money(principal-repaid)}</dd></div>
      </dl>
    </div>
    <div className="dl-r3-payment-tabs">
      <button type="button" aria-pressed={incoming} onClick={()=>onDirection('income')}><R3PaymentArrow incoming/>{t('r3Received')}</button>
      <button type="button" aria-pressed={!incoming} onClick={()=>onDirection('expense')}><R3PaymentArrow incoming={false}/>{t('r3Paid')}</button>
    </div>
    <R3PartyPicker people={people} selected={selected} language={language} onSelect={onSelect} onAdd={onAdd}/>
  </div>
}

function initialLoanAction(repayOnly?: boolean, externalPicker?: boolean) {
  if (repayOnly) return 'repay'
  return externalPicker ? '' : 'new'
}

function LoanEntryFields({ direction, people, loans, day, language, initialPerson, allowOpening, repayOnly, externalPicker, onSelect, onAdd }: Readonly<{
  direction: 'income' | 'expense'; people: readonly Extract<Command, { kind: 'person' }>[];
  loans: Household['loans']; day: string; language: Language;
  initialPerson: string; allowOpening: boolean; repayOnly?: boolean; externalPicker?: boolean; onSelect: (flow?: Flow) => void; onAdd: () => void
}>) {
  const t = text(language)
  const [personId, setPersonId] = useState(initialPerson)
  const [action, setAction] = useState(() => initialLoanAction(repayOnly,externalPicker))
  const selected = people.find(person => person.id === personId)
  const repay = action === 'repay'
  const originalKind = direction === 'income' ? 'borrow' : 'lend'
  const settlementKind = direction === 'income' ? 'lend' : 'borrow'
  const openingKind = direction === 'income' ? 'openingPayable' : 'openingReceivable'
  const choices = loans.filter(row => row.command.personId === personId && loanDirection(row.command.kind) === settlementKind &&
    !row.reversed && row.command.date <= day && row.paid < BigInt(row.command.amountMinor))
  return <>
    {!externalPicker && selected && <LoanPartySummary person={selected} loans={loans} language={language}/>}
    {!externalPicker && <LoanPartySelect people={people} selected={selected} language={language} onSelect={id=>{
      setPersonId(id)
      setAction(repayOnly?'repay':'new')
      onSelect(id && !repayOnly ? { kind: originalKind, personId: id } : undefined)
    }}/>}
    {!externalPicker && !repayOnly && <button type="button" onClick={onAdd}>{t('person')}</button>}
    {personId && !repayOnly && <label>{t('loanAction')}<select value={action} onChange={event => {
      const next = event.currentTarget.value
      setAction(next)
      if (next === 'opening') onSelect({kind:openingKind,personId})
      else if (next === 'new') onSelect({kind:originalKind,personId})
      else onSelect(undefined)
    }}>
      {externalPicker && <option value="">{t('choosePartyAction')}</option>}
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
  kind: 'bill' | 'person'; language: Language; store: LedgerStore; onAdded: (entry: Entry, refresh?: boolean) => void; onClose: () => void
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
    <label>{t('personOpeningDate')}<input name="openingDueDate" type="date" max={today()}/></label>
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

function EntryNoteFields({ t, kind, isNewRecharge, noteLabel, categorized, note, quick }: Readonly<{
  t: (key: LedgerKey) => string; kind: Flow['kind']; isNewRecharge: boolean;
  noteLabel: 'note' | 'openingSource'; categorized: boolean; note: string | undefined; quick?: boolean
}>) {
  if (isNewRecharge) return <>
    <label>{t('rechargeName')}<input name="rechargeName" maxLength={80} required /></label>
    <label>{t('rechargeLastFour')}<input name="rechargeLastFour" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} required /></label>
  </>
  if (kind === 'budget') return null
  const title = noteLabel === 'note' && categorized ? 'entryNameNote' : noteLabel
  if (quick && noteLabel === 'note') return <label className="dl-r3-description">
    {paymentFieldCaption(true,t('entryDescription'),'edit')}
    <textarea name="note" defaultValue={note} maxLength={240} rows={2} placeholder={t('optionalEntryField')}/>
  </label>
  return <label>{t(title)}<input name="note" defaultValue={note} maxLength={240} required={noteLabel !== 'note'} /></label>
}

function previewMinor(amount: string) {
  try {return BigInt(parseAmount(amount))}
  catch {return 0n}
}

function QuickEntryPreview({language, kind, amount}: Readonly<{language: Language; kind: 'income' | 'expense'; amount: string}>) {
  const t=text(language)
  return <div className="dl-r3-entry-preview">
    <span>{t('r3Preview')}</span>
    <output><strong>{t(kind === 'income' ? 'r3Received' : 'r3Paid')} {displayAmount(previewMinor(amount),language)}</strong></output>
  </div>
}

const r3ActionPaths={
  cancel:'M4 11a8 8 0 1 1 2 7M4 5v6h6',
  another:'M12 4v16M4 12h16',
  save:'m4 12 5 5L20 6',
} as const

function R3EntryActionIcon({action}:Readonly<{action:keyof typeof r3ActionPaths}>) {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d={r3ActionPaths[action]}/></svg>
}

function R3FieldIcon({kind}: Readonly<{kind:'coin' | 'cal' | 'tag' | 'book' | 'edit'}>) {
  const glyphs={
    coin:<><ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v12c0 4 16 4 16 0V6M4 12c0 4 16 4 16 0"/></>,
    cal:<><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M7 3v4m10-4v4"/></>,
    tag:<><path d="M3 3h10l8 8-10 10-8-8z"/><circle cx="8" cy="8" r="1"/></>,
    book:<><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 3v18M11 8h5m-5 4h5"/></>,
    edit:<path d="m4 16 12-12 4 4L8 20H4z"/>,
  }
  return <svg viewBox="0 0 24 24" aria-hidden="true">{glyphs[kind]}</svg>
}

function paymentFieldCaption(quick:boolean, copy:string, icon:Parameters<typeof R3FieldIcon>[0]['kind'], required=false) {
  return quick ? <span className="dl-r3-field-caption"><R3FieldIcon kind={icon}/>{copy}
    {required && <span className="dl-r3-required" aria-hidden="true"/>}</span> : copy
}

function paymentWalletCaption(quick:boolean, kind:Flow['kind']):LedgerKey {
  if (!quick) return kind==='transfer' ? 'from' : 'account'
  return kind==='income' ? 'r3AccountReceived' : 'r3AccountFrom'
}

function isQuickPaymentEntry(flow: Flow) {
  return (flow.kind === 'income' || flow.kind === 'expense') && flow.shellContext === 'quick'
}

function paymentCommandFlow(flow: Flow, loanMode: boolean, loanFlow: Flow | undefined, pickBill: boolean, billId: string): Flow | undefined {
  if (isQuickPaymentEntry(flow)) return flow
  if (loanMode) return loanFlow
  return pickBill ? {kind:'billPay',obligationId:billId} : flow
}

function EntryForm({ store, web, flow, language, onSave, onCancel, categoryLabels, categoryRecords, billRows, entries, defaultCategoryId, onRelatedSaved, onDirection, onCategoryAdded }: Props & Readonly<{
  onCategoryAdded?: (row:CategoryRecord)=>void; onDirection?: (kind: 'income' | 'expense', partyId: string) => void; defaultCategoryId?: string; onRelatedSaved?: (entry: Entry, refresh?: boolean) => void; entries: readonly Entry[]; categoryLabels: readonly string[]; categoryRecords?: readonly CategoryRecord[]; billRows: readonly BillRow[]; flow: Flow; onSave: (entry: Entry, refreshStoredHistory: boolean, again?: {partyId: string}) => void; onCancel: () => void
}>) {
  const t = text(language)
  const headingId = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  const defaults = correctionDefaults(entries, flow)
  const isQuickEntry = isQuickPaymentEntry(flow)
  const [wallet, setWallet] = useState<Wallet>(defaults.wallet)
  const [pending, setPending] = useState<EntryInput>()
  const [saving, setSaving] = useState(false)
  const [issue, setIssue] = useState<LedgerKey>()
  const [previewAmount, setPreviewAmount] = useState('')
  const continueEntry = useRef(false)
  const completedEntry = useRef(false)
  const busy = useRef(false)
  const [addCategory, setAddCategory] = useState(false)
  const fixedContext = 'shellContext' in flow && flow.shellContext!=='quick' ? flow.shellContext : undefined
  const [loanMode, setLoanMode] = useState(fixedContext === 'dues' || fixedContext === 'newDues')
  const [loanFlow, setLoanFlow] = useState<Flow>()
  const [entryDate, setEntryDate] = useState(() => defaults.date ?? today())
  const [relatedKind, setRelatedKind] = useState<'person' | 'bill'>()
  const [addedPersonId, setAddedPersonId] = useState(()=>'initialPartyId' in flow ? flow.initialPartyId ?? '' : '')
  const hasEditedPayment = useRef(false)
  const household = householdView(entries, today())
  const people = household.history.filter((command): command is Extract<Command, { kind: 'person' }> => command.kind === 'person')

  const payment = useBillPaymentSelection(flow, billRows)
  const { payBill, setPayBill, billId, setBillId, billType, setBillType, activeBill,
    singleRecharge, remainder, choosePayment, pickBill, saveLabel } = payment
  const [newBillType, setNewBillType] = useState<BillType>(flow.budgetBillType ?? billTypes[0])
  const { bill, money, noteLabel, selectWallet, categorized, isNewRecharge } =
    entryFields(flow.kind, loanMode, payBill, newBillType)
  const defaultCategory = defaults.category ?? ('budgetCategory' in flow ? flow.budgetCategory : undefined) ?? defaultEntryCategory(flow.kind)
  const monthlyBillOnly = flow.kind === 'bill' && flow.budgetCategory === 'monthlyBillBudget' && !flow.budgetBillType
  const selectableBillTypes = monthlyBillOnly ? billTypes.filter(type => type !== 'emi' && type !== 'school') : billTypes
  const paymentCategory = entryPaymentCategory(flow.kind, payBill, loanMode)
  useEffect(() => { heading.current?.focus() }, [])

  function prepareInput(element: HTMLFormElement): EntryInput {
    const form = new FormData(element)
    const selectedFlow = paymentCommandFlow(flow,loanMode,loanFlow,pickBill,billId)
    const categoryRecord = matchingCategoryRecord(form, categoryRecords, store, selectedFlow, defaultCategoryId)
    if (field(form, 'categoryMasterId') === 'legacy' && defaults.categoryLabel) form.set('savedCategoryLabel', defaults.categoryLabel)
    if (categoryRecord) {
      // Category label is an immutable display snapshot; the stable ID lives in a sidecar table.
      form.set('categoryLabel', categoryRecord.name)
      form.delete('savedCategoryLabel')
    }
    const command = pending?.command ?? prepareEntry(selectedFlow, wallet, form, singleRecharge && !isQuickEntry ? remainder : undefined)
    const original = !pending && flow.atomicEdit && 'correctionOf' in command
      ? entries.find(row => row.command.id === command.correctionOf)?.command : undefined
    if (!pending && flow.atomicEdit && (!original || !store.savePartyCorrection)) throw new Error('DAILY_CORRECTION_INVALID')
    return pending ?? { command, opening: personOpeningInput(store, command, form),
      ...(categoryRecord && { categoryId: categoryRecord.id }),
      ...(original && { correction: { replacement: command, ...(categoryRecord && { categoryId: categoryRecord.id }), reversal: {
        version: 1, id: crypto.randomUUID(), kind: 'reversal', originalId: original.id, date: original.date, note: '',
      } } }) }
  }

  async function commitEntry(element: HTMLFormElement, again: boolean) {
    if (busy.current || completedEntry.current) return
    let input: EntryInput
    try {
      input = prepareInput(element)
    }
    catch (error) {
      setIssue(error instanceof Error && error.message === 'DAILY_OPENING_SOURCE_REQUIRED' ? 'openingSource' : 'invalid')
      return
    }
    busy.current = true
    if (!pending) continueEntry.current = again
    setPending(input)
    setSaving(true)
    setIssue(undefined)
    try {
      const result = await saveEntryInput(store, input, Boolean(pending))
      if (result.receipt) {
        completedEntry.current = true
        onSave(result.receipt, Boolean(input.opening || input.categoryId), continueEntry.current ? {partyId: addedPersonId} : undefined)
      } else {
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

  function chooseQuickParty(id: string) {
    setAddedPersonId(id)
    setLoanFlow(undefined)
  }

  function changeQuickDirection(kind: 'income' | 'expense') {
    if (kind === flow.kind || pending || busy.current || !onDirection) return
    if (hasEditedPayment.current && !window.confirm(t('discardPaymentDraft'))) return
    onDirection(kind,addedPersonId)
  }

  function renderQuickPartyHeader() {
    if (!isQuickEntry || (flow.kind !== 'income' && flow.kind !== 'expense')) return null
    return <QuickPartyHeader people={people} loans={household.loans}
      selected={people.find(person=>person.id === addedPersonId)} direction={flow.kind}
      language={language} onSelect={chooseQuickParty} onDirection={changeQuickDirection}
      onAdd={()=>setRelatedKind('person')}/>
  }

  function renderWallet() {
    if (!selectWallet || isOpeningDue(loanFlow?.kind ?? '')) return null
    return <label className="daily-entry-wallet">{paymentFieldCaption(isQuickEntry,t(paymentWalletCaption(isQuickEntry,flow.kind)),'book',true)}
          <select value={wallet} onChange={event => setWallet(event.target.value === 'bank' ? 'bank' : 'cash')}>
            <option value="cash">{t('cash')}</option><option value="bank">{t('bank')}</option>
          </select>
        </label>
  }

  function renderDate(deletedCommand: Command | undefined) {
    return deletedCommand ? <input type="hidden" name="date" value={entryDate}/> :
      flow.kind !== 'budget' && flow.kind !== 'billOccurrence' && flow.kind !== 'person' &&
        <label className="daily-entry-date">{paymentFieldCaption(isQuickEntry,t('date'),'cal',true)}<input name="date" type="date" value={entryDate} min={flow.atomicEdit ? defaults.date : undefined} max={today()} required onChange={event => {
          setEntryDate(event.currentTarget.value)
          if (!isQuickEntry) setAddedPersonId('')
          setLoanFlow(undefined)
        }} /></label>
  }

  function renderCustomEntryCategories() {
    if (!categorized) return null
    if ('householdId' in flow && flow.householdId) return <p>{t('category')} · {'budgetLabel' in flow ? flow.budgetLabel : ''}
      <input type="hidden" name="categoryMasterId" value={flow.householdId}/>
    </p>
    if (flow.foodEntry) return <label>{t('foodSpendTypes')}
      <select name="foodKind" defaultValue={flow.foodEntry}>
        <option value="plain">{t('foodPlain')}</option>
        {foodSpendingKinds.map(kind => <option key={kind} value={kind}>{t(kind)}</option>)}
      </select>
    </label>
    if (isQuickEntry) return <QuickCategoryFields language={language} records={categoryRecords ?? []}
      legacyLabels={categoryLabels} defaultCategory={defaultCategory} master={store.saveCategorized ? store.categoryMaster : undefined}
      onCategoryAdded={onCategoryAdded}/>
    return <CustomCategoryFields language={language} categoryLabels={categoryLabels} categoryRecords={categoryRecords ?? []}
      defaultId={defaultCategoryId} defaultLabel={defaults.categoryLabel ?? ('budgetLabel' in flow ? flow.budgetLabel : undefined)} addCategory={addCategory} onToggle={() => setAddCategory(value => !value)}/>
  }

  function renderEntryFields(deletedCommand: Command | undefined, awaitingTarget: boolean) {
    return <div className="daily-entry-fields" hidden={awaitingTarget}>
      {money && <>
        {!singleRecharge && <label>{paymentFieldCaption(isQuickEntry,t('amount'),'coin',true)}<input name="amount" inputMode="decimal" maxLength={16} defaultValue={defaults.amount} placeholder={isQuickEntry ? '₹ 0' : undefined} required /></label>}
        {isQuickEntry ? renderDate(deletedCommand) : renderWallet()}
        {flow.kind === 'transfer' && <p>{t('to')} · {t(wallet === 'cash' ? 'bank' : 'cash')}</p>}
        {bill && !flow.budgetBillType && <label>{t('billType')}<select name="billType" value={newBillType} onChange={event => setNewBillType(event.target.value as BillType)}>
          {selectableBillTypes.map(type => <option key={type} value={type}>{t(type)}</option>)}
        </select></label>}
        {bill && flow.budgetBillType && <p>{t('billType')} · {t(flow.budgetBillType)}
          <input type="hidden" name="billType" value={flow.budgetBillType}/>
          <input type="hidden" name="category" value={defaultCategory}/>
        </p>}
        {monthlyBillOnly && <input type="hidden" name="category" value="monthlyBillBudget"/>}
        {!isQuickEntry && !monthlyBillOnly && !flow.budgetBillType && !flow.foodEntry && !('householdId' in flow && flow.householdId) && (bill || categorized) && <label>{t('category')}<select name="category" defaultValue={defaultCategory}>
          {flow.kind === 'income' && <option value="">{t('noCategory')}</option>}
          {categories.map(category => <option key={category} value={category}>{t(category)}</option>)}
        </select></label>}
      </>}
      {flow.kind === 'expense' && flow.householdId && <input type="hidden" name="category" value="other"/>}
    {renderCustomEntryCategories()}
      {flow.kind === 'bill' && <label>{t('dueDate')}<input name="dueDate" type="date" defaultValue={today()} required /></label>}
      {flow.kind === 'billSeries' && <label>{t('monthlyAnchor')}<input name="dueDay" type="number" min={1} max={31} defaultValue={1} required /></label>}
      {!isQuickEntry && renderDate(deletedCommand)}
      {isQuickEntry && renderWallet()}
      {!deletedCommand && (flow.foodEntry ? <label>{t('entryDescription')} · {t('optionalEntryField')}
        <textarea name="note" defaultValue={defaults.note} maxLength={240} rows={2} placeholder={t('foodDescriptionHint')}/>
      </label> : <EntryNoteFields t={t} kind={flow.kind} isNewRecharge={isNewRecharge} noteLabel={noteLabel}
        categorized={categorized} note={defaults.note} quick={isQuickEntry}/>)}
      </div>
  }

  function renderPaymentKind() {
    if (isQuickEntry || fixedContext || !(choosePayment || (flow.kind === 'income' && !flow.correctionOf))) return null
    return <label>{t('payCategory')}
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
      </label>
  }

  function renderPaymentPreview() {
    if (!isQuickEntry || (flow.kind !== 'income' && flow.kind !== 'expense')) return null
    return <QuickEntryPreview language={language} kind={flow.kind} amount={previewAmount}/>
  }

  function renderEntryActions(deleted: Command | undefined, blocked: boolean) {
    if (!isQuickEntry || pending) return <div className="daily-actions">
      <button type="submit" className="daily-primary" disabled={saving || blocked}>{t(submitLabel(deleted))}</button>
      {!pending && <button type="button" onClick={onCancel}>{t('cancel')}</button>}
    </div>
    return <div className="daily-actions">
      <button type="button" onClick={onCancel}><R3EntryActionIcon action="cancel"/>{t('cancel')}</button>
      <button type="button" disabled={saving || blocked} onClick={event=>{
        const form=event.currentTarget.form
        if (form?.reportValidity()) void commitEntry(form,true)
      }}><R3EntryActionIcon action="another"/>{t('r3AddAnother')}</button>
      <button type="submit" className="daily-primary" disabled={saving || blocked}><R3EntryActionIcon action="save"/>{t('r3Save')}</button>
    </div>
  }

  const deletedCommand = flow.kind === 'reversal' && flow.confirmDelete
    ? entries.find(entry => entry.command.id === flow.originalId)?.command : undefined
  const deletedPerson = deletedCommand && ledgerHistoryReferences(entries)(deletedCommand).person
  const awaitingTarget = (pickBill && !activeBill) || (loanMode && !loanFlow)
  function renderEntrySetup() {
    return <>
      {flow.kind === 'reversal' && <p>{t(flow.offWallet ? 'billCancel' : 'confirm')}</p>}
      {deletedCommand && <p>{[t(deletedCommand.kind), deletedPerson,
        'amountMinor' in deletedCommand && displayAmount(BigInt(deletedCommand.amountMinor), language),
        deletedCommand.date, deletedCommand.note].filter(Boolean).join(' · ')}</p>}
      {flow.kind === 'budget' && flow.householdId && <p>{t('category')} · {flow.budgetName}</p>}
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
    </>
  }
  return <><form className="daily-panel daily-form" data-flow={flow.kind} aria-labelledby={headingId} onChange={event => {
      if (!(event.target instanceof Element && event.target.closest('.dl-r3-payment-top'))) hasEditedPayment.current = true
      if (event.target instanceof HTMLInputElement && event.target.name === 'amount') setPreviewAmount(event.target.value)
    }} onSubmit={event => {event.preventDefault();void commitEntry(event.currentTarget,false)}}>
    <h2 id={headingId} tabIndex={-1} ref={heading} className={isQuickEntry ? 'dl-r3-entry-heading' : undefined}>{deletedCommand ? t('cancelConfirmTitle') : entryHeading(flow, t)}</h2>
    <fieldset disabled={Boolean(pending)}>
      {renderQuickPartyHeader()}
      <OpeningEntryHelp kind={flow.kind} language={language}/>
      {renderEntrySetup()}
      {renderPaymentKind()}
      {loanMode && (flow.kind === 'income' || flow.kind === 'expense') &&
        <LoanEntryFields key={entryDate + addedPersonId} initialPerson={addedPersonId} externalPicker={isQuickEntry} direction={flow.kind} day={entryDate} people={people} loans={household.loans}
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
    {renderPaymentPreview()}
    {renderEntryActions(deletedCommand,awaitingTarget)}
  </form>
  {relatedKind && <RelatedEntry kind={relatedKind} language={language} store={store} onClose={() => setRelatedKind(undefined)}
    onAdded={(entry, refresh) => {
      onRelatedSaved?.(entry, refresh)
      setRelatedKind(undefined)
      if (entry.command.kind === 'bill') {
        setBillType(entry.command.billType)
        setBillId(entry.command.id)
      } else if (entry.command.kind === 'person') {
        setAddedPersonId(entry.command.id)
        if (!isQuickEntry) setLoanFlow({ kind: flow.kind === 'income' ? 'borrow' : 'lend', personId: entry.command.id })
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
  const [month, setMonth] = useState('')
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
  const businessOperations = businessWalletOperations(displayEntries)
  for (const [month, records] of months) {
    const totals = summarizeDailyIncome(records, recurringDueDate(month, 31), businessOperations).month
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
  const documentAmount = (value: bigint) => displayAmount(value, language, 'document')
  const historyDocument = () => ({
    name: t('history'), fullRows: true, from: from || period.rows[0].command.date, to: through || period.rows.at(-1)!.command.date,
    headings: [t('date'), t('descriptionColumn'), t('creditColumn'), t('debitColumn'), t('runningColumn')],
    rows: rows.map(row => [row.command.date, [row.person || t(row.command.kind), row.command.note, row.person ? '' : row.description].filter(Boolean).join(' · '),
      row.credit ? documentAmount(row.credit) : '—', row.debit ? documentAmount(row.debit) : '—', documentAmount(row.balance)]),
    totals: [t('periodTotals'), t('opening') + ': ' + documentAmount(period.opening),
      t('creditColumn') + ': ' + documentAmount(period.credit), t('debitColumn') + ': ' + documentAmount(period.debit),
      t('closingColumn') + ': ' + documentAmount(period.closing),
      ...(rows.length !== period.rows.length ? [t('filteredTotals'),
        t('creditColumn') + ': ' + documentAmount(rows.reduce((sum, row) => sum + row.credit, 0n)),
        t('debitColumn') + ': ' + documentAmount(rows.reduce((sum, row) => sum + row.debit, 0n))] : [])],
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
      <label>{t('budgetMonth')}<input type="month" value={month} max={today().slice(0, 7)} onChange={event => {
        const value = event.currentTarget.value
        setMonth(value)
        setFrom(value ? value + '-01' : '')
        const now = today()
        const monthEnd = !value || value === now.slice(0, 7) ? now : recurringDueDate(value, 31)
        setThrough(value ? monthEnd : '')
      }}/></label>
      <label>{t('periodFrom')}<input type="date" value={from} max={through || undefined}
        onChange={event => { setFrom(event.currentTarget.value); setMonth('') }}/></label>
      <label>{t('periodThrough')}<input type="date" value={through} min={from || undefined}
        onChange={event => { setThrough(event.currentTarget.value); setMonth('') }}/></label>
      <label>{t('search')}<input type="search" value={query} onChange={event => { setQuery(event.target.value) }}/></label>
      <label className="daily-audit-filter"><input type="checkbox" checked={auditOnly} onChange={event => { setAuditOnly(event.currentTarget.checked) }}/><span>{t('auditOnly')}</span></label>
    </div>
    {!rows.length && <p>{t('empty')}</p>}
    <TransactionPages key={JSON.stringify([from, through, query, auditOnly])} rows={browserPrinting ? rows : rows.toReversed()} language={language} unpaged={browserPrinting}>
      {shown => <section className="daily-history-scroll" aria-label={t('allHistory')}><table className="daily-ledger-table">
      <thead><tr>{(['date', 'descriptionColumn', 'creditColumn', 'debitColumn', 'runningColumn', 'editColumn', 'deleteColumn'] as const)
        .map(key => <th key={key} scope="col">{t(key)}</th>)}</tr></thead>
      <tbody>{shown.map(({ command, credit, debit, opening, balance, description, person, personId }) => <tr key={command.id}>
        <td><time dateTime={command.date}>{dates.format(new Date(command.date))}</time></td>
        <td><div className="daily-history-description">{personId && person ?
          <button type="button" onClick={() => onPerson(personId)}>{person}</button> :
          <><strong>{t(command.kind)}</strong>{command.note && <span className="daily-single-line-description">{command.note}</span>}{description && <span>{description}</span>}</>}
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
    </table></section>}</TransactionPages>
    <LedgerDocumentActions language={language} empty={!rows.length} document={historyDocument} downloadLabel="exportHistory" printLabel="printHistory"/>
    <LedgerDocumentActions language={language} empty={!rows.length} document={historyDocument} format="pdf" downloadOnly/>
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

type BudgetDisclosure = Readonly<{ open: boolean; toggle: () => void; panelId: string }>
type BudgetPanelMode = 'detail' | 'unused' | 'record'

function budgetHeroStatus(language: Language, daily: boolean | undefined, range: boolean | undefined, limit: bigint) {
  const t = text(language)
  if (daily) return t(range ? 'budgetRangeNote' : 'budgetDailyNote')
  return limit > 0n ? t('budgetStatus') : shellText(language,'noBudget')
}

function budgetAmountControl(key: LedgerKey, balanceLabel: LedgerKey, spendDetail?: BudgetDisclosure, remainingDetail?: BudgetDisclosure) {
  if (key === 'spent') return spendDetail
  return key === balanceLabel ? remainingDetail : undefined
}

function BudgetHero({ limit, actual, language, yearly, r3, daily, range, spendActions, spendDetail, remainingDetail }: Readonly<{
  limit: bigint; actual: bigint; language: Language; yearly: boolean; r3?: boolean; daily?: boolean; range?: boolean; spendActions?: ReactNode; spendDetail?: BudgetDisclosure; remainingDetail?: BudgetDisclosure
}>) {
  const t = text(language)
  const percent = budgetSpentPercent(limit,actual)
  const fill = Number(percent > 100n ? 100n : percent)
  const remaining = limit - actual
  const balanceLabel = remaining < 0n ? 'over' : 'unusedBudget'
  const amounts = [
    ...(daily ? [] : [{ key: r3 ? 'budgetPlanHeading' : 'planned', icon: Target, amount: limit } as const]),
    { key: 'spent', icon: WalletCards, amount: actual },
    ...(limit > 0n ? [{key:balanceLabel,icon:Coins,amount:remaining < 0n ? -remaining : remaining} as const] : []),
  ] as const
  const renderAmounts = (values: readonly (typeof amounts)[number][]) => <dl className="daily-budget-totals">
    {values.map(({ key, icon: Icon, amount }) => {
      const control = budgetAmountControl(key, balanceLabel, spendDetail, remainingDetail)
      const amountText = displayAmount(amount, language)
      return <div className={'r3-budget-amount--' + key} key={key}>
        <dt><Icon size={20} aria-hidden="true"/>{t(key)}</dt>
        <dd>{control ? <button type="button" className="r3-budget-summary-amount"
          aria-label={t(key === 'spent' ? 'budgetSpendDetail' : key) + ' · ' + amountText}
          aria-expanded={control.open} aria-controls={control.open ? control.panelId : undefined}
          onClick={control.toggle}>{amountText}<ChevronRight size={15} aria-hidden="true"/></button> : amountText}</dd>
      </div>
    })}
  </dl>
  return <section className={'daily-budget-hero' + (daily ? ' r3-budget-day-hero' : '')} aria-label={t('budgetStatus')}>
    <div className="daily-budget-hero-main">
      <div className="daily-budget-ring">
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <circle className="daily-ring-track" cx="60" cy="60" r="51"/>
          <circle className="daily-ring-fill" cx="60" cy="60" r="51" pathLength="100" strokeDasharray={fill + ' 100'} transform="rotate(-90 60 60)"/>
        </svg>
        <div><strong>{limit > 0n ? new Intl.NumberFormat(locale[language], { style: 'percent' }).format(Number(percent) / 100) : '—'}</strong><span>{t('spent')}</span></div>
      </div>
      {r3 && spendActions ? <>
        {renderAmounts(amounts.slice(0, 1))}
        <div className="r3-budget-record-slot">{spendActions}</div>
        {renderAmounts(amounts.slice(1))}
      </> : renderAmounts(amounts)}
    </div>
    <div className="daily-budget-status">
      <div><strong>{budgetHeroStatus(language, daily, range, limit)}</strong>
        <span>{displayAmount(actual, language)}{limit > 0n && ' / '+displayAmount(limit, language)}</span></div>
      {limit > 0n && <BudgetMeter limit={limit} actual={actual} language={language}/>}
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

const budgetGroups = [
  ['budgetHousehold', House], ['other', WalletCards], ['savingsTitle', Target],
] as const
const householdBudgetKeys: readonly string[] = ['food', 'monthlyBillBudget', 'emi', 'education', 'travel', 'home']

function budgetRemainingLabel(row: BudgetRow, language: Language, schedule?: EmiSchedule) {
  const t = text(language)
  const money = (value: bigint) => displayAmount(value, language)
  if (schedule) return t('paid') + ' · ' + money(schedule.paid) + ' / ' + t('outstanding') + ' · ' + money(schedule.total - schedule.paid)
  if (row.limit === undefined) return t('budgetNoRemaining')
  const remaining = row.remaining ?? 0n
  return t(remaining < 0n ? 'over' : 'remaining') + ' · ' + money(remaining < 0n ? -remaining : remaining)
}

function R3BudgetRow({ row, language, open, edit, schedule, wholeCard, displayName, manage }: Readonly<{
  row: BudgetRow; language: Language; open: () => void; edit?: () => void; schedule?: EmiSchedule; wholeCard?: boolean; displayName?: string; manage?: (card: HTMLButtonElement) => void
}>) {
  const t = text(language)
  const titleId = useId()
  const name = displayName || (row.key === 'emi' ? t('emi') : row.name || t(row.category))
  const gesture = useHouseholdCardGesture(open, manage)
  if (wholeCard) return <li className="r3-budget-card">
    <button type="button" className="r3-budget-whole-row" id={row.householdId && 'household-budget-card-' + row.householdId}
      aria-labelledby={titleId} aria-haspopup={manage ? 'dialog' : undefined} {...gesture}>
      <span id={titleId} className="r3-budget-row-title"><strong>{name}</strong>
        <span>{displayAmount(schedule?.total ?? row.actual, language)}{!schedule && row.limit !== undefined && ' / ' + displayAmount(row.limit, language)}</span>
      </span>
      {row.limit !== undefined && <BudgetMeter limit={row.limit} actual={row.actual} language={language}/>}
      <small>{budgetRemainingLabel(row, language, schedule)}</small>
    </button>
  </li>
  return <li className={edit ? "r3-budget-subrow" : "r3-budget-subrow r3-budget-card"}>
    <button type="button" className="r3-budget-open-row" id={row.householdId && 'household-budget-card-' + row.householdId} onClick={open}><strong>{name}</strong>
      <span>{displayAmount(schedule?.total ?? row.actual, language)}{!schedule && row.limit !== undefined && ' / ' + displayAmount(row.limit, language)}</span></button>
    {row.limit !== undefined && <BudgetMeter limit={row.limit} actual={row.actual} language={language}/>}
    <div><small>{budgetRemainingLabel(row, language, schedule)}</small>
      {edit && <button type="button" aria-label={t('editColumn') + ' · ' + name} onClick={edit}>{t('editColumn')} <Pencil size={13} aria-hidden="true"/></button>}
    </div>
  </li>
}

type PlannedBill = ReturnType<typeof householdView>['billRows'][number]
type BillFilter = 'bills' | 'emi' | 'school'
type BudgetBillKind = 'monthlyBillBudget' | 'emi' | 'school'
type EmiSchedule = Readonly<{ total: bigint; paid: bigint }>
const sumEmiSchedule = (rows: readonly PlannedBill[]): EmiSchedule => rows.reduce((sum, row) => ({
  total: sum.total + BigInt(row.amountMinor), paid: sum.paid + row.paid,
}), {total:0n, paid:0n})

function plannedBudgetBills(entries: readonly Entry[], day: string, filter?: BillFilter) {
  const rows = householdView(entries, day).billRows.filter(row => !row.reversed && row.dueDate.startsWith(day.slice(0, 7)))
  if (!filter) return rows
  if (filter === 'bills') return rows.filter(row => row.billType !== 'emi' && row.billType !== 'school')
  const filtered = rows.filter(row => row.billType === filter)
  return filter === 'emi' ? filtered.sort((a, b) => a.dueDate.localeCompare(b.dueDate)) : filtered
}

function plannedBillName(row: PlannedBill, language: Language) {
  const reference = row.billType === 'mobileRecharge' ? row.reference.replace(/\d(?=(?:[ -]?\d){4,})/gu, '•') : row.reference
  return reference || label(language, row.billType === 'other' ? 'budgetBillOther' : row.billType)
}

type SaveBillEdit = (input: PartyCorrection, retry: boolean) => Promise<{ receipt?: Entry; issue?: LedgerKey }>

function billEditAmount(raw: string) {
  try { return parseAmount(raw) }
  catch { return undefined }
}

function R3BillEditForm({ bill, language, save, close, done }: Readonly<{
  bill: Extract<Command, {kind:'bill'}>; language: Language; save: SaveBillEdit;
  close: () => void; done: (old: Extract<Command,{kind:'bill'}>, next: Command) => void
}>) {
  const t = text(language)
  const initial = BigInt(bill.amountMinor)
  const [amount, setAmount] = useState(() => (initial / 100n).toString() + '.' + (initial % 100n).toString().padStart(2, '0'))
  const [dueDate, setDueDate] = useState(bill.dueDate)
  const [amountError, setAmountError] = useState(false)
  const [dateError, setDateError] = useState(false)
  const [pending, setPending] = useState<PartyCorrection>()
  const [issue, setIssue] = useState<LedgerKey>()
  const [saving, setSaving] = useState(false)
  const busy = useRef(false)
  const parsed = billEditAmount(amount)
  const amountChanged = parsed !== undefined && parsed !== bill.amountMinor
  const dateValid = validDate(dueDate) && dueDate >= bill.date
  const dateChanged = dateValid && dueDate !== bill.dueDate

  async function submit() {
    if (busy.current) return
    if (!parsed || !dateValid) { setAmountError(!parsed); setDateError(!dateValid); return }
    if (!amountChanged && !dateChanged) { setIssue('billEditSame'); return }
    const correction = pending ?? {
      reversal: {kind:'reversal' as const, version:1 as const, id:crypto.randomUUID(), date:bill.date, note:'', originalId:bill.id},
      replacement: {...bill,id:crypto.randomUUID(),correctionOf:bill.id,amountMinor:parsed,dueDate},
    }
    busy.current = true
    setSaving(true)
    setPending(correction)
    setIssue(undefined)
    try {
      const result = await save(correction, Boolean(pending))
      if (result.receipt) { done(bill, result.receipt.command); return }
      if (result.issue) setPending(undefined)
      setIssue(result.issue === 'correctFirst' ? 'billEditPaid' : result.issue ?? 'saveFailed')
    } finally { busy.current = false; setSaving(false) }
  }

  return <form className="daily-form r3-edit-bill-form" aria-label={t('billEdit')} noValidate
    onSubmit={event=>{event.preventDefault();void submit()}}>
    <p>{t('category')} · {t(bill.billType === 'emi' ? 'emi' : bill.category)}</p>
    <fieldset disabled={!!pending}>
      <label>{t('amount')}<input name="bill-edit-amount" inputMode="decimal" value={amount} aria-invalid={amountError}
        onChange={event=>{setAmount(event.currentTarget.value);setAmountError(false);setIssue(undefined)}}/></label>
      {amountError && <p role="alert">{t('billEditAmountInvalid')}</p>}
      <label>{t('dueDate')}<input name="bill-edit-due" type="date" min={bill.date} value={dueDate} aria-invalid={dateError}
        onChange={event=>{setDueDate(event.currentTarget.value);setDateError(false);setIssue(undefined)}}/></label>
      {dateError && <p role="alert">{t('billEditDateInvalid')}</p>}
    </fieldset>
    {(amountChanged || dateChanged) && <div className="r3-bill-diff" aria-live="polite">
      {amountChanged && <p>{t('amount')}: {displayAmount(initial, language)} → {displayAmount(BigInt(parsed), language)}</p>}
      {dateChanged && <p>{t('dueDate')}: {bill.dueDate} → {dueDate}</p>}
    </div>}
    {issue && <p role="alert" className="r3-bill-edit-warning">{t(issue)}</p>}
    <div className="daily-actions">
      {!pending && <button type="button" onClick={close}>{t('cancel')}</button>}
      <button type="submit" className="daily-primary" disabled={saving}>{t(pending ? 'retry' : 'save')}</button>
    </div>
  </form>
}

function blockBillEdit(paid: bigint, manual: boolean, available: boolean) {
  if (paid > 0n) return 'billEditPaid'
  if (!manual) return 'billEditRecurring'
  return available ? undefined : 'billEditUpgrade'
}

function R3SingleBill({ row, entries, day, language, back, pay, edit, allowEdit, onEdited }: Readonly<{
  row: PlannedBill; entries: readonly Entry[]; day: string; language: Language; back?: () => void; pay?: () => void;
  edit?: SaveBillEdit; allowEdit?: boolean; onEdited: (old: Extract<Command,{kind:'bill'}>, next: Command) => void
}>) {
  const t = text(language)
  const amount = (value: bigint) => displayAmount(value, language)
  const total = BigInt(row.amountMinor)
  const [editing, setEditing] = useState(false)
  const manual = row.command.kind === 'bill' ? row.command : undefined
  const blocked = blockBillEdit(row.paid, Boolean(manual), Boolean(edit))
  const payAction = pay && row.paid < total && <button type="button" className="daily-primary" onClick={pay}>{t('billPay')}</button>
  return <section className="r3-budget-single-bill">
    {!editing && back && <button type="button" onClick={back}>{t(row.billType === 'emi' ? 'emi' : 'monthlyBills')}</button>}
    <h3>{plannedBillName(row, language)}</h3>
    <dl className="r3-budget-dues">
      <div><dt>{t('planned')}</dt><dd>{amount(total)}</dd></div>
      {row.billType === 'emi' && <div><dt>{t('paid')}</dt><dd>{amount(row.paid)}</dd></div>}
      <div><dt>{t('outstanding')}</dt><dd>{amount(total - row.paid)}</dd></div>
      <div><dt>{t('dueDate')}</dt><dd><time dateTime={row.dueDate}>{row.dueDate}</time></dd></div>
    </dl>
    {!editing && (allowEdit ? <div className="daily-actions r3-bill-action-row">
      {payAction}
      {!blocked && <button type="button" onClick={() => setEditing(true)}>{t('billEdit')}</button>}
    </div> : payAction)}
    {!editing && allowEdit && blocked && <p className="r3-bill-edit-warning">{t(blocked)}</p>}
    {editing && manual && edit && <R3BillEditForm bill={manual} language={language} save={edit}
      close={() => setEditing(false)} done={onEdited}/>}
    {!editing && <R3BudgetStatement name={plannedBillName(row, language)} from={row.command.date} to={day}
      language={language} rows={budgetBillTransactions(entries, row.command.id, day).map(item => ({
        ...item, description: item.command.note || t(item.command.kind === 'reversal' ? 'reversal' : 'billPay'),
      }))}
      totals={[t('planned') + ': ' + amount(total), t('paid') + ': ' + amount(row.paid),
        t('outstanding') + ': ' + amount(total - row.paid), t('dueDate') + ': ' + row.dueDate]} allowEmpty/>}
  </section>
}

function R3BillAllocation({ language, emi, plan, actual, total, schedule, add }: Readonly<{
  language: Language; emi: boolean; plan?: bigint; actual?: bigint; total: bigint; schedule?: EmiSchedule; add?: () => void
}>) {
  const t = text(language)
  return <div className="r3-budget-allocation">
      <dl className="r3-budget-dues">
        {!emi && <div><dt>{t('budgetPlanHeading')}</dt><dd>{plan === undefined ? t('budgetNoRemaining') : displayAmount(plan, language)}</dd></div>}
        <div><dt>{t(emi ? 'emiTotal' : 'budgetPlannedBills')}</dt><dd>{displayAmount(total, language)}</dd></div>
        {schedule && <>
          <div><dt>{t('paid')}</dt><dd>{displayAmount(schedule.paid, language)}</dd></div>
          <div><dt>{t('outstanding')}</dt><dd>{displayAmount(total - schedule.paid, language)}</dd></div>
        </>}
        {!emi && actual !== undefined && <div><dt>{t('spent')}</dt><dd>{displayAmount(actual, language)}</dd></div>}
      </dl>
      {add && <button type="button" onClick={add}><Plus size={14} aria-hidden="true"/>{t(emi ? 'emiAdd' : 'budgetAddBill')}</button>}
    </div>
}

function R3BillListRow({ row, language, emi, open }: Readonly<{
  row: PlannedBill; language: Language; emi: boolean; open: () => void
}>) {
  const t = text(language)
  const paid = row.paid >= BigInt(row.amountMinor)
  return <button type="button" className="r3-bill-list-row" data-paid={paid || undefined} onClick={open}>
    <span className="r3-emi-bill-name"><strong>{plannedBillName(row, language)}</strong>
      {emi && <small>{t('dueDate')} · <time dateTime={row.dueDate}>{row.dueDate}</time></small>}</span>
    <span className="r3-bill-list-amount">{displayAmount(BigInt(row.amountMinor), language)}</span>
    {paid ? <span className="r3-paid-bill" role="img" aria-label={t('paid')}><CircleCheck size={17} aria-hidden="true"/></span>
      : <ChevronRight size={16} aria-hidden="true"/>}
  </button>
}

function R3BudgetBillLinks({ entries, day, language, filter, plan, actual, pay, add, statement, editBill, allowBillEdit }: Readonly<{
  entries: readonly Entry[]; day: string; language: Language; filter: BillFilter; plan?: bigint; actual?: bigint;
  pay?: (id: string) => void; add?: () => void; statement?: ReactNode; editBill?: SaveBillEdit; allowBillEdit?: boolean
}>) {
  const t = text(language)
  const [selection, setSelection] = useState<string>()
  const [edited, setEdited] = useState(false)
  const visible = plannedBudgetBills(entries, day, filter)
  const total = visible.reduce((sum, row) => sum + BigInt(row.amountMinor), 0n)
  const selected = visible.find(row => row.command.id === selection)
  const updatedNotice = edited && <p><output>{t('billEditNotice')}</output></p>
  if (selected) return <>{updatedNotice}<R3SingleBill key={selected.command.id} row={selected} entries={entries} day={day} language={language}
    back={() => { setSelection(undefined); setEdited(false) }} pay={pay && (() => pay(selected.command.id))}
    allowEdit={allowBillEdit} edit={editBill} onEdited={(_, next) => { setSelection(next.id); setEdited(true) }}/></>
  const emi = filter === 'emi'
  const schedule = emi ? sumEmiSchedule(visible) : undefined
  return <div className="r3-budget-bill-links">
    {updatedNotice}
    {(filter === 'bills' || emi) && <R3BillAllocation language={language} emi={emi} plan={plan}
      actual={actual} total={total} schedule={schedule} add={add}/>}
    {filter === 'school' && add && <button type="button" onClick={add}><Plus size={14} aria-hidden="true"/>{t('budgetAddEducationFee')}</button>}
    {visible.length > 0 ? <TransactionPages key={day + filter} rows={visible} language={language}>{shown => <ul className="daily-breakdown">{shown.map(row => <li key={row.command.id}>
      <R3BillListRow row={row} language={language} emi={emi} open={() => setSelection(row.command.id)}/>
    </li>)}</ul>}</TransactionPages> : <p>{t('noBills')}</p>}
    {statement}
    {schedule && <R3EmiStatement day={day} rows={visible} schedule={schedule} language={language}/>}
  </div>
}

function R3EmiStatement({ day, rows, schedule, language }: Readonly<{
  day: string; rows: readonly PlannedBill[]; schedule: EmiSchedule; language: Language
}>) {
  const t = text(language)
  const amount = (value: bigint) => displayAmount(value, language, 'document')
  const month = day.slice(0, 7)
  return <R3BudgetStatement name={t('emi')} from={month + '-01'} to={recurringDueDate(month, 31)}
    language={language} exportOnly headings={[t('dueDate'), t('entryDescription'), t('amount')]}
    rows={rows.map(row => ({
      command:{id:row.command.id,date:row.dueDate}, description:plannedBillName(row, language), amount:BigInt(row.amountMinor),
    }))}
    totals={[t('emiTotal') + ': ' + amount(schedule.total), t('paid') + ': ' + amount(schedule.paid),
      t('outstanding') + ': ' + amount(schedule.total - schedule.paid)]}/>
}

function R3BudgetSpend({ panelId, mode, rows, bills, language, pay, expense, view }: Readonly<{
  panelId: string; mode: BudgetPanelMode; rows: BudgetRow[]; bills: PlannedBill[]; language: Language;
  pay: (id: string) => void; expense: (row: BudgetRow) => void; view: (row: BudgetRow) => void
}>) {
  const t = text(language)
  const headings = { unused: 'unusedBudget', detail: 'budgetSpendDetail', record: 'budgetRecordSpend' } as const
  const heading = headings[mode]
  const visible = rows.filter(row => {
    if (mode === 'unused') return row.limit !== undefined
    if (mode === 'detail') return row.actual !== 0n
    return (row.limit !== undefined || row.actual !== 0n) && row.category !== 'monthlyBillBudget'
  })
  return <section id={panelId} className="r3-budget-spend-panel" aria-label={t(heading)}>
    <h2>{t(heading)}</h2>
    {mode === 'record' && <><h3>{t('budgetSavedPayments')}</h3>
      {bills.length === 0 ? <p>{t('noBillsToPay')}</p> : <ul>{bills.map(row => <li key={row.command.id}>
        <button type="button" onClick={() => pay(row.command.id)}>{plannedBillName(row, language)}
          <span>{displayAmount(BigInt(row.amountMinor) - row.paid, language)}</span></button>
      </li>)}</ul>}
      <h3>{t('budgetChooseExpense')}</h3></>}
    {visible.length === 0 ? <p>{t('empty')}</p> : <ul>{visible.map(row => <li key={row.key}>
      <button type="button" onClick={() => mode === 'record' ? expense(row) : view(row)}>
        {row.key === 'emi' ? t('emi') : row.name || t(row.category)}
        {mode === 'detail' && <span>{displayAmount(row.actual, language)}</span>}
        {mode === 'unused' && <span>{(row.remaining ?? 0n) < 0n && t('over') + ' · '}
          {displayAmount((row.remaining ?? 0n) < 0n ? -(row.remaining ?? 0n) : row.remaining ?? 0n, language)}</span>}
      </button>
    </li>)}</ul>}
  </section>
}

function R3BudgetGroups({ rows, entries, day, emiSchedule, language, group, onGroup, onCategory, onPlan, setSavings, cards, onManage }: Readonly<{
  rows: BudgetRow[]; entries: readonly Entry[]; day: string; emiSchedule?: EmiSchedule; language: Language; group?: LedgerKey;
  onGroup: (key?: LedgerKey) => void; onCategory: (key: string) => void; onPlan?: (row: BudgetRow) => void;
  setSavings?: () => void; cards?: HouseholdCardPreferences; onManage?: (row: BudgetRow, card: HTMLButtonElement) => void
}>) {
  const t = text(language)
  const detailId = useId()
  const rowByKey = new Map(rows.map(row => [row.key,row]))
  function renderRow(row: BudgetRow) {
    const household = group === 'budgetHousehold'
    const preference = household ? cards?.[row.key] : undefined
    if (preference?.hidden) return null
    return <R3BudgetRow key={row.key} row={row} language={language} open={() => onCategory(row.key)} schedule={row.key === 'emi' ? emiSchedule : undefined}
      wholeCard={household} displayName={preference?.name} manage={household && onManage ? card=>onManage(row,card) : undefined}
      edit={onPlan && !household ? () => onPlan(row) : undefined}/>
  }
  function renderGroup() {
    if (group === 'savingsTitle') return <BankSavings entries={entries} day={day} language={language} onSet={setSavings}/>
    if (group === 'other') return <ul>{rows.filter(row => !row.householdId && !householdBudgetKeys.includes(row.key)).map(renderRow)}</ul>
    return <ul>{householdBudgetKeys.flatMap(key => {
      const row = rowByKey.get(key)
      return row ? [renderRow(row)] : []
    })}{rows.filter(row => row.householdId).map(renderRow)}</ul>
  }
  if (group === 'budgetHousehold') return <div className="r3-budget-groups r3-household-only">{renderGroup()}</div>
  return <div className="r3-budget-groups"><ul>{budgetGroups.map(([key, Icon]) =>
    <li key={key}><button type="button" className="r3-budget-group" aria-expanded={group === key}
      aria-controls={group === key ? detailId : undefined} onClick={() => onGroup(group === key ? undefined : key)}>
      <Icon size={20} aria-hidden="true"/><strong>{t(key)}</strong><ChevronRight size={16} aria-hidden="true"/>
    </button>{group === key && <div className="r3-budget-group-detail" id={detailId}>{renderGroup()}</div>}</li>)}</ul></div>
}

function householdCardHasRecords(entries: readonly Entry[], row: BudgetRow, day: string, scope?: BudgetCategoryScope) {
  if (row.limit !== undefined || budgetTransactions(entries, day, row.key, '0001-01-01', scope).length > 0) return true
  if (row.householdId) return false
  return householdView(entries,day).billRows.some(bill =>
    row.key === 'emi' ? bill.billType === 'emi'
      : bill.billType !== 'emi' && bill.category === row.category)
}

type BudgetNavigation = Readonly<{
  payBill: (id: string) => void; addBill: (kind: BudgetBillKind) => void; editBill?: SaveBillEdit; foodSpend: (kind: FoodEntryKind) => void; setSavings?: () => void;
  household: boolean; setHousehold: (value: boolean) => void; budgetScope: BudgetCategoryScope; categorySaved: (row: CategoryRecord) => void
}>

type BudgetPeriod = 'month' | 'date' | 'range' | 'year'
type BudgetRange = Readonly<{ from: string; to: string }>

function validBudgetRange(range: BudgetRange, day: string) {
  return validDate(range.from) && validDate(range.to) && range.from <= range.to && range.to <= day
}

function RangeDates({ range, day, language, change }: Readonly<{
  range: BudgetRange; day: string; language: Language; change: (range: BudgetRange) => void
}>) {
  const t = text(language)
  return <>
    <label className="r3-range-field">{t('budgetRangeStart')}<input type="date" value={range.from} max={day}
      onChange={event => change({ ...range, from: event.currentTarget.value })}/></label>
    <label className="r3-range-field">{t('budgetRangeEnd')}<input type="date" value={range.to} max={day}
      onChange={event => change({ ...range, to: event.currentTarget.value })}/></label>
  </>
}

function RangeStatement({ entries, range, language, budgetScope, report, initialOpen }: Readonly<{
  entries: readonly Entry[]; range: BudgetRange; language: Language; budgetScope: BudgetCategoryScope; report?: boolean; initialOpen?: boolean
}>) {
  const t = text(language)
  const [open, setOpen] = useState(() => initialOpen ?? globalThis.matchMedia?.('(min-width:760px)').matches ?? false)
  const rows = rangeExpenses(entries, range.from, range.to, budgetScope, report)
  const summary = new Map<string, { name: string; amount: bigint }>()
  const categoryLabel = (row: typeof rows[number]) => row.categoryName || t(row.category === 'emi' || row.category === 'businessCash' || isCategory(row.category) ? row.category : 'other')
  const subcategoryLabel = (row: typeof rows[number]) => {
    if (row.billType && row.billType !== row.category) return t(row.billType)
    const foodKind = foodSpendingKind(row.subcategory)
    return foodKind ? t(foodKind) : row.subcategory || '—'
  }
  for (const row of rows) {
    const prior = summary.get(row.category)
    summary.set(row.category, {name:categoryLabel(row), amount:(prior?.amount ?? 0n) + row.amount})
  }
  const total = rows.reduce((sum, row) => sum + row.amount, 0n)
  const amount = (value: bigint) => displayAmount(value, language, 'document')
  const headings = [t('date'), t('category'), t('budgetRangeSubcategory'), t('entryDescription'), t('expense')]
  const name = t('budgetRangeStatement')
  const rowValues = (row: typeof rows[number]) =>
    [row.command.date, categoryLabel(row), subcategoryLabel(row), row.command.note || '—', amount(row.amount)]
  return <section className="r3-range-statement" aria-label={name}>
    <h2>{name}</h2>
    <p>{t('budgetRangeNote')}</p>
    <dl className="r3-range-totals">
      <div><dt>{t('spent')}</dt><dd>{displayAmount(total, language)}</dd></div>
      {[...summary].map(([key, row]) => <div key={key}><dt>{row.name}</dt><dd>{displayAmount(row.amount, language)}</dd></div>)}
    </dl>
    {rows.length === 0 ? <p>{t('empty')}</p> : <details className="daily-range-details" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>{t('transactionDetails')}</summary>
      <TransactionPages key={range.from + ':' + range.to} rows={rows.toReversed()} language={language}>{shown =>
        <table className="r3-range-wide daily-period-transaction-table" aria-label={name}>
          <thead><tr>{headings.map(value => <th scope="col" key={value}>{value}</th>)}</tr></thead>
          <tbody>{shown.map(row => <tr key={row.command.id}>{rowValues(row).map((cell, i) =>
            <td key={headings[i]}>{i === 3 ? <span className="daily-single-line-description">{cell}</span> : cell}</td>)}</tr>)}</tbody>
        </table>}
      </TransactionPages>
    </details>}
    <LedgerDocumentActions key={range.from + range.to} language={language} format="pdf" empty={!rows.length} document={() => ({
      name, ...range, headings, rows: rows.map(rowValues), totals:[t('spent') + ': ' + amount(total)],
      layout:'range-statement',
    })}/>
  </section>
}

function R3BudgetControls({ language, month, year, date, range, period, today: currentDay, years, onPeriod, onMonth, onYear, onDate, onRange, onSet }: Readonly<{
  language: Language; month: string; year: string; date: string; range: BudgetRange; period: BudgetPeriod; today: string; years: string[];
  onPeriod: (value: BudgetPeriod) => void; onMonth: (value: string) => void; onYear: (value: string) => void;
  onDate: (value: string) => void; onRange: (value: BudgetRange) => void; onSet?: () => void
}>) {
  const t = text(language)
  return <div className={period === 'range' ? 'r3-budget-controls r3-range-controls' : 'r3-budget-controls'} data-period={period} data-set-plan={Boolean(onSet)}>
    <select aria-label={t('budgetPeriod')} value={period} onChange={event => {
      const value = event.currentTarget.value
      if (value === 'month' || value === 'date' || value === 'range' || value === 'year') onPeriod(value)
    }}><option value="month">{t('budgetMonth')}</option><option value="date">{t('budgetDate')}</option>
      <option value="range">{t('budgetDateRange')}</option><option value="year">{t('budgetYear')}</option></select>
    {period === 'year' && <select aria-label={t('budgetYear')} value={year} onChange={event => onYear(event.currentTarget.value)}>
      {years.map(value => <option key={value}>{value}</option>)}
    </select>}
    {period === 'month' && <input type="month" aria-label={t('budgetMonth')} value={month} max={currentDay.slice(0, 7)}
      onChange={event => onMonth(event.currentTarget.value)}/>}
    {period === 'date' && <input type="date" aria-label={t('budgetDate')} value={date} max={currentDay}
      onChange={event => onDate(event.currentTarget.value)}/>}
    {period === 'range' && <RangeDates range={range} day={currentDay} language={language} change={onRange}/>}
    {onSet && <button type="button" onClick={onSet}><Pencil size={14} aria-hidden="true"/>{t('budgetSetPlan')}</button>}
  </div>
}

type BudgetSelection = Readonly<{
  rangeMode: boolean; daily: boolean; yearly: boolean; range: BudgetRange; date: string; month: string; year: string
}>

function budgetCutoff({ rangeMode, daily, range, date, month }: BudgetSelection, rangeValid: boolean, currentDay: string) {
  if (rangeMode && rangeValid) return range.to
  if (daily) return date
  return month === currentDay.slice(0, 7) ? currentDay : recurringDueDate(month, 31)
}

function budgetPeriod({ yearly, rangeMode, daily }: BudgetSelection): BudgetPeriod {
  if (yearly) return 'year'
  if (rangeMode) return 'range'
  return daily ? 'date' : 'month'
}

function budgetHeading({ rangeMode, daily, yearly }: BudgetSelection, r3: boolean): LedgerKey {
  if (rangeMode) return 'budgetDateRange'
  if (daily) return 'budgetDaily'
  return r3 && !yearly ? 'budgetMonthly' : 'budget'
}

function budgetPeriodText({ rangeMode, daily, yearly, range, date, year, month }: BudgetSelection, language: Language) {
  if (rangeMode) return range.from + ' – ' + range.to
  if (daily) return date
  if (yearly) return year
  return new Intl.DateTimeFormat(locale[language], {month:'long', year:'numeric', timeZone:'UTC'}).format(new Date(month + '-01'))
}

function BudgetPanel({ initialMonth, entries, language, category, onCategory, onPlan, onAdd, onSpend, categoryMaster, onCategoryUpdated, r3, householdCardOwner, applyRemoval, removedCards, reviewRemoval }: Readonly<{
  initialMonth?: string; entries: readonly Entry[]; language: Language; category?: string; onCategory: (category?: string) => void;
  onPlan: (row: BudgetRow) => void; onAdd: () => void; onSpend: (row: BudgetRow) => void;
  categoryMaster?: CategoryStore; onCategoryUpdated: () => void; r3?: BudgetNavigation; householdCardOwner?: string; applyRemoval?: (row: BudgetRow) => Promise<void>; removedCards?: ReadonlySet<string>; reviewRemoval?: (row:BudgetRow) => Promise<number>
}>) {
  const t = text(language)
  const currentDay = today()
  const currentMonth = currentDay.slice(0, 7)
  const [month, setMonth] = useState(initialMonth ?? currentMonth)
  const [year, setYear] = useState(currentMonth.slice(0, 4))
  const [yearly, setYearly] = useState(false)
  const [date, setDate] = useState(currentDay)
  const [daily, setDaily] = useState(false)
  const [rangeMode, setRangeMode] = useState(false)
  const [range, setRange] = useState<BudgetRange>(() => ({ from: (initialMonth ?? currentMonth) + '-01',
    to: initialMonth && initialMonth < currentMonth ? recurringDueDate(initialMonth, 31) : currentDay }))
  const [group, setGroup] = useState<LedgerKey>()
  const [addingHousehold, setAddingHousehold] = useState(false)
  const [newHouseholdId, setNewHouseholdId] = useState<string>()
  const [cards, setCards] = useState(() => householdCardPreferences(householdCardOwner))
  const [cardTarget, setCardTarget] = useState<{row: BudgetRow; button: HTMLButtonElement}>()
  const [cardNotice, setCardNotice] = useState<LedgerKey>()
  const cardStatus = useRef<HTMLOutputElement>(null)
  useEffect(() => {
    if (!newHouseholdId) return
    const card = document.getElementById('household-budget-card-' + newHouseholdId)
    card?.focus({preventScroll:true})
    card?.closest('li')?.scrollIntoView?.({block:'nearest'})
  }, [newHouseholdId])
  const [spendMode, setSpendMode] = useState<BudgetPanelMode>()
  const spendPanelId = useId()
  function toggleSpend(mode: BudgetPanelMode) {
    setSpendMode(current => current === mode ? undefined : mode)
  }
  const house = r3?.household === true
  function chooseGroup(value?: LedgerKey) {
    if (value === 'budgetHousehold') { r3?.setHousehold(true); setSpendMode(undefined) }
    else setGroup(value)
  }
  const categoryHeading = useRef<HTMLHeadingElement>(null)
  const rangeValid = validBudgetRange(range, currentDay)
  const selection = { rangeMode, daily, yearly, range, date, month, year }
  const day = budgetCutoff(selection, rangeValid, currentDay)
  const span: BudgetSpan = rangeMode && rangeValid ? range.from : daily
  const spendingOnly = daily || rangeMode
  const months = yearly ? budgetYearMonths(entries, year, currentDay, r3?.budgetScope) : []
  const periodRows = yearly ? yearlyBudgets(months) : budgets(entries, day, span, r3?.budgetScope)
  const rows = spendingOnly ? periodRows.map(row => ({ ...row, limit: undefined, remaining: undefined })) : periodRows
  const foodDetail = r3 ? foodSpendingKinds.find(kind => kind === category) : undefined
  const selected = rows.find(row => row.key === (foodDetail ? 'food' : category))
  const total = rows.reduce((sum, row) => sum + (row.limit ?? 0n), 0n)
  const spent = rows.reduce((sum, row) => sum + row.actual, 0n)
  const editable = !spendingOnly && !yearly && month === currentMonth
  function payBudgetBill(id: string) {
    if (!editable) return
    onCategory(undefined)
    setSpendMode(undefined)
    r3?.payBill(id)
  }
  function addBudgetBill(kind: BudgetBillKind) {
    onCategory(undefined)
    r3?.addBill(kind)
  }
  function editBudgetPlan(row: BudgetRow) {
    onCategory(undefined)
    onPlan(row)
  }
  const years = [...new Set([currentMonth.slice(0, 4), ...entries.map(row => row.command.date.slice(0, 4))])].sort((a, b) => b.localeCompare(a))
  return <section className="daily-budget-dashboard">
    {house ? <div className="daily-budget-category-heading"><h1>{t('budgetHousehold')}</h1>
      {editable && categoryMaster && <button type="button" onClick={() => setAddingHousehold(true)}><Plus size={20} aria-hidden="true"/>{t('addCategory')}</button>}</div>
      : <h1>{t(budgetHeading(selection, Boolean(r3)))}</h1>}
    {house && addingHousehold && categoryMaster && r3 && <QuickCategoryCreate master={categoryMaster}
      parentId={householdCategoryRoot} household language={language} onCancel={() => setAddingHousehold(false)}
      onSaved={row => { r3.categorySaved(row); setAddingHousehold(false); setNewHouseholdId(row.id) }}/>}
    {house ? <p className="r3-budget-current-period">{budgetPeriodText(selection, language)}</p> : renderPeriodControls()}
    {house && householdCardOwner && renderCardSettings(householdCardOwner)}
    {renderBudgetBody()}
  </section>

  function renderCardSettings(owner: string) {
    const title = (row: BudgetRow) => cards[row.key]?.name || (row.key === 'emi' ? t('emi') : row.name || t(row.category))
    return <>
      <output ref={cardStatus} tabIndex={-1} aria-live="polite">{cardNotice && t(cardNotice)}</output>
      {cardTarget && <HouseholdCardActions name={title(cardTarget.row)} language={language} allowRemove={Boolean(applyRemoval)} removeRecords
        reviewRemoval={reviewRemoval ? ()=>reviewRemoval(cardTarget.row) : undefined}
        hasRecords={householdCardHasRecords(entries,cardTarget.row,currentDay,r3?.budgetScope)}
        close={() => { setCardTarget(undefined); cardTarget.button.focus() }}
        update={async patch => {
          if (patch.hidden) {
            if (!applyRemoval) throw new Error('DAILY_CATEGORY_ATOMIC_REMOVAL_UNAVAILABLE')
            await applyRemoval(cardTarget.row)
          } else setCards(saveHouseholdCardPreference(owner,cardTarget.row.key,patch))
          setCardTarget(undefined)
          setCardNotice(patch.hidden ? 'budgetCardRemoved' : 'budgetCardRenamed')
          if (patch.hidden) cardStatus.current?.focus()
          else cardTarget.button.focus()
        }}/>}
    </>
  }

  function renderPeriodControls() {
    if (r3) return <R3BudgetControls language={language} month={month} year={year} date={date} range={range} today={currentDay}
      years={years} period={budgetPeriod(selection)}
      onPeriod={value => { setDaily(value === 'date'); setRangeMode(value === 'range'); setYearly(value === 'year'); onCategory(undefined); setSpendMode(undefined) }}
      onMonth={value => { if (validDate(value + '-01') && value <= currentMonth) { setMonth(value); setSpendMode(undefined) } }}
      onYear={setYear} onRange={value => { setRange(value); onCategory(undefined); setSpendMode(undefined) }} onDate={value => { if (validDate(value) && value <= currentDay) setDate(value) }}
      onSet={editable ? () => chooseGroup('budgetHousehold') : undefined}/>
    return <div className="daily-budget-controls">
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
  }

  function renderBudgetBody() {
    if (rangeMode && r3) return rangeValid
      ? <RangeStatement entries={entries} range={range} language={language} budgetScope={r3.budgetScope}/>
      : <p role="alert">{t('budgetRangeInvalid')}</p>
    return <>
      {!house && renderBudgetOverview()}
      {renderCategoryGroups()}
      {!house && renderBudgetExport()}
      {renderBudgetDetails()}
      {!house && editable && categoryMaster && <CategoryMasterPanel master={categoryMaster} language={language} onUpdated={onCategoryUpdated}/>}
    </>
  }

  function renderBudgetOverview() {
    return <>
    <BudgetHero r3={Boolean(r3)} daily={spendingOnly} range={rangeMode} limit={total} actual={spent} language={language}
      yearly={yearly && year === currentMonth.slice(0, 4)}
      spendDetail={r3 ? {open: spendMode === 'detail', panelId: spendPanelId, toggle: () => toggleSpend('detail')} : undefined}
      remainingDetail={r3 ? {open: spendMode === 'unused', panelId: spendPanelId, toggle: () => toggleSpend('unused')} : undefined}
      spendActions={r3 && editable && <button type="button" className="r3-budget-record"
        aria-expanded={spendMode === 'record'} aria-controls={spendMode === 'record' ? spendPanelId : undefined}
        onClick={() => toggleSpend('record')}><WalletCards size={19} aria-hidden="true"/>
        <span>{t('budgetRecordSpend')}</span><ChevronRight size={17} aria-hidden="true"/></button>}/>
    {spendMode && <R3BudgetSpend panelId={spendPanelId} mode={spendMode} rows={rows} language={language}
      bills={editable ? plannedBudgetBills(entries, currentDay).filter(row => row.paid < BigInt(row.amountMinor)) : []}
      pay={payBudgetBill} expense={row => {
        setSpendMode(undefined)
        if (r3 && (row.key === 'food' || row.key === 'emi')) onCategory(row.key)
        else onSpend(row)
      }} view={row => onCategory(row.key)}/>}
    <div className="daily-budget-category-heading">
      <h2 ref={categoryHeading} tabIndex={r3 ? -1 : undefined}>{t('budgetCategories')}</h2>
      {editable && <button type="button" onClick={onAdd}><Plus size={21} aria-hidden="true"/>{t('addCategory')}</button>}
    </div>
    </>
  }

  function renderCategoryGroups() {
    if (r3) return <R3BudgetGroups rows={rows} entries={entries} day={day} emiSchedule={spendingOnly || yearly ? undefined : sumEmiSchedule(plannedBudgetBills(entries, day, 'emi'))} language={language} group={house ? 'budgetHousehold' : group} onGroup={chooseGroup}
      onCategory={onCategory} onPlan={editable ? onPlan : undefined}
      cards={removedCards?.size ? {...cards,...Object.fromEntries([...removedCards].map(key=>[key,{hidden:true}]))} : cards}
      onManage={householdCardOwner ? (row,button)=>{setCardNotice(undefined);setCardTarget({row,button})} : undefined}
      setSavings={editable ? r3.setSavings : undefined}/>
    return <div className="daily-budget-list">{rows.map(row =>
      <BudgetCategoryButton key={row.key} row={row} language={language} onSelect={onCategory}/>)}</div>
  }

  function renderBudgetExport() {
    return <LedgerDocumentActions language={language} format={r3 ? 'pdf' : 'xlsx'} empty={!rows.length} document={() => {
      const from = yearly ? year + '-01-01' : budgetStart(day, span)
      const yearEnd = year === currentMonth.slice(0, 4) ? currentDay : year + '-12-31'
      const to = yearly ? yearEnd : day
      const amount = (value: bigint) => displayAmount(value, language)
      return {
        name: t('budget'), from, to,
        ...(r3 && {layout: 'budget-summary' as const}),
        headings: [t('category'), t('budget'), t('expense'), t('remaining')],
        rows: rows.map(row => [row.key === 'emi' ? t('emi') : row.name || t(row.category), row.limit === undefined ? '—' : amount(row.limit),
          amount(row.actual), row.limit === undefined ? '—' : amount(row.limit - row.actual)]),
        totals: spendingOnly ? [t('expense'), amount(spent)] : [t('budget'), amount(total), t('expense'), amount(spent), t('remaining'), amount(total - spent)],
      }
    }}/>
  }

  function renderBudgetDetails() {
    return <BudgetDetails row={selected} foodDetail={foodDetail} onFoodDetail={onCategory} day={day} entries={entries} language={language}
      months={months} exactDate={span} budgetScope={r3?.budgetScope} r3={Boolean(r3)} payBill={editable && r3 ? payBudgetBill : undefined}
      addBill={editable && r3 ? addBudgetBill : undefined} editBill={editable ? r3?.editBill : undefined}
      onFoodSpend={editable && r3 ? kind => { onCategory(undefined); r3.foodSpend(kind) } : undefined} editable={editable} onClose={() => onCategory(undefined)} onPlan={editBudgetPlan} onSpend={row => { onCategory(undefined); onSpend(row) }}
      onMonth={period => { setMonth(period); setYearly(false) }}/>
  }
}

function R3FoodSpending({ entries, day, language, exactDate, open }: Readonly<{
  entries: readonly Entry[]; day: string; language: Language; exactDate: BudgetSpan; open: (kind: FoodSpendingKind) => void
}>) {
  const t = text(language)
  const { amounts, plain } = foodSpending(entries, day, exactDate)
  return <section className="r3-food-spending" aria-label={t('foodSpendTypes')}>
    <h3>{t('foodSpendTypes')}</h3>
    <ul>{foodSpendingKinds.map(kind => <li key={kind}>
      <button type="button" onClick={() => open(kind)}>
        <strong>{t(kind)}</strong><span>{displayAmount(amounts[kind], language)}</span><ChevronRight size={15} aria-hidden="true"/>
      </button>
    </li>)}</ul>
    {plain !== 0n && <p>{t('foodPlain')} · {displayAmount(plain, language)}</p>}
  </section>
}

function R3FoodDetail({ kind, entries, day, exactDate, language, record }: Readonly<{
  kind: FoodSpendingKind; entries: readonly Entry[]; day: string; exactDate: BudgetSpan;
  language: Language; record?: () => void
}>) {
  const t = text(language)
  const name = t('food') + ' / ' + t(kind)
  const from = budgetStart(day, exactDate)
  const rows = foodCategoryTransactions(entries, day, exactDate, kind)
  const total = rows.reduce((sum, item) => sum + item.amount, 0n)
  return <section className="r3-food-detail" aria-label={name}>
    <p><time dateTime={from}>{from}</time>{day !== from && <> · <time dateTime={day}>{day}</time></>}</p>
    <p className="r3-food-detail-total">{t('spent')} <strong>{displayAmount(total, language)}</strong></p>
    <R3BudgetStatement name={name} from={from} to={day} language={language}
      rows={rows.map(item => ({...item, description: item.command.note || '—'}))}
      totals={[t('spent') + ': ' + displayAmount(total, language, 'document')]}
      action={record && <button type="button" className="daily-primary" onClick={record}>{t('expense')} · {t(kind)}</button>}/>
  </section>
}

type BudgetStatementRow = { command: Pick<Command, 'id' | 'date'>; amount: bigint; description: string }

function R3BudgetStatement({ name, from, to, language, rows, totals, action, allowEmpty, heading, exportOnly, showExport = true, headings: customHeadings }: Readonly<{
  name: string; from: string; to: string; language: Language; rows: readonly BudgetStatementRow[];
  totals: string[]; action?: ReactNode; allowEmpty?: boolean; heading?: boolean; exportOnly?: boolean; showExport?: boolean; headings?: string[]
}>) {
  const t = text(language)
  const headings = customHeadings ?? [t('date'), t('entryDescription'), t('expense')]
  return <>
    {heading && <h3>{name}</h3>}
    {!exportOnly && (rows.length === 0 ? <p>{t('empty')}</p> : <TransactionPages key={name + from + to} rows={rows.toSorted((a,b) => b.command.date.localeCompare(a.command.date))} language={language}>{shown => <table className="r3-budget-statement-table" aria-label={name}>
      <thead><tr>{headings.map((label, index) => <th key={label} scope="col" className={index === 1 ? 'r3-food-description' : undefined}>{label}</th>)}</tr></thead>
      <tbody>{shown.map(item => <tr key={item.command.id}>
        <td><time dateTime={item.command.date}>{item.command.date}</time></td>
        <td className="r3-food-description"><span className="daily-single-line-description">{item.description}</span></td>
        <td>{displayAmount(item.amount, language)}</td>
      </tr>)}</tbody>
    </table>}</TransactionPages>)}
    {action}
    {showExport && <LedgerDocumentActions key={name} language={language} format="pdf" empty={!allowEmpty && rows.length === 0} document={() => ({
      name, from, to, headings, layout: 'budget-statement',
      rows: rows.map(item => [item.command.date, item.description, displayAmount(item.amount, language, 'document')]),
      totals,
    })}/>}
  </>
}

function R3CategoryStatement({ entries, day, category, title, language, exactDate, plan, action, budgetScope, showGroups = true, showExport = true }: Readonly<{
  entries: readonly Entry[]; day: string; category: string; title: string; language: Language; exactDate: BudgetSpan;
  plan?: bigint; action?: ReactNode; budgetScope?: BudgetCategoryScope; showGroups?: boolean; showExport?: boolean
}>) {
  const t = text(language)
  const [selection, setSelection] = useState<string>()
  const transactions = budgetTransactions(entries, day, category, exactDate, budgetScope)
  const nameOf = (row: (typeof transactions)[number]) => row.billType ? t(row.billType) : row.name || title
  const groups = new Map<string, { name: string; amount: bigint }>()
  for (const row of transactions) if (row.billType || row.name)
    groups.set(row.key, {name:nameOf(row), amount:(groups.get(row.key)?.amount ?? 0n) + row.amount})
  const active = selection === undefined ? undefined : groups.get(selection)
  const rows = active ? transactions.filter(row => row.key === selection) : transactions
  const total = rows.reduce((sum, row) => sum + row.amount, 0n)
  const amount = (value: bigint) => displayAmount(value, language, 'document')
  const totals = [t('spent') + ': ' + amount(total)]
  if (!active && !exactDate && plan !== undefined) totals.push(t('planned') + ': ' + amount(plan), t('remaining') + ': ' + amount(plan - total))
  const name = active ? title + ' / ' + active.name : title
  return <section className="r3-budget-statement" aria-label={name + ' · ' + t('spent')}>
    {active ? <button type="button" onClick={() => setSelection(undefined)}>{shellText(language, 'back')} · {title}</button> :
      showGroups && groups.size > 0 && <ul className="daily-breakdown">{[...groups].map(([key, group]) =>
        <li key={key}><button type="button" onClick={() => setSelection(key)}>{group.name}<span>{displayAmount(group.amount, language)}</span></button></li>)}</ul>}
    {active && <p>{t('spent')} · {displayAmount(total, language)}</p>}
    <R3BudgetStatement name={name} from={budgetStart(day, exactDate)} to={day}
      language={language} heading={!!active} showExport={showExport} totals={totals} allowEmpty={!active && plan !== undefined} action={active ? undefined : action}
      rows={rows.map(item => ({...item, description:item.command.note || nameOf(item)}))}/>
  </section>
}

function budgetDetailTitle(language: Language, row?: BudgetRow, foodDetail?: FoodSpendingKind) {
  const t = text(language)
  if (foodDetail) return t('food') + ' / ' + t(foodDetail)
  if (!row) return t('budget')
  return row.key === 'emi' ? t('emi') : row.name || t(row.category)
}

function BudgetDetailAmounts({ row, language, exactDate, r3 }: Readonly<{
  row: BudgetRow; language: Language; exactDate: BudgetSpan; r3: boolean
}>) {
  const t = text(language)
  if (exactDate) return <p>{t(typeof exactDate === 'string' ? 'spent' : 'dayExpense')} · {displayAmount(row.actual, language)}</p>
  if (r3 && row.limit === undefined) return <p>{t('budgetNoRemaining')} · {t('spent')} {displayAmount(row.actual, language)}</p>
  return <BudgetChartAmounts limit={row.limit ?? 0n} actual={row.actual} language={language}/>
}

function BudgetDetails({ row, foodDetail, onFoodDetail, day, entries, language, months, exactDate, budgetScope, r3, payBill, addBill, editBill, onFoodSpend, editable, onClose, onPlan, onMonth, onSpend }: Readonly<{
  row?: BudgetRow; foodDetail?: FoodSpendingKind; onFoodDetail: (kind?: string) => void; day: string; entries: readonly Entry[]; language: Language; months: ReturnType<typeof budgetYearMonths>
  exactDate: BudgetSpan; budgetScope?: BudgetCategoryScope; r3: boolean; payBill?: (id: string) => void; addBill?: (kind: BudgetBillKind) => void; editBill?: SaveBillEdit; onFoodSpend?: (kind: FoodEntryKind) => void; editable: boolean; onClose: () => void; onPlan: (row: BudgetRow) => void; onMonth: (month: string) => void; onSpend: (row: BudgetRow) => void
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
  const title = budgetDetailTitle(language, row, foodDetail)
  const billKind = row?.key === 'emi' ? 'emi' : 'monthlyBillBudget'
  const billList = r3 && (row?.key === 'monthlyBillBudget' || row?.key === 'emi') && months.length === 0 && !exactDate
  const foodList = r3 && row?.key === 'food' && months.length === 0
  const record = row && editable && !billList && !foodList
    ? <button type="button" onClick={() => onSpend(row)}>{row.key === 'education' ? t('budgetEducationExtra') : t('expense') + ' · ' + title}</button> : undefined
  return <dialog className="daily-detail-dialog" ref={dialog} aria-labelledby={titleId} onClose={onClose}
    onCancel={event => { if (pendingLedgerEntry()) event.preventDefault(); else if (foodDetail) { event.preventDefault(); onFoodDetail('food') } }}
    open={open && typeof HTMLDialogElement !== 'undefined' && !HTMLDialogElement.prototype.showModal ? true : undefined}>
    <div className="daily-section-heading">
      <h2 id={titleId}>{title}</h2>
      <button type="button" onClick={() => { if (!pendingLedgerEntry()) { if (foodDetail) onFoodDetail('food'); else onClose() } }}>{foodDetail ? shellText(language, 'back') : t('cancel')}</button>
    </div>
    {renderDetails()}
  </dialog>

  function renderCategoryEntries(row: BudgetRow) {
    if (months.length > 0) return <BudgetMonthBreakdown months={months} category={row.key} language={language} onSelect={onMonth}/>
    if (r3) return <R3CategoryStatement key={row.key + day + exactDate} category={row.key} title={title} entries={entries} day={day} language={language}
      exactDate={exactDate} budgetScope={budgetScope} plan={row.limit} action={record} showGroups={row.key !== 'education'}/>
    return <BudgetEntries entries={entries} day={day} row={row} language={language} exactDate={exactDate}/>
  }

  function renderBillList(row: BudgetRow) {
    return <R3BudgetBillLinks entries={entries} key={day + billKind} day={day} language={language} filter={billKind === 'emi' ? 'emi' : 'bills'}
        plan={row.limit} actual={row.actual} pay={payBill} editBill={editBill} allowBillEdit={editable && billKind === 'monthlyBillBudget'} add={addBill && (() => addBill(billKind))}
        statement={<R3CategoryStatement key={day} category={row.key} title={title} entries={entries} day={day} language={language} exactDate={false} budgetScope={budgetScope} plan={row.limit} showGroups={false} showExport={billKind !== 'emi'}/>}/>
  }

  function renderDetails() {
    if (foodDetail) return <R3FoodDetail key={foodDetail} kind={foodDetail} entries={entries} day={day} exactDate={exactDate} language={language}
      record={onFoodSpend ? () => onFoodSpend(foodDetail) : undefined}/>
    if (!row) return null
    return <>
      {!billList && <BudgetDetailAmounts row={row} language={language} exactDate={exactDate} r3={r3}/>}
      {foodList && <R3FoodSpending entries={entries} day={day} language={language} exactDate={exactDate} open={onFoodDetail}/>}
      {r3 && row.key === 'education' && months.length === 0 && !exactDate &&
        <R3BudgetBillLinks entries={entries} day={day} language={language} filter="school" pay={payBill} add={addBill && (() => addBill('school'))}/>}
      {!billList && !foodList && renderCategoryEntries(row)}
      {billList && renderBillList(row)}
      {!billList && (!r3 || foodList || months.length > 0) && <LedgerDocumentActions key={foodList ? 'food-root' : 'budget-category'} language={language}
        format={r3 ? 'pdf' : 'xlsx'} document={() => {
        const amount = (value: bigint) => displayAmount(value, language)
        const yearly = months.length > 0
        const year = months[0]?.month.slice(0, 4)
        const yearEnd = year === today().slice(0, 4) ? today() : year + '-12-31'
        return {
          name: foodList ? title : t('budget') + ' · ' + title,
          from: yearly ? months[0].month + '-01' : budgetStart(day, exactDate),
          to: yearly ? yearEnd : day,
          headings: yearly ? [t('date'), t('budget'), t('expense')] : [t('date'), t('descriptionColumn'), t('expense')],
          rows: yearly ? months.map(({ month, rows }) => {
            const selected = rows.find(item => item.key === row.key)
            return [month, selected?.limit === undefined ? '—' : amount(selected.limit), selected ? amount(selected.actual) : '—']
          }) : budgetTransactions(entries, day, row.key, exactDate, budgetScope).map(item => [item.command.date,
            item.command.note || (item.billType ? t(item.billType) : item.name || title), amount(item.amount)]),
          totals: exactDate ? [t('expense'), amount(row.actual)] : [t('budget'), row.limit === undefined ? '—' : amount(row.limit), t('expense'), amount(row.actual)],
          ...(foodList && {layout: 'budget-statement' as const}),
          ...(r3 && yearly && {layout: 'budget-summary' as const}),
        }
      }}/>}
      {editable && !billList && <button type="button" className="daily-primary" onClick={() => onPlan(row)}>{t('plan')} · {title}</button>}
      {!r3 && record}
    </>
  }
}

function BudgetEntries({ entries, day, row, language, exactDate }: Readonly<{
  entries: readonly Entry[]; day: string; row: BudgetRow; language: Language; exactDate: BudgetSpan
}>) {
  const t = text(language)
  const title = row.name || t(row.category)
  function entryName(name: string) {
    const kind = row.key === 'food' && foodSpendingKind(name)
    return kind ? t(kind) : name || title
  }
  return <>
    {!exactDate && <ul className="daily-breakdown">{budgetBreakdown(entries, day, row.key).map(([key, item]) =>
      <li key={key}><span>{item.billType ? t(item.billType) : entryName(item.name)}</span><strong>{displayAmount(item.amount, language)}</strong></li>)}</ul>}
    <TransactionPages key={day + row.key + exactDate} rows={budgetTransactions(entries, day, row.key, exactDate)} language={language}>{shown =>
    <ul className="daily-breakdown">{shown.map(item =>
      <li key={item.command.id}>
        <span><time dateTime={item.command.date}>{item.command.date}</time> · <span className="daily-single-line-description">{item.command.note || (item.billType ? t(item.billType) : entryName(item.name))}</span></span>
        <strong>{displayAmount(item.amount, language)}</strong>
      </li>)}</ul>}</TransactionPages>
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
  const { balance, month, day: daily } = summarizeDailyIncome(entries, day)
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

function expenseWeeks(entries: readonly Entry[], period: string, cutoff: string) {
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
  return { weeks, peak }
}

function LedgerReports({ entries, language, day, categoryRecords, categoryAssignments, monthlyShare, businessAvailable }: Readonly<{
  entries: readonly Entry[]; language: Language; day: string;
  categoryRecords: readonly CategoryRecord[]; categoryAssignments: readonly CategoryAssignment[]; monthlyShare?: ReactNode; businessAvailable: boolean
}>) {
  const t = text(language)
  const [period, setPeriod] = useState(day.slice(0, 7))
  const [mode, setMode] = useState<'month' | 'range' | 'year'>('month')
  const [detailsOpen, setDetailsOpen] = useState(false)
  const yearly = mode === 'year'
  const [range, setRange] = useState(() => ({from: day.slice(0, 7) + '-01', to: day}))
  const [year, setYear] = useState(day.slice(0, 4))
  const end = recurringDueDate(period, 31)
  const cutoff = period === day.slice(0, 7) ? day : end
  const categoryRows = budgets(entries, cutoff, false, undefined, true).filter(row => row.actual !== 0n)
  const stableRows = categoryTotals(entries, period, categoryRecords, categoryAssignments)
  const { month } = summarizeDailyIncome(entries, cutoff)
  const { weeks, peak } = expenseWeeks(entries, period, cutoff)
  const yearRows = yearly ? yearlyBudgets(budgetYearMonths(entries, year, day, undefined, true)) : []
  const money = (amount: bigint) => displayAmount(amount, language, 'document')
  const report = () => yearly ? {
    name: t('reportsTab'), from: year + '-01-01', to: year === day.slice(0, 4) ? day : year + '-12-31',
    headings: [t('budgetCategories'), t('monthOut'), t('budget')],
    rows: yearRows.map(row => [row.key === 'emi' ? t('emi') : row.name || t(row.category), money(row.actual), row.key === 'emi' ? '—' : money(row.limit ?? 0n)]),
    totals: [money(yearRows.reduce((total, row) => total + row.actual, 0n))],
  } : {
    name: t('reportsTab'), from: period + '-01', to: cutoff,
    headings: [t('descriptionColumn'), t('amount')],
    rows: [
      ...categoryRows.map(row => [row.key === 'emi' ? t('emi') : row.name || t(row.category), money(row.actual)]),
      ...stableRows.map(row => [row.parent ? row.parent + ' › ' + row.name : row.name, money(row.amount)]),
      ...weeks.map(({ amount }, index) => [t('week') + ' ' + (index + 1), money(amount)]),
    ],
    totals: [t('monthIn') + ': ' + money(month.income), t('monthOut') + ': ' + money(month.expense)],
  }
  return <section className="daily-panel daily-report-page">
    <h1>{t('reportsTab')}</h1>
    <div className="daily-period-toggle">
      <button type="button" aria-pressed={mode === 'month'} onClick={() => setMode('month')}>{t('budgetMonth')}</button>
      {mode !== 'range' && <button type="button" onClick={() => setMode('range')}>{t('budgetDateRange')}</button>}
      <button type="button" aria-pressed={yearly} onClick={() => setMode('year')}>{t('budgetYear')}</button>
    </div>
    {mode === 'range' && <div className="r3-range-controls r3-range-report-controls">
        <span className="r3-range-current">{t('budgetDateRange')}</span>
        <RangeDates range={range} day={day} language={language} change={setRange}/>
      </div>}
    {yearly && <select aria-label={t('budgetYear')} value={year} onChange={event => setYear(event.target.value)}>
        {Array.from(new Set([day.slice(0, 4), ...entries.map(({ command }) => command.date.slice(0, 4))])).sort((a, b) => b.localeCompare(a)).map(value => <option key={value}>{value}</option>)}
      </select>}
    {mode === 'month' && <label>{t('reportMonth')}<input type="month" value={period} max={day.slice(0, 7)}
      onChange={event => { if (event.target.value) setPeriod(event.target.value) }}/></label>}
    {(mode !== 'range' || validBudgetRange(range, day)) &&
      <ReportOverview entries={entries} language={language} range={mode === 'range' ? range : statementRange()}
        budgetScope={budgetCategoryScope(categoryRecords, categoryAssignments)} businessAvailable={businessAvailable}/>}
    {renderReportMode()}
    {mode !== 'range' && <>
      <LedgerDocumentActions document={report} language={language}/>
      <details className="daily-period-report-details" open={detailsOpen} onToggle={event => setDetailsOpen(event.currentTarget.open)}>
        <summary>{t('transactionStatement')}</summary>
        {detailsOpen && <RangeStatement key={mode + period + year} entries={entries}
          range={statementRange()}
          language={language} budgetScope={budgetCategoryScope(categoryRecords, categoryAssignments)} report initialOpen/>}
      </details>
    </>}
    {mode === 'month' && monthlyShare}
  </section>

  function statementRange() {
    if (!yearly) return {from: period + '-01', to: cutoff}
    const yearEnd = year === day.slice(0, 4) ? day : year + '-12-31'
    return {from: year + '-01-01', to: yearEnd}
  }

  function renderReportMode() {
    if (mode === 'range') return <>
      {validBudgetRange(range, day)
        ? <RangeStatement entries={entries} range={range} language={language} budgetScope={budgetCategoryScope(categoryRecords, categoryAssignments)} report/>
        : <p role="alert">{t('budgetRangeInvalid')}</p>}
    </>
    if (yearly) return <>
      <h2>{t('budgetCategories')}</h2>
      <ul className="daily-history">{yearRows.map(row =>
        <li key={row.key}><span>{row.key === 'emi' ? t('emi') : row.name || t(row.category)}</span><strong>{displayAmount(row.actual, language)}{row.key !== 'emi' && ' / ' + displayAmount(row.limit ?? 0n, language)}</strong>
          {row.key !== 'emi' && <BudgetMeter actual={row.actual} limit={row.limit ?? 0n} language={language}/>}</li>)}</ul>
    </>
    return <>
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
      <li key={row.key}><span>{row.key === 'emi' ? t('emi') : row.name || t(row.category)}</span><strong>{displayAmount(row.actual, language)}</strong></li>)}</ul>}
    <details className="daily-period-report-details">
    <summary>{shellText(language,'weeklyBreakdown')}</summary>
    <ol className="daily-report-weeks">{weeks.map(({ startDay, amount }, index) => {
      const weekLabel = t('week') + ' ' + (index + 1)
      return <li key={startDay}>
        <span>{weekLabel} · {displayAmount(amount, language)}</span>
        <progress max={Number(peak)} value={Number(amount < 0n ? -amount : amount)} aria-label={weekLabel}/>
      </li>
    })}</ol>
    </details>
    </>
  }
}

function opensEntryModal(flow: Flow | undefined) {
  return flow?.kind === 'income' || flow?.kind === 'expense' || (flow?.kind === 'reversal' && Boolean(flow.confirmDelete))
}

function isR3QuickEntry(shell:LedgerShellLinks | undefined, flow:Flow | undefined) {
  return Boolean(shell && flow && 'shellContext' in flow && flow.shellContext==='quick')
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

function prependBusinessSave(prior: readonly Entry[], additions: readonly Entry[]) {
  const addedIds = new Set(additions.map(entry => entry.command.id))
  return [...additions, ...prior.filter(entry => !addedIds.has(entry.command.id))]
}

function upsertBudgetCategory(prior: readonly CategoryRecord[], row: CategoryRecord) {
  return [...prior.filter(item => item.id !== row.id), row]
}

export default function DailyLedger({ store, language, shell, shellView: Shell, preview = false, web = false, separateBackup = false, shareMonthlyReport, householdCardOwner, previewHouseholdRemoval }: Props) {
  const t = text(language)
  const [entries, setEntries] = useState<readonly Entry[] | 'failed'>()
  const [attempt, setAttempt] = useState(0)
  const [flow, setFlow] = useState<Flow>()
  const [entrySequence,setEntrySequence] = useState(0)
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
    if (target !== 'budget') setBudgetHousehold(false)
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
  const [budgetHousehold, setBudgetHousehold] = useState(false)
  const [removedCards, setRemovedCards] = useState<ReadonlySet<string>>(()=>new Set())
  const removalIntent=useRef<HouseholdRemovalRequest | undefined>(undefined)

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
      const cardDialog = document.querySelector<HTMLDialogElement>('.r3-household-card-actions[open]')
      if (cardDialog) { cardDialog.close(); event.preventDefault(); return }
      const dateDialog = document.querySelector<HTMLDialogElement>('.daily-home-heading dialog[open]')
      if (dateDialog) dateDialog.close()
      else if (businessDeleteId) setBusinessDeleteId(undefined)
      else if (draftOpen) closeDraft()
      else if (!closeLedgerDetail({personSelection, historyPersonId, billGroup, budgetCategory, page}, {
        person: setPersonSelection, history: setHistoryPersonId, bills: setBillGroup, budget: setBudgetCategory,
      })) {
        if (page === 'budget' && budgetHousehold) setBudgetHousehold(false)
        else if (onShellHome) window.history.back()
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
  }, [flow, businessDraft, businessDeleteId, page, billGroup, budgetCategory, budgetHousehold, historyPersonId, personSelection, layer, onShellHome, openLedger])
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
      setEntries(visibleHouseholdLedger(entriesFromStore))
      const removed=removalMarkers(entriesFromStore)
      if(!preview) setRemovedCards(new Set(removed.map(row=>row.key)))
      setRefreshFailed(false)
      if (store.categoryAssignments) {
        try {
          const links = await store.categoryAssignments()
          if (current) setCategoryAssignments(links)
        } catch { if (current) setCategoryAssignments([]) }
      }
    })()
    return () => { current = false }
  }, [store, attempt, preview])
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
  const quickEntry = isR3QuickEntry(shell,flow)
  function renderShell(content:ReactNode, journal?:readonly Entry[]) {
    if (!shell || !Shell) return content
    const editable = Boolean(store.businessAccounts && journal && !refreshFailed)
    const lookup = (id:string) => journal && businessHistory(journal).find(command => command.id === id)
    return <Shell page={page} section={section} quickEntry={quickEntry} entries={journal} language={language} links={shell} layer={layer} setLayer={setLayer}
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
  const activeCategoryRecords=categoryRecords.filter(row=>!removedCards.has(householdBudgetNote(row.id)))
  const billIssues = useMemo(() => Array.isArray(entries)
    ? billReviewIssues(effectiveLedgerEntries(entries), today()) : [], [entries])
  if (!entries || entries==='failed') return renderShell(loadNotice)

  if (businessDraft) return renderBusinessDraft(businessDraft, entries)
  return renderReady(entries)

  function renderBusinessDraft(businessDraft: BusinessDraft, entries: readonly Entry[]) {
    return renderShell(<BusinessEntryForm draft={businessDraft} entries={entries} language={language} intents={store.businessIntents} masterLifecycle={store.businessMasterLifecycle}
    onDirection={direction => setBusinessDraft(prior => prior && { ...prior, direction })}
    write={async (command, correction, retrying) => {
      const input = {command, correction}
      const saved = (retrying ? await reconcileEntryInput(store, input) : undefined) ??
        await writeBusinessEntry(store, input, web)
      if (JSON.stringify(normalize(saved.command)) !== JSON.stringify(normalize(command))) throw new Error('DAILY_WEB_RESPONSE_INVALID')
      const original = correction?.reversal
      const reversal = original?.kind === 'reversal' && entries.find(row => row.command.id === original.originalId)
      const additions = reversal && original ? [saved, post(original, reversal)] : [saved]
      setEntries(prior => Array.isArray(prior) ? prependBusinessSave(prior, additions) : prior)
    }}
    onDone={()=>{setBusinessDraft(undefined);setSaved(true);setAttempt(value=>value+1)}}/>,entries)
  }

  function renderEntrySurface(flow: Flow, journal: readonly Entry[],
    { modalEntry, start, billRows }: Readonly<{
      modalEntry: boolean
      start: (flow: Flow) => void
      billRows: ReturnType<typeof householdView>['billRows']
    }>,
  ) {
    return <EntrySurface modal={modalEntry} title={t(flow.kind === 'reversal' && flow.confirmDelete ? 'cancelConfirmTitle' : flow.kind)}><EntryForm key={flow.kind+'-'+entrySequence} store={store} web={web} flow={flow} language={language} entries={journal}
    onDirection={(kind,initialPartyId)=>start({kind,initialPartyId,shellContext:'quick'})}
    onCategoryAdded={row=>setCategoryRecords(prior=>[...prior.filter(item=>item.id!==row.id),row])}
    categoryRecords={store.saveCategorized ? activeCategoryRecords : []}
    defaultCategoryId={'correctionOf' in flow ? categoryAssignments.find(link => link.operationId === flow.correctionOf)?.categoryId : undefined}
    billRows={billRows.filter(row => !row.reversed && row.paid < BigInt(row.amountMinor))}
    categoryLabels={[...new Set([...journal.flatMap(({ command }) => 'categoryLabel' in command && command.categoryLabel ? [command.categoryLabel] : []), ...(flow.kind === 'expense' ? budgetLabels(journal, today()) : []), ...categoryRecords.filter(row => !row.retired).map(row => row.name)])].sort((a, b) => a.localeCompare(b, locale[language]))}
    onRelatedSaved={(entry, refresh) => {
      setEntries(prior => Array.isArray(prior) ? [entry, ...prior.filter(row => row.command.id !== entry.command.id)] : prior)
      if (refresh) setAttempt(value => value + 1)
    }}
    onCancel={() => setFlow(undefined)} onSave={(entry, refreshStoredHistory, again) => {
      const next = [entry, ...journal.filter(row => row.command.id !== entry.command.id)]
      next.sort((a, b) => b.command.date.localeCompare(a.command.date))
      if (!flow.atomicEdit) setEntries(next)
      if (web || refreshStoredHistory || flow.atomicEdit) setAttempt(value => value + 1)
      if (again && (flow.kind === 'income' || flow.kind === 'expense')) {
        setFlow({kind:flow.kind,shellContext:'quick',initialPartyId:again.partyId})
        setEntrySequence(value=> value+1)
      } else setFlow(undefined)
      setSaved(true)
    }} /></EntrySurface>
  }

  function renderReady(entries: readonly Entry[]) {
    const openingBalances = !web || store.openingBalances === true
    const billRows = householdView(entries, today()).billRows
    const start = (next: Flow) => { setSaved(false); setFlow(next) }
    const modalEntry = !quickEntry && opensEntryModal(flow)
    const editEntry = (command: Command) => {
      const next = historyCorrection(command, store.atomicTransactionCorrection === true)
      if (next && store.savePartyCorrection) start({ ...next, atomicEdit: true })
    }
    const deleteEntry = (command: Command) => {
      start({ kind: 'reversal', originalId: command.id, confirmDelete: true })
    }
    const localSavedLabel = preview ? 'sampleSaved' : 'saved'
    const savedLabel = web ? 'webSaved' : localSavedLabel
    const editBill: SaveBillEdit | undefined = store.atomicBillCorrection && store.savePartyCorrection ? async (correction, retry) => {
      const result = await saveEntryInput(store, {command:correction.replacement,correction}, retry)
      if (result.receipt) {
        const receipt = result.receipt
        setEntries(prior => Array.isArray(prior) ? [
          receipt, {command:correction.reversal,postings:[]},
          ...prior.filter(row => row.command.id !== receipt.command.id && row.command.id !== correction.reversal.id),
        ].sort((a,b) => b.command.date.localeCompare(a.command.date)) : prior)
        setAttempt(value => value + 1)
      }
      return result
    } : undefined
    const entrySurface = flow && renderEntrySurface(flow, entries, { modalEntry, start, billRows })
    if (quickEntry) return renderShell(<div className="daily-ledger daily-v3 daily-shell-inner dl-r3-entry" lang={language}>
      {saved && <output>{t(savedLabel)}</output>}
      {entrySurface}
    </div>,entries)
    if (flow && !modalEntry && !shell) return <div className="daily-ledger" lang={language}>{entrySurface}</div>

    return renderLoadedLedger({ entries, entrySurface, modalEntry, openingBalances, start, editEntry, deleteEntry, savedLabel, editBill })
  }

  function renderLoadedLedger({
    entries, entrySurface, modalEntry, openingBalances, start, editEntry, deleteEntry, savedLabel, editBill,
  }: Readonly<{
    entries: readonly Entry[]
    entrySurface: ReactNode
    modalEntry: boolean
    openingBalances: boolean
    start: (flow: Flow) => void
    editEntry: (command: Command) => void
    deleteEntry: (command: Command) => void
    savedLabel: LedgerKey
    editBill: SaveBillEdit | undefined
  }>) {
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
    function openTodayEntry(direction: 'receive'|'payment') {
      if (shell) startFromContext(direction,'quick')
      else start({kind:direction==='receive'?'income':'expense'})
    }
    function renderHistory(journal: readonly Entry[]) {
      if (section === 'today') return <TodayStatement entries={journal} day={asOf} language={language}
        categoryScope={budgetCategoryScope(categoryRecords, categoryAssignments)}
        onReceive={() => openTodayEntry('receive')} onPay={() => openTodayEntry('payment')} onHistory={() => setPage('history')}/>
      const selectedJournal = section==='duesHistory' ? journal.filter(({command})=>['person','lend','borrow','openingReceivable','openingPayable','loanRepay'].includes(command.kind) || (command.kind==='reversal' && journal.some(row=>row.command.id===command.originalId && ['lend','borrow','openingReceivable','openingPayable','loanRepay'].includes(row.command.kind)))) : journal
      return historyPersonId ?
          <HouseholdPanel screen="people" readStatementIssuer={shell?.readStatementIssuer} entries={journal} day={asOf} language={language} onAction={start}
            onGroup={setBillGroup} onPersonEdit={store.savePartyCorrection ? editEntry : undefined} onPersonDelete={deleteEntry} historyPersonId={historyPersonId} onBackToHistory={() => setHistoryPersonId(undefined)}/> :
          <History key={section ?? 'all'} entries={selectedJournal} language={language} atomicTransactionCorrection={store.atomicTransactionCorrection === true}
            onPerson={setHistoryPersonId} onDelete={deleteEntry} onEdit={store.savePartyCorrection ? editEntry : undefined}/>
    }
    function renderReports() {
        return <>
          <LedgerReports entries={effectiveEntries} language={language} day={asOf} businessAvailable={Boolean(store.businessAccounts && !refreshFailed)}
            categoryRecords={categoryRecords} categoryAssignments={categoryAssignments}
            monthlyShare={shareMonthlyReport && <section className="daily-panel">
            <h2>{t('monthlyReport')}</h2>
            <p>{t('reportHelp')}</p>
            <button type="button" disabled={shareStatus === 'pending'} onClick={() => { void shareReport(effectiveEntries) }}>
              {t('shareReport')}
            </button>
            {shareStatus === 'failed' && <p role="alert">{t('shareFailed')}</p>}
          </section>}/>
          <button type="button" onClick={() => setPage('history')}>{t('allHistory')}</button>
        </>
    }
    const direction = section === 'receivable' ? 'lend' : undefined
    const peopleDirection = section === 'payable' ? 'borrow' : direction
    function renderBalancePanel(journal: readonly Entry[]) {
      return <><HomeBalances entries={effectiveEntries} day={asOf} historical={false} language={language}/>
          <button type="button" onClick={()=>start({kind:'transfer'})}>{t('transfer')}</button>
          {openingBalances && (['cash','bank'] as const).map(wallet=>{
            const original=journal.find(({command})=>command.kind==='opening' && command.wallet===wallet)
            const reversed=original && journal.some(({command})=>command.kind==='reversal' && command.originalId===original.command.id)
            return <button key={wallet} type="button" disabled={Boolean(original && !reversed)} onClick={()=>start({kind:'opening',wallet,...(original && {correctionOf:original.command.id})})}>{t('opening')} · {t(wallet)}</button>
          })}</>
    }

    const reviewHouseholdRemoval = async (row:BudgetRow) => {
      const plan=await reviewHouseholdRemovalScope(store,row.key)
      removalIntent.current={id:crypto.randomUUID(),key:row.key,expected:plan.expected}
      return plan.operationIds.length
    }

    async function removeHouseholdRow(row:BudgetRow) {
      if (preview && previewHouseholdRemoval) {
        setEntries(await previewHouseholdRemoval(row.key,row.householdId))
      } else {
        const request=removalIntent.current
        if (request?.key!==row.key || pendingLedgerEntry() || !store.removeHouseholdCategory)
          throw new Error('DAILY_CATEGORY_ATOMIC_REMOVAL_UNAVAILABLE')
        const receipt=await store.removeHouseholdCategory(request)
        if(receipt.command.kind!=='householdRemoval' || receipt.command.id!==request.id || receipt.command.key!==request.key)
          throw new Error('DAILY_CATEGORY_REMOVAL_INVALID')
        setEntries(current=>Array.isArray(current) ? visibleHouseholdLedger([...current,receipt]) : current)
        setAttempt(value=>value+1)
        removalIntent.current=undefined
      }
      setRemovedCards(current=>new Set([...current,row.key]))
    }

    function renderBudgetPage() {
      const realRemoval=!!store.removeHouseholdCategory && !refreshFailed
      return <BudgetPanel key={householdCardOwner} householdCardOwner={householdCardOwner}
        removedCards={removedCards} reviewRemoval={realRemoval ? reviewHouseholdRemoval : undefined}
        applyRemoval={realRemoval || (preview && previewHouseholdRemoval) ? removeHouseholdRow : undefined} initialMonth={homeDate?.slice(0, 7)} onSpend={row => start({ kind: 'expense', budgetCategory: row.category, budgetLabel: row.name || undefined, householdId: row.householdId })} entries={effectiveEntries} language={language} category={budgetCategory} onCategory={setBudgetCategory} onPlan={row => start({ kind: 'budget', category: row.category, budgetName: row.name || undefined, householdId: row.householdId })}
          r3={shell && {household: budgetHousehold, setHousehold: setBudgetHousehold,
            addBill: kind => start({kind:'bill', budgetCategory:kind === 'school' ? 'education' : 'monthlyBillBudget', budgetBillType:kind === 'monthlyBillBudget' ? undefined : kind}),
            foodSpend: foodEntry => start({kind:'expense', budgetCategory:'food', foodEntry}), editBill,
            payBill: obligationId => start({kind:'billPay', obligationId}),
            budgetScope: budgetCategoryScope(categoryRecords, categoryAssignments),
            categorySaved: row => { setCategoryRecords(prior => upsertBudgetCategory(prior, row)); setCategoryRevision(value => value + 1) },
            setSavings: openingBalances ? () => start({kind:'bankSavings'}) : undefined}}
          onAdd={() => start({ kind: 'budget', category: 'other', addBudgetCategory: true })}
          categoryMaster={store.categoryMaster} onCategoryUpdated={() => setCategoryRevision(value => value + 1)}/>
    }

    function renderPanels(journal:readonly Entry[]) {
      return <>
        {page === 'home' && !shell && renderHome(journal)}
        {page === 'budget' && renderBudgetPage()}
        {(page === 'people' || page === 'bills') && <HouseholdPanel key={page+section} initialDirection={peopleDirection} readStatementIssuer={shell?.readStatementIssuer}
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
        {page === 'balances' && section !== 'balanceDetails' && renderBalancePanel(journal)}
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
        {!refreshFailed && section !== 'balanceDetails' && <BillReviewNotice issues={billIssues} language={language}/>}
        {renderPanels(entries)}
      </div>
      {!shell && <LedgerNavigation page={page} language={language} onSelect={setPage} inactive={modalEntry}/>}
      {entrySurface}
    </div>
    return renderShell(content,entries)
  }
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

async function reviewHouseholdRemovalScope(store: LedgerStore, key: string) {
  // Read the same snapshot used by the warning and the exact digest checked under the write lock.
  if (pendingLedgerEntry() || !store.removeHouseholdCategory) throw new Error('DAILY_CATEGORY_ATOMIC_REMOVAL_UNAVAILABLE')
  const raw=await store.list()
  const assignments=householdAssignments(await store.categoryAssignments?.() ?? [],
    await store.categoryMaster?.list() ?? [])
  return householdRemovalPlan(raw,assignments,key)
}

function pendingLedgerEntry() {
  return Boolean(document.querySelector('.daily-form fieldset:disabled, .daily-related-entry[open], .dl-business-entry[data-pending-nav="true"]'))
}

function isFoodSpendingKind(key: string) {
  const kinds: readonly string[] = foodSpendingKinds
  return kinds.includes(key)
}

function closeLedgerDetail(state: Readonly<{page: LedgerPage; personSelection?: string; historyPersonId?: string; billGroup?: BillGroup; budgetCategory?: string}>,
  clear: Readonly<Record<'person' | 'history' | 'bills', (value: undefined) => void> & { budget: (value?: string) => void }>) {
  if (state.personSelection) clear.person(undefined)
  else if (state.historyPersonId && state.page === 'history') clear.history(undefined)
  else if (state.billGroup && state.page === 'bills') clear.bills(undefined)
  else if (state.budgetCategory && state.page === 'budget') clear.budget(isFoodSpendingKind(state.budgetCategory) ? 'food' : undefined)
  else return false
  return true
}
