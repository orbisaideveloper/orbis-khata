import { expect, it } from 'vitest'
import { budgetBillTransactions, budgetCategoryScope, householdBudgetNote, householdCategoryRoot, budgetBreakdown, budgetLabels, budgetSpentPercent, budgetTransactions, budgetYearMonths, budgets, customBudgetNote, foodCategoryTransactions, budgetDescriptionFirstLine, foodSpending, rangeExpenses, yearlyBudgets } from './budget'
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

it('uses the same exact rounded spending percentage in Budget and Home',()=>{
  expect(budgetSpentPercent(1500000n,220000n)).toBe(15n)
  expect(budgetSpentPercent(100n,105n)).toBe(105n)
  expect(budgetSpentPercent(0n,100n)).toBe(0n)
})

it('uses only exact-day signed expense postings without changing the monthly plan or counting loans', () => {
  const plan = entry({ kind: 'budget', date: '2026-04-01', note: '', category: 'food', amountMinor: '10000' })
  const food = entry({ kind: 'expense', date: '2026-04-04', note: '', wallet: 'cash', category: 'food', amountMinor: '1250' })
  const reversal = post({ version: 1, id: id(), date: '2026-04-05', kind: 'reversal', originalId: food.command.id, note: '' }, food)
  const person = entry({ kind: 'person', date: '2026-04-01', note: '', name: 'Example' })
  const loan = entry({ kind: 'borrow', date: '2026-04-05', note: '', wallet: 'bank', personId: person.command.id, amountMinor: '5000' })
  const rows = [loan, reversal, food, person, plan]
  expect(budgets(rows, '2026-04-05').find(row => row.key === 'food')).toMatchObject({ limit: 10000n, actual: 0n })
  expect(budgets(rows, '2026-04-05', true).find(row => row.key === 'food')?.actual).toBe(-1250n)
  expect(budgetTransactions(rows, '2026-04-05', 'food', true).map(row => row.command.id)).toEqual([reversal.command.id])
  expect(budgets(rows, '2026-04-05', true).reduce((sum, row) => sum + row.actual, 0n)).toBe(-1250n)
})

it('groups only named food expenses and their reversals, inside one food allocation', () => {
  const plan = entry({ kind: 'budget', date: '2026-04-01', note: '', category: 'food', amountMinor: '30000' })
  const grocery = entry({ kind: 'expense', date: '2026-04-03', note: '', wallet: 'cash', category: 'food',
    categoryLabel: 'Groceries', amountMinor: '2000' })
  const veg = entry({ kind: 'expense', date: '2026-04-04', note: 'Market stall', wallet: 'bank', category: 'food',
    categoryLabel: 'Vegetables', amountMinor: '3000' })
  const plain = entry({ kind: 'expense', date: '2026-04-04', note: '', wallet: 'cash', category: 'food', amountMinor: '500' })
  const outside = entry({ kind: 'expense', date: '2026-04-04', note: '', wallet: 'cash', category: 'other',
    categoryLabel: 'Groceries', amountMinor: '8000' })
  const reversal = post({ version: 1, id: id(), date: '2026-04-06', kind: 'reversal', originalId: grocery.command.id, note: '' }, grocery)
  const entries = [reversal, outside, plain, veg, grocery, plan]
  expect(foodSpending(entries, '2026-04-04', false)).toEqual({ amounts: { foodGroceries:2000n, foodVegetables:3000n, foodEatingOut:0n, foodOther:0n }, plain:500n })
  expect(foodSpending(entries, '2026-04-06', true).amounts.foodGroceries).toBe(-2000n)
  expect(budgets(entries, '2026-04-06').find(row=>row.key==='food')).toMatchObject({ limit:30000n, actual:3500n, remaining:26500n })
})

