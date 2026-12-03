import { afterEach, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import DailyLedger from './DailyLedger'
import { normalize, type Entry, type Command } from './journal'
import { postHousehold } from './household'
import type { LedgerStore } from './ledger-store'
import { effectiveLedgerEntries, ledgerPeriod, ledgerRows } from './ledger-rows'
import { summarize } from './journal'
import { budgets } from './budget'
import { monthlyReport } from './monthly-report'

afterEach(cleanup)
const h = (date: string, note = '') => ({ version: 1 as const, id: crypto.randomUUID(), date, note })
function fixtures() {
  const valid: Entry[] = []
  const post = (cmd: Command, original?: Entry) => { const entry = postHousehold(normalize(cmd), valid, '2026-12-03', original); valid.unshift(entry); return entry }
  const opening = post({...h('2026-11-01','Opening source'),kind:'opening',wallet:'cash',amountMinor:'50000'})
  const salary = post({...h('2026-11-02','Salary'),kind:'income',wallet:'bank',amountMinor:'100000'})
  const expense = post({...h('2026-11-03','Original grocery'),kind:'expense',wallet:'cash',category:'food',amountMinor:'30000'})
  const person = post({...h('2026-11-04'),kind:'person',name:'Audit person'})
  const borrowed = post({...h('2026-11-04','Loan borrowed'),kind:'borrow',wallet:'cash',personId:person.command.id,amountMinor:'20000'})
  const lent = post({...h('2026-11-05','Loan lent'),kind:'lend',wallet:'bank',personId:person.command.id,amountMinor:'12000'})
  const transfer = post({...h('2026-11-06','Internal transfer'),kind:'transfer',from:'cash',to:'bank',amountMinor:'10000'})
  const bill = post({...h('2026-11-07','Electricity'),kind:'bill',billType:'electricity',category:'home',dueDate:'2026-11-30',amountMinor:'10000'})
  const billPaid = post({...h('2026-11-08','Part bill paid'),kind:'billPay',obligationId:bill.command.id,wallet:'cash',amountMinor:'5000'},bill)
  const reversed = post({...h('2026-12-01'),kind:'reversal',originalId:expense.command.id},expense)
  const correction = post({...h('2026-12-01','Corrected grocery'),kind:'expense',wallet:'cash',category:'food',amountMinor:'18000',correctionOf:expense.command.id})
  const bonus = post({...h('2026-12-02','Bonus'),kind:'income',wallet:'cash',amountMinor:'25000'})
  const paidBack = post({...h('2026-12-02','Loan repayment'),kind:'loanRepay',wallet:'cash',amountMinor:'4000',obligationId:borrowed.command.id},borrowed)
  const receivedBack = post({...h('2026-12-03','Loan repayment received'),kind:'loanRepay',wallet:'bank',amountMinor:'2000',obligationId:lent.command.id},lent)
  return [opening,salary,expense,person,borrowed,lent,transfer,bill,billPaid,reversed,correction,bonus,paidBack,receivedBack].reverse()
}
async function open(entries: Entry[]) {
 const store: LedgerStore = {list: async()=>entries, save: async()=>{throw Error('Read-only test')}}
 render(<DailyLedger store={store} language="en" preview />)
 fireEvent.click(await screen.findByRole('button',{name:/All transactions/}))
}
const amount = (label: string) => screen.getByText(label,{selector:'dt'}).nextElementSibling?.textContent
const date = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name),{target:{value}})
it('classifies real income/expense separately from opening cash, loan principal and transfers', async()=>{
 await open(fixtures())
 expect(amount('Total income')).toBe('₹1,250.00')
 expect(amount('Total expense')).toBe('₹230.00')
 expect(amount('Credit')).toBe('₹1,970.00')
 expect(amount('Debit')).toBe('₹390.00')
 expect(amount('Closing balance')).toBe('₹1,580.00')
 expect(screen.queryByText('Original grocery')).toBeNull()
 date('From date','2026-12-01');date('Through date','2026-12-03')
 expect(amount('Opening balance')).toBe('₹1,530.00')
 expect(amount('Total income')).toBe('₹250.00')
 expect(amount('Total expense')).toBe('₹180.00')
 expect(amount('Closing balance')).toBe('₹1,580.00')
})
it('preserves original and reversal in audit mode and reconciles the full-period balance', async()=>{
 await open(fixtures())
 fireEvent.click(screen.getByRole('checkbox',{name:'Only cancellations and corrections'}))
 expect(screen.getByText('Original grocery')).toBeVisible()
 expect(screen.getByText('Corrected grocery')).toBeVisible()
 expect(amount('Total income')).toBe('₹1,250.00')
 expect(amount('Total expense')).toBe('₹230.00')
 expect(amount('Closing balance')).toBe('₹1,580.00')
})

it('reconciles historical dashboard, budget and history after a later cancellation', async()=>{
 const store: LedgerStore = {list: async()=>fixtures(), save: async()=>{throw Error('Read-only test')}}
 render(<DailyLedger store={store} language="en" preview />)
 await screen.findByRole('button',{name:/All transactions/})
 fireEvent.change(screen.getByLabelText('Month'),{target:{value:'2026-11'}})
 expect(amount('Expenses this month')).toBe('₹50.00')
 expect(screen.getByText('₹1,530.00', { selector: '.daily-balance' })).toBeVisible()
 fireEvent.click(screen.getByRole('button',{name:/All transactions/}))
 date('From date','2026-11-01');date('Through date','2026-11-30')
 expect(amount('Total expense')).toBe('₹50.00')
 expect(amount('Closing balance')).toBe('₹1,530.00')
})

it('removes a mistaken 300 expense from the original month and carries the corrected balance forward', async () => {
 const entries = fixtures().filter(({ command }) => command.note !== 'Corrected grocery')
 const active = effectiveLedgerEntries(entries)
 const november = summarize(active, '2026-11-30')
 expect(november.month.expense).toBe(5000n)
 expect(november.balance.cash + november.balance.bank).toBe(153000n)
 const december = ledgerPeriod(ledgerRows(active), '2026-12-01', '2026-12-03')
 expect(december.opening).toBe(153000n)
 expect(summarize(active, '2026-12-03').month.expense).toBe(0n)
 expect(budgets(active, '2026-11-30').find(row => row.key === 'food')?.actual).toBe(0n)
 expect(budgets(active, '2026-12-03').find(row => row.key === 'food')?.previous).toBe(0n)
 const csv = await new Promise<string>((resolve, reject) => {
   const reader = new FileReader()
   reader.onload = () => resolve(String(reader.result))
   reader.onerror = () => reject(reader.error)
   reader.readAsText(monthlyReport(active, '2026-11-30'))
 })
 expect(csv).not.toContain('2026-11-03')
 expect(csv).toContain('2026-11-08,-5000,0,0,5000')
 expect(entries.some(({ command }) => command.note === 'Original grocery')).toBe(true)
 expect(entries.some(({ command }) => command.kind === 'reversal')).toBe(true)
})
