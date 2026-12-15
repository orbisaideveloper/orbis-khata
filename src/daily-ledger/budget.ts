import { recurringDueDate } from './calendar'
import { householdCategoryRoot, type CategoryAssignment, type CategoryRecord } from './category-master'
export { householdCategoryRoot } from './category-master'
import { billDetails, householdView } from './household'
import { categories, type BillType, type Category, type Command, type Entry } from './journal'

function expenseCategory(command: Command, originals: ReadonlyMap<string, Command>, separateEmi: boolean): Category | 'emi' | undefined {
  const source = command.kind === 'reversal' ? originals.get(command.originalId) : command
  if (source?.kind === 'expense') return source.category ?? 'other'
  if (source?.kind !== 'billPay') return
  const reference = originals.get(source.obligationId)
  const details = reference && billDetails(reference, originals)
  return separateEmi && details?.billType === 'emi' ? 'emi' : details?.category
}

// Budget-only labels are carried in the existing journal note. Older clients
// can still validate, store and back up these commands without a schema change.
const customPrefix = 'budget-category:'
const householdPrefix = customPrefix + 'household/'
export const householdCategoryName = 'Household budget'
export const householdBudgetNote = (id: string) => householdPrefix + id
export type BudgetCategoryScope = Readonly<{ children: ReadonlyMap<string, CategoryRecord>; catalog: ReadonlyMap<string, CategoryRecord>; assignments: ReadonlyMap<string, string> }>
export function budgetCategoryScope(records: readonly CategoryRecord[], assignments: readonly CategoryAssignment[]): BudgetCategoryScope {
  return {
    catalog: new Map(records.map(row => [row.id, row])),
    children: new Map(records.filter(row => row.parentId === householdCategoryRoot).map(row => [row.id, row])),
    assignments: new Map(assignments.map(row => [row.operationId, row.categoryId])),
  }
}
const customKey = (name: string) => customPrefix + name.trim().normalize('NFC').toLowerCase()

export function customBudgetNote(name: string) {
  const label = name.trim().normalize('NFC')
  if (!label || label.length > 80) throw new Error('DAILY_COMMAND_INVALID')
  return customPrefix + label
}

function budgetPlan(command: Command) {
  if (command.kind !== 'budget') return
  const name = command.category === 'other' && command.note.startsWith(customPrefix)
    ? command.note.slice(customPrefix.length).trim() : ''
  const key = name ? customKey(name) : command.category
  return { key, name, limit: BigInt(command.amountMinor) }
}

function budgetPlans(entries: readonly Entry[], day: string) {
  const plans = new Map<string, { name: string; limit: bigint }>()
  for (const { command } of [...entries].reverse()) {
    if (command.date > day) continue
    const plan = budgetPlan(command)
    if (plan) plans.set(plan.key, plan)
  }
  return plans
}

export function budgetLabels(entries: readonly Entry[], day: string) {
  return [...budgetPlans(entries, day).values()].map(plan => plan.name).filter(name => name && !name.startsWith('household/'))
}

function expenseBudgetKey(command: Command, originals: ReadonlyMap<string, Command>, plans: ReturnType<typeof budgetPlans>, scope?: BudgetCategoryScope, separateEmi = scope !== undefined) {
  const category = expenseCategory(command, originals, separateEmi)
  if (category !== 'other') return category
  const source = command.kind === 'reversal' ? originals.get(command.originalId) : command
  const assigned = source?.kind === 'expense' ? scope?.assignments.get(source.id) : undefined
  if (assigned && scope?.children.has(assigned)) return householdBudgetNote(assigned)
  const key = source?.kind === 'expense' && source.categoryLabel ? customKey(source.categoryLabel) : ''
  return plans.has(key) ? key : category
}

export type BudgetSpan = boolean | string

export function budgetStart(day: string, span: BudgetSpan) {
  if (typeof span === 'string') return span
  return span ? day : day.slice(0, 7) + '-01'
}

