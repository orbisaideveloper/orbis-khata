import { expect, it } from 'vitest'
import { businessWalletOperations, envelope, normalize, post, summarize, summarizeDailyIncome, type Command } from './journal'

const id=(sequence:number)=>'11111111-1111-4111-8111-'+String(sequence).padStart(12,'0')
const header=(sequence:number)=>({version:1 as const,id:id(sequence),date:'2026-12-01',note:''})
const amount = '1000'
const datedBill={...header(1),kind:'bill',amountMinor:amount,billType:'rent',category:'home',dueDate:'2026-12-10'} as const
const income={...header(2),kind:'income',wallet:'cash',amountMinor:amount} as const
const payment={...header(3),kind:'loanRepay',wallet:'bank',amountMinor:'400',obligationId:id(4)} as const
const person={...header(4),kind:'person',name:'Synthetic Owner'} as const
const liability={...header(5),kind:'openingPayable',amountMinor:amount,personId:person.id} as const
const expense={...header(6),kind:'expense',wallet:'bank',amountMinor:'100',category:'home'} as const
const businessCategory={...header(7),kind:'businessCategory',name:'Sales',direction:'receive'} as const

it.each([
  {label:'unknown bill category', input:{...datedBill,category:'unverified'}},
  {label:'bill due before the bill date', input:{...datedBill,dueDate:'2026-11-30'}},
  {label:'null recurring schedule anchor', input:{...datedBill,kind:'billSeries',anchorDay:null}},
  {label:'unsupported wallet', input:{...income,wallet:'card'}},
  {label:'implicit or misspelled nonempty category', input:{...expense,category:'missing'}},
  {label:'loan without a real person identity', input:{...header(8),kind:'borrow',amountMinor:amount,wallet:'cash',personId:'customer'}},
  {label:'repayment without an obligation operation ID', input:{...payment,obligationId:'obligation'}},
  {label:'mid-month budget date', input:{...header(8),date:'2026-12-15',kind:'budget',amountMinor:amount,category:'home'}},
  {label:'nontext person name', input:{...person,name:42}},
  {label:'blank person name', input:{...person,name:' '}},
  {label:'nontext phone', input:{...person,phone:123456}},
  {label:'unknown business posting direction', input:{...businessCategory,direction:'cancel'}},
  {label:'nonprinting character in a business name', input:{...businessCategory,name:'A\u200BB'}},
  {label:'empty business master name', input:{...businessCategory,name:''}},
  {label:'business child with itself as its parent', input:{...businessCategory,parentId:businessCategory.id},code:'DAILY_REFERENCE_INVALID'},
  {label:'opening payable without a scoped person ID', input:{...liability,personId:'anonymous'},code:'DAILY_REFERENCE_INVALID'},
  {label:'a reversal that references itself', input:{...header(8),kind:'reversal',originalId:id(8)},code:'DAILY_REVERSAL_INVALID'},
  {label:'a replacement that references itself', input:{...income,correctionOf:income.id}},
  {label:'recurring occurrence referencing itself', input:{...header(8),kind:'billOccurrence',seriesId:id(8)}},
  {label:'income without a declared amount', input:{...header(8),kind:'income',wallet:'cash'}},
])('blocks $label before constructing a canonical command',({input,code})=>{
  expect(()=>normalize(input as Command)).toThrow(code ?? 'DAILY_COMMAND_INVALID')
})

it('rejects a third-party or nonfinancial obligation rather than booking a cash payment',()=>{
  const other=post(liability)
  expect(()=>post(payment,other)).toThrow('DAILY_REFERENCE_INVALID')
  expect(()=>post(payment,post(person))).toThrow('DAILY_REFERENCE_INVALID')
  expect(()=>post({...payment,kind:'billPay',obligationId:expense.id},post(expense))).toThrow('DAILY_REFERENCE_INVALID')
  expect(()=>post({...header(8),kind:'reversal',originalId:person.id},post(person))).toThrow('DAILY_REVERSAL_INVALID')
  expect(()=>post({...header(8),kind:'reversal',originalId:liability.id},post(income))).toThrow('DAILY_REVERSAL_INVALID')
})

it('keeps future cash out of today and reconciles an opening payable repayment without booking an expense',()=>{
  const open=post(liability)
  const partial=post({...payment,obligationId:liability.id},open)
  const future=post({...income,date:'2026-12-02'})
  const current=post(expense)
  expect(partial.postings).toEqual([
    {id:payment.id+':0',account:'payable',delta:'400'},
    {id:payment.id+':1',account:'bank',delta:'-400'},
  ])
  expect(envelope(person.id,person).childIds).toEqual([])
  expect(envelope(person.id,partial.command).childIds).toEqual([payment.id+':0',payment.id+':1'])
  expect(summarize([future,open,partial,current],'2026-12-01')).toEqual({
    balance:{cash:0n,bank:-500n},month:{income:0n,expense:100n},day:{income:0n,expense:100n},
  })
})


it('excludes business receipts and their cross-period reversals from displayed income only',()=>{
  const sale = post({...header(20),kind:'businessCash',direction:'receive',amountMinor:'6000',
    partyId:person.id,categoryId:businessCategory.id})
  const cancel = post({...header(21),date:'2027-01-01',kind:'reversal',originalId:sale.command.id},sale)
  const ordinary = post(income)
  const outgoing = post({...header(22),kind:'businessCash',direction:'payment',amountMinor:'500',
    partyId:person.id,categoryId:businessCategory.id})
  const rows=[sale,ordinary,outgoing]
  expect(summarize(rows,'2026-12-01').day.income).toBe(7000n)
  expect(summarizeDailyIncome(rows,'2026-12-01')).toEqual({
    balance:{cash:6500n,bank:0n},month:{income:1000n,expense:500n},day:{income:1000n,expense:500n},
  })
  expect(summarizeDailyIncome([cancel],'2027-01-01',businessWalletOperations([...rows,cancel]))).toEqual({
    balance:{cash:-6000n,bank:0n},month:{income:0n,expense:0n},day:{income:0n,expense:0n},
  })
})
