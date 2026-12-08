import { expect,it } from 'vitest'
import { post,type Command } from './journal'
import { periodEnd,shellSummary } from './shell-summary'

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