function periodBudgetPlans(entries: readonly Entry[], end: string) {
  const cache = new Map<string, ReturnType<typeof budgetPlans>>()
  return (month: string) => {
    const cached = cache.get(month)
    if (cached) return cached
    const plans = budgetPlans(entries, month === end.slice(0, 7) ? end : recurringDueDate(month, 31))
    cache.set(month, plans)
    return plans
  }
}

type BudgetPostingOptions = Readonly<{
  from: string
  span: BudgetSpan
  range: boolean
  month: string
  priorMonth: string
  originals: ReadonlyMap<string, Command>
  plans: ReturnType<typeof budgetPlans>
  priorPlans: ReturnType<typeof budgetPlans>
  bucketPlans: ReturnType<typeof periodBudgetPlans>
  scope?: BudgetCategoryScope
  separateEmi: boolean
}>

function outsideBudgetPeriods(date: string, period: string, today: string, { span, from, month, priorMonth }: BudgetPostingOptions) {
  if (date > today) return true
  return span ? date < from : period !== month && period !== priorMonth
}

function trackBudgetPostings(entries: readonly Entry[], today: string, options: BudgetPostingOptions) {
  const { range, month, originals, plans, priorPlans, bucketPlans, scope, separateEmi } = options
  const rangedNames = new Map<string, string>()
  const spent = new Map<string, bigint>()
  const priorSpent = new Map<string, bigint>()
  for (const { command, postings } of entries) {
    const period = command.date.slice(0, 7)
    if (outsideBudgetPeriods(command.date, period, today, options)) continue
    const isCurrent = range || period === month
    const monthPlans = isCurrent ? plans : priorPlans
    const chosenPlans = range ? bucketPlans(period) : monthPlans
    const key = expenseBudgetKey(command, originals, chosenPlans, scope, separateEmi)
    const effect = postings.find(row => row.account === 'expense')
    if (!key || !effect) continue
    const name = chosenPlans.get(key)?.name
    if (range && name) rangedNames.set(key, name)
    const totals = isCurrent ? spent : priorSpent
    totals.set(key, (totals.get(key) ?? 0n) + BigInt(effect.delta))
  }
  return { rangedNames, spent, priorSpent }
}

/** Journal entries arrive newest-first within each day. Latest plan through the selected month wins. */
export function budgetSpentPercent(limit:bigint,actual:bigint) {
  return limit>0n && actual>0n ? (actual*100n + limit/2n)/limit : 0n
}

type ScheduledBudgetKey = 'monthlyBillBudget' | 'emi' | 'education'
function monthlyBillAllocations(entries: readonly Entry[], day: string) {
  const totals = new Map<ScheduledBudgetKey, bigint>()
  const month = day.slice(0, 7)
  for (const row of householdView(entries, day).billRows) {
    if (row.reversed || !row.dueDate.startsWith(month)) continue
    let key: ScheduledBudgetKey | undefined
    if (row.billType === 'emi') key = 'emi'
    else if (row.billType === 'school') {
      if (row.category === 'education') key = 'education'
    } else if (row.category === 'monthlyBillBudget') key = 'monthlyBillBudget'
    if (key) totals.set(key, (totals.get(key) ?? 0n) + BigInt(row.amountMinor))
  }
  return totals
}

