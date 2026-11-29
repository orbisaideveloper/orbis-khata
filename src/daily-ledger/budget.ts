import { recurringDueDate } from './calendar'
import { billDetails } from './household'
import { categories, type BillType, type Category, type Command, type Entry } from './journal'

function expenseCategory(command: Command, originals: ReadonlyMap<string, Command>): Category | undefined {
  const source = command.kind === 'reversal' ? originals.get(command.originalId) : command
  if (source?.kind === 'expense') return source.category ?? 'other'
  if (source?.kind !== 'billPay') return
  const reference = originals.get(source.obligationId)
  return reference && billDetails(reference, originals)?.category
}

// Budget-only labels are carried in the existing journal note. Older clients
// can still validate, store and back up these commands without a schema change.
const customPrefix = 'budget-category:'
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
  return [...budgetPlans(entries, day).values()].map(plan => plan.name).filter(Boolean)
}

function expenseBudgetKey(command: Command, originals: ReadonlyMap<string, Command>, plans: ReturnType<typeof budgetPlans>) {
  const category = expenseCategory(command, originals)
  if (category !== 'other') return category
  const source = command.kind === 'reversal' ? originals.get(command.originalId) : command
  const key = source?.kind === 'expense' && source.categoryLabel ? customKey(source.categoryLabel) : ''
  return plans.has(key) ? key : category
}

/** Journal entries arrive newest-first within each day. Latest plan through the selected month wins. */
export function budgets(entries: readonly Entry[], today: string) {
  const month = today.slice(0, 7)
  const previous = new Date(today + 'T00:00:00Z')
  previous.setUTCDate(0)
  const lastDay = previous.toISOString().slice(0, 10)
  const priorMonth = lastDay.slice(0, 7)
  const originals = new Map(entries.map(entry => [entry.command.id, entry.command]))
  const plans = budgetPlans(entries, today)
  const priorPlans = budgetPlans(entries, lastDay)
  const spent = new Map<string, bigint>()
  const priorSpent = new Map<string, bigint>()
  for (const { command, postings } of entries) {
    const period = command.date.slice(0, 7)
    if (command.date > today || (period !== month && period !== priorMonth)) continue
    const isCurrent = period === month
    const key = expenseBudgetKey(command, originals, isCurrent ? plans : priorPlans)
    const effect = postings.find(row => row.account === 'expense')
    if (!key || !effect) continue
    const totals = isCurrent ? spent : priorSpent
    totals.set(key, (totals.get(key) ?? 0n) + BigInt(effect.delta))
  }
  const keys = [...categories, ...[...plans.keys()].filter(key => key.startsWith(customPrefix))]
  return keys.map(key => {
    const plan = plans.get(key)
    const actual = spent.get(key) ?? 0n
    return { key, category: categories.find(category => category === key) ?? 'other',
      name: plan?.name ?? '', limit: plan?.limit, actual, previous: priorSpent.get(key) ?? 0n,
      remaining: plan ? plan.limit - actual : undefined }
  })
}

export function budgetYearMonths(entries: readonly Entry[], year: string, today: string) {
  return Array.from({ length: 12 }, (_, index) => {
    const end = recurringDueDate(year + '-' + String(index + 1).padStart(2, '0'), 31)
    const cutoff = end > today ? today : end
    const rows = budgets(entries, cutoff)
    const month = end.slice(0, 7)
    const forecast = month > today.slice(0, 7)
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
      total.set(row.key, { ...row, limit, actual, previous: 0n, remaining: limit - actual })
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

export function budgetTransactions(entries: readonly Entry[], day: string, category: string) {
  const originals = new Map(entries.map(({ command }) => [command.id, command]))
  const plans = budgetPlans(entries, day)
  return entries.flatMap(({ command, postings }) => {
    if (command.date > day || command.date.slice(0, 7) !== day.slice(0, 7)) return []
    if (expenseBudgetKey(command, originals, plans) !== category) return []
    const effect = postings.find(row => row.account === 'expense')
    return effect ? [{ ...breakdownGroup(command, originals), command, amount: BigInt(effect.delta) }] : []
  })
}