it('keeps each food statement category and period exact, with only the first description line in output', () => {
  const record = entry({ kind: 'expense', date: '2026-04-04', note: 'Sample stall\r\nPrivate second line', wallet: 'cash',
    category: 'food', categoryLabel: 'Vegetables', amountMinor: '3000' })
  const grocery = entry({ kind: 'expense', date: '2026-04-04', note: 'Not part of vegetables', wallet: 'cash',
    category: 'food', categoryLabel: 'Groceries', amountMinor: '2000' })
  const older = entry({ kind: 'expense', date: '2026-03-30', note: 'Outside period', wallet: 'cash',
    category: 'food', categoryLabel: 'Vegetables', amountMinor: '6000' })
  const reversal = post({ version:1, id:id(), date:'2026-04-05', kind:'reversal', originalId:record.command.id, note:'' }, record)
  const rows = [reversal, record, grocery, older]
  expect(foodCategoryTransactions(rows, '2026-04-04', false, 'foodVegetables').map(item=>item.command.id)).toEqual([record.command.id])
  expect(foodCategoryTransactions(rows, '2026-04-05', true, 'foodVegetables').map(item=>item.amount)).toEqual([-3000n])
  expect(budgetDescriptionFirstLine(record.command.note)).toBe('Sample stall')
  expect(record.command.note).toBe('Sample stall\r\nPrivate second line')
  expect(budgetDescriptionFirstLine('a'.repeat(120) + '\nsecond')).toBe('a'.repeat(120))
  expect(budgetDescriptionFirstLine('\nSecond line only')).toBe('')
})

it('keeps one bill statement scoped by immutable ID and cutoff, including its signed reversal', () => {
  const one = entry({ kind: 'bill', date: '2026-04-01', note: 'Same display name', billType: 'internet', category: 'monthlyBillBudget',
    amountMinor: '9000', dueDate: '2026-04-18' })
  const two = entry({ kind: 'bill', date: '2026-04-01', note: 'Same display name', billType: 'internet', category: 'monthlyBillBudget',
    amountMinor: '9000', dueDate: '2026-04-18' })
  const paid = (bill: Entry, date: string, amountMinor: string) => post({
    kind: 'billPay', date, amountMinor, obligationId: bill.command.id, wallet: 'cash', note: '', id: id(), version: 1,
  }, bill)
  const first = paid(one, '2026-04-03', '5000')
  const sibling = paid(two, '2026-04-03', '7000')
  const future = paid(one, '2026-04-09', '2000')
  const reversal = post({kind:'reversal', originalId:first.command.id, date:'2026-04-05', note:'', id:id(), version:1}, first)
  const all = [future, reversal, sibling, first, two, one]
  expect(budgetBillTransactions(all, one.command.id, '2026-04-04').map(row => row.amount)).toEqual([5000n])
  expect(budgetBillTransactions(all, one.command.id, '2026-04-08').map(row => row.amount)).toEqual([-5000n, 5000n])
  expect(budgetBillTransactions(all, two.command.id, '2026-04-08').map(row => row.amount)).toEqual([7000n])
})

it('keeps Household cards and plan and signed spending linked by ID, not a display name', () => {
  const categoryId=id()
  const record={id:categoryId,parentId:householdCategoryRoot,name:'Health renamed',revision:2,retired:false}
  const key=householdBudgetNote(categoryId)
  const plan=entry({kind:'budget',date:'2026-04-01',note:key,category:'other',amountMinor:'10000'})
  const linked=entry({kind:'expense',date:'2026-04-04',note:'',wallet:'cash',category:'other',categoryLabel:'Health',amountMinor:'2500'})
  const legacy=entry({kind:'expense',date:'2026-04-04',note:'',wallet:'cash',category:'other',categoryLabel:'Health',amountMinor:'7200'})
  const reversal=post({kind:'reversal',date:'2026-04-06',note:'',originalId:linked.command.id,version:1,id:id()},linked)
  const scope=budgetCategoryScope([record],[{operationId:linked.command.id,categoryId}])
  expect(budgets([], '2026-04-04', false, scope).find(row=>row.key===key)).toMatchObject({name:'Health renamed',actual:0n,limit:undefined})
  const entries=[reversal,linked,legacy,plan]
  const rows=budgets(entries,'2026-04-04',false,scope)
  expect(rows.find(row=>row.key===key)).toMatchObject({householdId:categoryId,name:'Health renamed',actual:2500n,limit:10000n})
  expect(rows.find(row=>row.key==='other')?.actual).toBe(7200n)
  expect(budgetTransactions(entries,'2026-04-06',key,false,scope).map(row=>row.amount)).toEqual([-2500n,2500n])
  expect(budgets(entries,'2026-04-04').find(row=>row.key==='other')).toMatchObject({actual:9700n,limit:undefined})
})

