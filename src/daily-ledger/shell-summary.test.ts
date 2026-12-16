import { expect,it } from 'vitest'
import { post,type Command } from './journal'
import { explainWalletBalance,periodEnd,shellSummary } from './shell-summary'

const base = (date:string)=>({id:crypto.randomUUID(),date,version:1 as const,note:''})
const cash = (date:string,kind:'income'|'expense',amountMinor:string):Command =>
  ({...base(date),kind,wallet:'cash',amountMinor})

it('uses whole-month boundaries including leap year and clamps the current month',()=>{
  expect(periodEnd('2024-02','2024-03-05')).toBe('2024-02-29')
  expect(periodEnd('2024-03','2024-03-05')).toBe('2024-03-05')
})

it('keeps historic cash, filters across month boundaries and does not classify settlements, moved cash or reversed amounts as income/expense',()=>{
  const incoming=post(cash('2026-11-28','income','700'))
  const reversed=post(cash('2026-12-01','expense','351'))
  const person = post({...base('2026-11-22'),kind:'person',name:'Synthetic'})
  const loan = post({...base('2026-11-29'),kind:'lend',wallet:'cash',personId:person.command.id,amountMinor:'500'})
  const repayment=post({...base('2026-12-01'),kind:'loanRepay',wallet:'cash',obligationId:loan.command.id,amountMinor:'201'},loan)
  const bill = post({...base('2026-12-01'),kind:'bill',billType:'water',dueDate:'2026-12-08',category:'monthlyBillBudget',amountMinor:'302'})
  const cancel=post({...base('2026-12-02'),kind:'reversal',originalId:reversed.command.id},reversed)
  const entries=[
    post(cash('2026-11-01','income','1200')),incoming,person,loan,
    post({...base('2026-11-30'),kind:'transfer',from:'cash',to:'bank',amountMinor:'35'}),
    reversed,repayment,bill,cancel,post(cash('2026-12-02','income','99')),post(cash('2026-12-02','expense','80')),
    post(cash('2026-12-03','expense','101')),
  ]
  const before=structuredClone(entries)
  const summary=shellSummary(entries,'2026-11-28','2026-12-02')
  expect(summary).toEqual({cash:1585n,income:799n,expense:80n,receivable:299n,payable:302n})
  expect(entries).toEqual(before)
})

it('limits flows to the selected wallet without counting transfers, while dues stay global',()=>{
  const day='2026-12-13'
  const person=post({...base(day),kind:'person',name:'Synthetic'})
  const rows=[
    person,
    post(cash(day,'income','10000')),
    post({...base(day),kind:'income',wallet:'bank',amountMinor:'2020'}),
    post({...base(day),kind:'expense',wallet:'bank',category:'other',amountMinor:'50'}),
    post({...base(day),kind:'transfer',from:'cash',to:'bank',amountMinor:'25'}),
    post({...base(day),kind:'lend',wallet:'cash',personId:person.command.id,amountMinor:'700'}),
  ]
  expect(shellSummary(rows,day,day,'bank')).toMatchObject({income:2020n,expense:50n,receivable:700n})
  expect(shellSummary(rows,day,day,'cash')).toMatchObject({income:10000n,expense:0n,receivable:700n})
  expect(shellSummary(rows,day,day)).toMatchObject({income:12020n,expense:50n,receivable:700n})
})


it('excludes prior dues from cash, applies settlements once and reconciles exact account totals',()=>{
  const old='2026-11-30', from='2026-12-01', day='2026-12-02'
  const person=post({...base(old),kind:'person',name:'Synthetic'})
  const due=(kind:'openingPayable'|'openingReceivable',amountMinor:string)=>
    post({...base(old),kind,personId:person.command.id,amountMinor})
  const receive=due('openingReceivable','50000'), pay=due('openingPayable','30000')
  const repay=(row:typeof receive, amountMinor:string,wallet:'cash'|'bank')=>
    post({...base(day),kind:'loanRepay',obligationId:row.command.id,wallet,amountMinor},row)
  const before=[
    person,receive,pay,post({...base(old),kind:'opening',wallet:'cash',amountMinor:'100000'}),
  ]
  expect(explainWalletBalance(before,from,day)).toEqual({opening:100000n,cashSetup:0n,received:0n,paid:0n,closing:100000n})
  const rows=[
    ...before,repay(receive,'20000','cash'),repay(pay,'10000','cash'),
    post({...base(day),kind:'borrow',wallet:'bank',personId:person.command.id,amountMinor:'5000'}),
    post(cash(day,'income','1000')),post(cash(day,'expense','500')),
    post({...base(day),kind:'transfer',from:'cash',to:'bank',amountMinor:'1250'}),
  ]
  expect(explainWalletBalance(rows,from,day)).toEqual({opening:100000n,cashSetup:0n,received:26000n,paid:10500n,closing:115500n})
  expect(explainWalletBalance(rows,from,day,'cash').closing).toBe(109250n)
  expect(explainWalletBalance(rows,from,day,'bank').closing).toBe(6250n)
  expect(explainWalletBalance(rows,old,day).cashSetup).toBe(100000n)
  expect(shellSummary(rows,from,day)).toMatchObject({income:1000n,expense:500n,receivable:30000n,payable:25000n})
  const householdBill=post({...base(day),kind:'bill',billType:'electricity',category:'monthlyBillBudget',dueDate:day,amountMinor:'50000'})
  expect(shellSummary([...rows,householdBill],from,day).payable).toBe(75000n)
  expect(shellSummary([...rows,householdBill],from,day,undefined,'party-only')).toMatchObject({
    income:1000n,expense:500n,receivable:30000n,payable:25000n,
  })
})