export function budgets(entries: readonly Entry[], today: string, span: BudgetSpan = false, scope?: BudgetCategoryScope, separateEmi = scope !== undefined, autoBillPlan = separateEmi) {
  const from = budgetStart(today, span)
  const range = typeof span === 'string'
  const bucketPlans = periodBudgetPlans(entries, today)
  const month = today.slice(0, 7)
  const previous = new Date(today + 'T00:00:00Z')
  previous.setUTCDate(0)
  const lastDay = previous.toISOString().slice(0, 10)
  const priorMonth = lastDay.slice(0, 7)
  const scheduled = autoBillPlan && span === false ? monthlyBillAllocations(entries, today) : undefined
  const originals = new Map(entries.map(entry => [entry.command.id, entry.command]))
  const plans = budgetPlans(entries, today)
  const priorPlans = budgetPlans(entries, lastDay)
  const { rangedNames, spent, priorSpent } = trackBudgetPostings(entries, today, {
    from, span, range, month, priorMonth, originals, plans, priorPlans, bucketPlans, scope, separateEmi,
  })
  const household = [...(scope?.children.values() ?? [])].filter(row => !row.retired || plans.has(householdBudgetNote(row.id)) || spent.has(householdBudgetNote(row.id)))
  const keys = [...categories, ...(separateEmi ? ['emi'] : []), ...[...new Set([...plans.keys(), ...rangedNames.keys()])].filter(key => key.startsWith(customPrefix) && (!scope || !key.startsWith(householdPrefix))),
    ...household.map(row => householdBudgetNote(row.id))]
  return keys.map(key => {
    const plan = plans.get(key)
    const actual = spent.get(key) ?? 0n
    // Scheduled bills consume an existing envelope first, never add a second plan posting.
    const scheduledAmount = scheduled?.get(key as ScheduledBudgetKey) ?? 0n
    const limit = scheduledAmount > (plan?.limit ?? 0n) ? scheduledAmount : plan?.limit
    const record = key.startsWith(householdPrefix) ? scope?.children.get(key.slice(householdPrefix.length)) : undefined
    return { key, householdId: record?.id, category: key === 'emi' ? 'monthlyBillBudget' as const : categories.find(category => category === key) ?? 'other',
      name: record?.name ?? plan?.name ?? rangedNames.get(key) ?? '', limit: range ? undefined : limit, actual, previous: priorSpent.get(key) ?? 0n,
      remaining: !range && limit !== undefined ? limit - actual : undefined }
  })
}

export function budgetYearMonths(entries: readonly Entry[], year: string, today: string, scope?: BudgetCategoryScope, separateEmi = scope !== undefined) {
  return Array.from({ length: 12 }, (_, index) => {
    const end = recurringDueDate(year + '-' + String(index + 1).padStart(2, '0'), 31)
    const cutoff = end > today ? today : end
    const month = end.slice(0, 7)
    const forecast = month > today.slice(0, 7)
    const rows = budgets(entries, cutoff, false, scope, separateEmi, separateEmi && !forecast)
    return { month, forecast, rows: forecast ? rows.map(row => ({ ...row, actual: 0n })) : rows }
  })
}

export function yearlyBudgets(months: ReturnType<typeof budgetYearMonths>) {
  const total = new Map<string, ReturnType<typeof budgets>[number]>()
  for (const { rows } of months) {
    for (const row of rows) {
      const prior = total.get(row.key)
      const limit = (prior?.limit ?? 0n) + (row.limit ?? 0n)
      const actual = (prior?.actual ?? 0n) + row.actual
      const hasAllocation = row.key !== 'emi' || prior?.limit !== undefined || row.limit !== undefined
      total.set(row.key, { ...row, limit: hasAllocation ? limit : undefined, actual, previous: 0n, remaining: hasAllocation ? limit - actual : undefined })
    }
  }
  return [...total.values()]
}

function breakdownGroup(command: Command, originals: ReadonlyMap<string, Command>) {
  const source = command.kind === 'reversal' ? originals.get(command.originalId) : command
  const bill = source?.kind === 'billPay' ? originals.get(source.obligationId) : undefined
  const name = source?.kind === 'expense' ? source.categoryLabel ?? '' : ''
  const billType = bill && billDetails(bill, originals)?.billType
  const key = billType ? 'bill:' + billType : 'category:' + name
  return { name, billType, key }
}

/** Break down the same expense postings used in the budget totals. */
export function budgetBreakdown(entries: readonly Entry[], day: string, category: string) {
  const totals = budgetTransactions(entries, day, category).reduce((totals, row) => {
    const { key, name, billType, amount } = row
    totals.set(key, { name, billType, amount: (totals.get(key)?.amount ?? 0n) + amount })
    return totals
  }, new Map<string, { name: string; billType?: BillType; amount: bigint }>())
  return [...totals].filter(([, row]) => row.amount !== 0n)
}