it('shows EMI bill postings and reversals exactly once in the R3 EMI bucket, not Monthly bills', () => {
  const first = entry({kind:'bill',date:'2026-04-01',dueDate:'2026-04-18',note:'Appliance',billType:'emi',category:'monthlyBillBudget',amountMinor:'200000'})
  const second = entry({kind:'bill',date:'2026-04-01',dueDate:'2026-04-19',note:'Power',billType:'electricity',category:'monthlyBillBudget',amountMinor:'30000'})
  const pay = (bill:Entry, amountMinor:string) => post({kind:'billPay',id:id(),version:1,date:'2026-04-06',wallet:'cash',amountMinor,obligationId:bill.command.id,note:''},bill)
  const emi = pay(first,'45000'), power = pay(second,'30000')
  const reverse = post({kind:'reversal',id:id(),version:1,date:'2026-04-08',note:'',originalId:emi.command.id},emi)
  const entries=[reverse,emi,power,first,second], scope=budgetCategoryScope([],[])
  const rows=budgets(entries,'2026-04-06',false,scope)
  expect(rows.find(row=>row.key==='emi')?.actual).toBe(45000n)
  expect(rows.find(row=>row.key==='monthlyBillBudget')?.actual).toBe(30000n)
  expect(rows.reduce((total,row)=>total+row.actual,0n)).toBe(75000n)
  expect(budgetTransactions(entries,'2026-04-08','emi',false,scope).map(row=>row.amount)).toEqual([-45000n,45000n])
  expect(budgets(entries,'2026-04-06').find(row=>row.key==='monthlyBillBudget')?.actual).toBe(75000n)
})

it('keeps EMI separate in monthly and yearly reports without moving expense totals', () => {
  const bill = entry({ kind: 'bill', date: '2026-11-30', dueDate: '2026-12-02', billType: 'emi',
    category: 'monthlyBillBudget', note: 'old EMI bill', amountMinor: '10000' })
  const payment = post({ kind: 'billPay', version: 1, id: id(), date: '2026-12-02', note: '', wallet: 'cash',
    obligationId: bill.command.id, amountMinor: '10000' }, bill)
  const nonEmi = entry({ kind: 'expense', date: '2026-12-02', category: 'monthlyBillBudget', note: '', wallet: 'bank', amountMinor: '900' })
  const rows = [payment, nonEmi, bill]
  const old = budgets(rows, '2026-12-31')
  const month = budgets(rows, '2026-12-31', false, undefined, true)
  const year = yearlyBudgets(budgetYearMonths(rows, '2026', '2026-12-31', undefined, true))
  expect(old.find(row => row.key === 'monthlyBillBudget')?.actual).toBe(10900n)
  for (const report of [month, year]) {
    expect(report.find(row => row.key === 'emi')).toMatchObject({ actual: 10000n, limit: undefined })
    expect(report.find(row => row.key === 'monthlyBillBudget')?.actual).toBe(900n)
    expect(report.reduce((sum, row) => sum + row.actual, 0n)).toBe(10900n)
  }
})

