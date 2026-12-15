import { expect, it } from 'vitest'
import { budgets, budgetYearMonths } from './budget'
import { post, summarize, type Command } from './journal'

const day = '2026-12-15'
const base = (id: string, date = day) => ({
  version: 1 as const, id: '01234567-1234-4567-8910-' + id.padStart(12, '0'), date, note: '',
})
const bill = (id: string, amountMinor: string, billType: 'water' | 'emi' | 'school' = 'water', dueDate = day) => post({
  ...base(id), kind: 'bill', amountMinor, billType, dueDate, category: 'monthlyBillBudget',
})
const december = (entries: ReturnType<typeof post>[], cutoff = day) =>
  budgets(entries, cutoff, false, undefined, true).find(row => row.key === 'monthlyBillBudget')

it('allocates scheduled bills without creating spend, ignoring EMI, school and other months', () => {
  const bills = [bill('1', '34900'), bill('2', '79900'), bill('3', '20000', 'emi'),
    bill('4', '30000', 'school'), bill('5', '40000', 'water', '2027-01-01')]
  expect(december(bills)).toMatchObject({ limit: 114800n, actual: 0n, remaining: 114800n })
  expect(december(bills, '2027-01-03')).toMatchObject({ limit: 40000n, actual: 0n })
  const forecast = budgetYearMonths(bills, '2027', '2027-01-03', undefined, true)
  expect(forecast.map(month => month.rows.find(row => row.key === 'monthlyBillBudget')?.limit).filter(Boolean)).toEqual([40000n])
  expect(budgetYearMonths(bills, '2026', day, undefined, true).at(-1)?.rows.find(row => row.key === 'monthlyBillBudget')?.limit).toBe(114800n)
  expect(summarize(bills, day)).toMatchObject({balance:{cash: 0n, bank: 0n},month:{expense: 0n}})
})

it('uses the larger of the existing envelope and scheduled total, not their sum', () => {
  const billRow = bill('1','34900')
  const plan = (amountMinor: string) => post({...base('2'),kind:'budget',category:'monthlyBillBudget',amountMinor})
  expect(december([plan('50000'), billRow])?.limit).toBe(50000n)
  expect(december([plan('20000'), billRow])?.limit).toBe(34900n)
  expect(budgets([billRow], day).find(row => row.key === 'monthlyBillBudget')?.limit).toBeUndefined()
})

it('counts partial and final payments once, and reversals restore the right amount', () => {
  const source = bill('1', '34900')
  const payment = (id: string, amountMinor: string) => post({ ...base(id), kind:'billPay',
    obligationId: source.command.id, amountMinor, wallet:'cash' }, source)
  const first = payment('2','14900'), last = payment('3','20000')
  expect(december([first,source])).toMatchObject({ limit:34900n, actual:14900n, remaining:20000n })
  expect(december([last,first,source])).toMatchObject({ limit:34900n, actual:34900n, remaining:0n })
  const reversal = (id: string, original: ReturnType<typeof post>) => {
    const cmd: Command = {...base(id),kind:'reversal',originalId:original.command.id}
    return post(cmd,original)
  }
  expect(december([reversal('4',last),last,first,source])).toMatchObject({ limit:34900n, actual:14900n })
  expect(december([reversal('5',source),source])?.limit).toBeUndefined()
})

it('assigns school fees and instalments to their own monthly allocations without spending', () => {
  const school = (id:string, note:string, amountMinor:string) => post({...base(id), kind:'bill', billType:'school',
    category:'education', note, dueDate:day, amountMinor})
  const power=bill('8','80000'), emi=bill('9','25000','emi')
  const tuition=school('10','Tuition','50000'), fees=school('11','School','70000')
  const extra=post({...base('12'),kind:'expense',category:'education',wallet:'cash',amountMinor:'30000'})
  const projected=budgets([extra,tuition,fees,emi,power],day,false,undefined,true)
  expect(projected.find(row=>row.key==='education')).toMatchObject({limit:120000n,actual:30000n})
  expect(projected.find(row=>row.key==='emi')).toMatchObject({limit:25000n,actual:0n})
  expect(projected.find(row=>row.key==='monthlyBillBudget')).toMatchObject({limit:80000n,actual:0n})
  expect(projected.reduce((sum,row)=>sum+(row.limit??0n),0n)).toBe(225000n)
  expect(projected.reduce((sum,row)=>sum+row.actual,0n)).toBe(30000n)
})
