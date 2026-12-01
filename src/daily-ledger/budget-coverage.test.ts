import { expect, it } from 'vitest'
import { budgetBreakdown, budgetLabels, budgetTransactions, budgetYearMonths, budgets, customBudgetNote, yearlyBudgets } from './budget'
import { post, type Command, type Entry } from './journal'

let nextId = 0
const id = () => `10000000-0000-7000-8000-${String(++nextId).padStart(12, '0')}`
type Draft = Command extends infer C ? C extends Command ? Omit<C, 'id' | 'version'> : never : never
const entry = (command: Draft): Entry =>
  post({ ...command, id: id(), version: 1 } as Command)

it('separates prior-month spending, current spending and later dated transactions', () => {
  const jan = entry({ kind: 'expense', date: '2026-01-15', note: '', wallet: 'cash', category: 'food', amountMinor: '900' })
  const feb = entry({ kind: 'expense', date: '2026-02-04', note: '', wallet: 'cash', category: 'food', amountMinor: '200' })
  const future = entry({ kind: 'expense', date: '2026-02-25', note: '', wallet: 'cash', category: 'food', amountMinor: '800' })
  const plan = entry({ kind: 'budget', date: '2026-02-01', note: '', category: 'food', amountMinor: '1000' })
  const rows = [future, feb, plan, jan]
  expect(budgets(rows, '2026-02-05').find(row => row.key === 'food'))
    .toMatchObject({ limit: 1000n, actual: 200n, previous: 900n, remaining: 800n })
  expect(budgetTransactions(rows, '2026-02-05', 'food')).toHaveLength(1)
  expect(budgetTransactions(rows, '2026-02-05', 'travel')).toEqual([])
})

it('normalizes custom budget labels and rejects invalid labels', () => {
  expect(customBudgetNote('  স্বাস্থ্য  ')).toBe('budget-category:স্বাস্থ্য')
  expect(() => customBudgetNote(' ')).toThrow('DAILY_COMMAND_INVALID')
  expect(() => customBudgetNote('x'.repeat(81))).toThrow('DAILY_COMMAND_INVALID')
  const custom = entry({ kind: 'budget', date: '2026-04-01', note: customBudgetNote('Pet care'), category: 'other', amountMinor: '3000' })
  const ordinary = entry({ kind: 'budget', date: '2026-04-01', note: '', category: 'food', amountMinor: '2000' })
  expect(budgetLabels([custom, ordinary], '2026-04-15')).toEqual(['Pet care'])
  expect(budgets([custom, ordinary], '2026-04-15').find(row => row.key === 'budget-category:pet care'))
    .toMatchObject({ name: 'Pet care', limit: 3000n, actual: 0n })
})

it('reverses matching custom spending without changing the monthly net total', () => {
  const spent = entry({ kind: 'expense', date: '2026-04-07', note: '', wallet: 'cash', category: 'other', categoryLabel: 'Pet care', amountMinor: '1250' })
  const reversal = post({ version: 1, id: id(), date: '2026-04-08', kind: 'reversal', originalId: spent.command.id, note: '' }, spent)
  const plan = entry({ kind: 'budget', date: '2026-04-01', note: customBudgetNote('Pet care'), category: 'other', amountMinor: '3000' })
  const rows = [reversal, spent, plan]
  const key = 'budget-category:pet care'
  expect(budgetTransactions(rows, '2026-04-30', key).map(row => row.amount)).toEqual([-1250n, 1250n])
  expect(budgetBreakdown(rows, '2026-04-30', key)).toEqual([])
  expect(budgets(rows, '2026-04-30').find(row => row.key === key)?.remaining).toBe(3000n)
})

it('groups partial bill settlement by actual bill type', () => {
  const bill = entry({ kind: 'bill', date: '2026-05-01', note: '', billType: 'electricity', category: 'home', dueDate: '2026-05-10', amountMinor: '4500' })
  const payment = post({ version: 1, id: id(), date: '2026-05-06', note: '',
    kind: 'billPay', wallet: 'bank', obligationId: bill.command.id, amountMinor: '1200' }, bill)
  const details = budgetBreakdown([payment, bill], '2026-05-10', 'home')
  expect(details).toHaveLength(1)
  expect(details[0]).toMatchObject(['bill:electricity', { billType: 'electricity', amount: 1200n }])
})

it('never includes forecast spending in annual actual totals', () => {
  const plan = entry({ kind: 'budget', date: '2026-01-01', note: '', category: 'food', amountMinor: '10000' })
  const jan = entry({ kind: 'expense', date: '2026-01-15', note: '', wallet: 'cash', category: 'food', amountMinor: '2500' })
  const feb = entry({ kind: 'expense', date: '2026-02-03', note: '', wallet: 'cash', category: 'food', amountMinor: '500' })
  const months = budgetYearMonths([feb, jan, plan], '2026', '2026-02-05')
  expect(months).toHaveLength(12)
  expect(months[0].rows.find(row => row.key === 'food')?.actual).toBe(2500n)
  expect(months[1].rows.find(row => row.key === 'food')?.actual).toBe(500n)
  expect(months[2]).toMatchObject({ month: '2026-03', forecast: true })
  expect(months[2].rows.find(row => row.key === 'food')?.actual).toBe(0n)
  const total = yearlyBudgets(months).find(row => row.key === 'food')
  expect(total?.actual).toBe(3000n)
  expect(total?.remaining).toBe((total?.limit ?? 0n) - 3000n)
})