it('matches cross-month totals and item rows at inclusive range endpoints and hides allocations', () => {
  const expenses = ['2026-11-28', '2026-11-29', '2026-12-02', '2026-12-03'].map((date, i) =>
    entry({ kind:'expense', date, note: 'receipt ' + i, category:'food', categoryLabel:'Groceries', wallet:'cash', amountMinor:String(100 * (i + 1)) }))
  const reversal = post({ kind:'reversal', version:1, id:id(), date:'2026-12-01', originalId:expenses[1].command.id, note:'' }, expenses[1])
  const bill = entry({ kind: 'bill', date: '2026-11-25', dueDate: '2026-12-02', billType: 'emi',
    category: 'monthlyBillBudget', note: '', amountMinor: '10000' })
  const payment = post({ kind:'billPay', version:1, id:id(), date:'2026-12-02', obligationId:bill.command.id,
    wallet:'cash', amountMinor:'1100', note:'' }, bill)
  const plan = entry({ kind:'budget', date:'2026-11-01', note:'', category:'food', amountMinor:'5000' })
  const journal = [expenses[3], payment, expenses[2], reversal, expenses[1], expenses[0], bill, plan]
  const scope = budgetCategoryScope([], [])
  const from = '2026-11-29', through = '2026-12-02'
  const rows = budgets(journal, through, from, scope)
  expect(rows.find(row => row.key === 'food')).toMatchObject({actual:300n, limit:undefined, remaining:undefined})
  expect(rows.find(row => row.key === 'emi')?.actual).toBe(1100n)
  expect(budgetTransactions(journal, through, 'emi', from, scope).map(row => row.command.id)).toEqual([payment.command.id])
  expect(foodCategoryTransactions(journal, through, from, 'foodGroceries').map(row=>row.amount)).toEqual([300n,-200n,200n])
  expect(budgets(journal, through).find(row=>row.key==='food')?.limit).toBe(5000n)
})

it('builds one statement row per posted expense, retaining named subcategories and EMI identity', () => {
  const format = { version: 1 as const, note: '' }
  const bill = entry({kind:'bill',date:'2026-11-18',dueDate:'2026-12-02',billType:'emi',category:'monthlyBillBudget',amountMinor:'1200',note:''})
  const payment = post({...format,id:id(),kind:'billPay',date:'2026-12-02',wallet:'bank',amountMinor:'600',obligationId:bill.command.id},bill)
  const grocery = entry({kind:'expense',date:'2026-11-28',wallet:'cash',category:'food',categoryLabel:'Groceries',amountMinor:'325',note:'shop'})
  const before = entry({kind:'expense',date:'2026-11-27',wallet:'cash',category:'food',amountMinor:'999',note:''})
  const rows = rangeExpenses([payment,grocery,before,bill], '2026-11-28', '2026-12-02', budgetCategoryScope([],[]))
  expect(rows.map(row=>[row.category,row.subcategory,row.amount])).toEqual([['food','Groceries',325n],['emi','',600n]])
  expect(rows.reduce((sum,row)=>sum+row.amount,0n)).toBe(925n)
})

it('keeps period-specific custom budget labels when a range crosses a new plan', () => {
  const older = entry({ kind: 'expense', date: '2026-01-29', note: '', wallet: 'cash', category: 'other',
    categoryLabel: 'Market extras', amountMinor: '400' })
  const later = entry({ kind: 'expense', date: '2026-02-04', note: '', wallet: 'cash', category: 'other',
    categoryLabel: 'Market extras', amountMinor: '600' })
  const plan = entry({ kind: 'budget', date: '2026-02-01', note: customBudgetNote('Market extras'),
    category: 'other', amountMinor: '1500' })
  const journal = [later, plan, older]
  const category = 'budget-category:market extras'
  const ranged = budgets(journal, '2026-02-04', '2026-01-29')
  expect(ranged.find(row => row.key === category)).toMatchObject({ name: 'Market extras', actual: 600n, previous: 0n, limit: undefined })
  expect(ranged.find(row => row.key === 'other')).toMatchObject({ actual: 400n, previous: 0n })
  const monthly = budgets(journal, '2026-02-04')
  expect(monthly.find(row => row.key === category)).toMatchObject({ actual: 600n, limit: 1500n, remaining: 900n })
  expect(monthly.find(row => row.key === 'other')).toMatchObject({ actual: 0n, previous: 400n })
})