export function budgetTransactions(entries: readonly Entry[], day: string, category: string, span: BudgetSpan = false, scope?: BudgetCategoryScope) {
  const from = budgetStart(day, span)
  const bucketPlans = periodBudgetPlans(entries, day)
  const originals = new Map(entries.map(({ command }) => [command.id, command]))
  return entries.flatMap(({ command, postings }) => {
    if (command.date > day || command.date < from) return []
    if (expenseBudgetKey(command, originals, bucketPlans(command.date.slice(0, 7)), scope) !== category) return []
    const effect = postings.find(row => row.account === 'expense')
    return effect ? [{ ...breakdownGroup(command, originals), command, amount: BigInt(effect.delta) }] : []
  })
}

/** Read-only range projection shared by summary, wide table, and exports. */
export function rangeExpenses(entries: readonly Entry[], from: string, to: string, scope: BudgetCategoryScope,
  includeBusiness = false) {
  const originals = new Map(entries.map(({ command }) => [command.id, command]))
  const plans = periodBudgetPlans(entries, to)
  return entries.flatMap(({ command, postings }) => {
    if (command.date < from || command.date > to) return []
    const amount = postings.filter(posting => posting.account === 'expense')
      .reduce((sum, posting) => sum + BigInt(posting.delta), 0n)
    if (!amount) return []
    const monthPlans = plans(command.date.slice(0, 7))
    const source = command.kind === 'reversal' ? originals.get(command.originalId) : command
    const businessCategory = source?.kind === 'businessCash' ? 'businessCash' : 'other'
    const category = expenseBudgetKey(command, originals, monthPlans, scope) ?? (includeBusiness ? businessCategory : undefined)
    if (!category) return []
    const group = breakdownGroup(command, originals)
    const master = category.startsWith(householdPrefix) ? scope.children.get(category.slice(householdPrefix.length)) : undefined
    const assigned = source && scope.assignments.get(source.id)
    const record = assigned ? scope.catalog.get(assigned) : undefined
    return [{ command, category, categoryName: master?.name ?? monthPlans.get(category)?.name,
      subcategory: group.name || (record?.parentId && record.id !== master?.id ? record.name : ''),
      billType: group.billType, amount }]
  }).sort((a, b) => a.command.date.localeCompare(b.command.date))
}

/** Food labels use the existing expense display-label contract, not new budget categories. */
export const foodSpendingLabels = {
  foodGroceries: 'Groceries',
  foodVegetables: 'Vegetables',
  foodEatingOut: 'Eating out',
  foodOther: 'Other food',
} as const

export type FoodSpendingKind = keyof typeof foodSpendingLabels
export const foodSpendingKinds = Object.keys(foodSpendingLabels) as FoodSpendingKind[]

export function foodSpendingKind(name: string) {
  return foodSpendingKinds.find(kind => foodSpendingLabels[kind] === name)
}

export function foodSpending(entries: readonly Entry[], day: string, exactDate: BudgetSpan) {
  const amounts = { foodGroceries: 0n, foodVegetables: 0n, foodEatingOut: 0n, foodOther: 0n }
  let plain = 0n
  for (const item of budgetTransactions(entries, day, 'food', exactDate)) {
    const kind = foodSpendingKind(item.name)
    if (kind) amounts[kind] += item.amount
    else plain += item.amount
  }
  return { amounts, plain }
}

export function foodCategoryTransactions(entries: readonly Entry[], day: string, exactDate: BudgetSpan, kind: FoodSpendingKind) {
  return budgetTransactions(entries, day, 'food', exactDate).filter(item => foodSpendingKind(item.name) === kind)
}

export function budgetDescriptionFirstLine(note: string) {
  return (note.split(/\r\n?|[\n\u2028\u2029]/u, 1)[0] ?? '').trim()
}

/** Posted payments and their reversals for exactly one bill, as of the active budget cutoff. */
export function budgetBillTransactions(entries: readonly Entry[], billId: string, day: string) {
  const payments = new Set(entries.flatMap(({ command }) =>
    command.kind === 'billPay' && command.obligationId === billId && command.date <= day ? [command.id] : []))
  return entries.flatMap(({ command, postings }) => {
    if (command.date > day || !payments.has(command.kind === 'reversal' ? command.originalId : command.id)) return []
    const expense = postings.find(row => row.account === 'expense')
    return expense ? [{ command, amount: BigInt(expense.delta) }] : []
  })
}
