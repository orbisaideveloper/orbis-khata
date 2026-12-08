import { expect, it } from 'vitest'
import { businessHistory, businessPartyBalance, projectBusinessRows } from './business-accounts'
import { envelope, normalize, post, type BusinessCash, type Command } from './journal'
import { shellSummary } from './shell-summary'
import { budgets } from './budget'
import { householdView } from './household'

const hdr = {version: 1 as const, date:'2026-12-07', note:'' }
const id = (n: number) => '018d0000-0000-7000-8000-' + String(n).padStart(12,'0')
const pay = (n: number, options: Partial<BusinessCash> = {}): BusinessCash => ({...hdr, id:id(n), kind:'businessCash',
  direction:'payment', partyId:id(1), categoryId:id(2), amountMinor:'300', ...options})

it('calculates prior signed business cash by date and journal order, not dues or the unsaved edit', () => {
  const onDate = '2026-12-08'
  const newest = pay(5, {date:onDate, direction:'receive', amountMinor:'1300'})
  const editable = pay(4, {date:onDate})
  const older = pay(3,{direction:'receive',amountMinor:'500'})
  const other = pay(6,{partyId:id(6),direction:'receive',amountMinor:'999'})
  const future = pay(7,{date:'2026-12-09',direction:'receive',amountMinor:'999'})
  const rows = businessHistory([future,newest,editable,older,other].map(entry=>post(entry)))
  expect(businessPartyBalance(rows,id(1),onDate)).toBe(1500n)
  expect(businessPartyBalance(rows,id(1),onDate,editable.id)).toBe(500n)
  expect(businessPartyBalance(rows,id(1),hdr.date,editable.id)).toBe(500n)
  expect(businessPartyBalance(rows,id(1),'2026-12-01')).toBe(0n)
  expect(businessPartyBalance([editable],id(1),onDate)).toBe(-300n)
})

it('projects business cash once and keeps legacy budget and dues isolated', () => {
  const category = { ...hdr, kind:'businessCategory', direction:'payment', id:id(2), name:'Stock' } as const
  const party = {...hdr,kind:'businessParty',id:id(1),name:'Unrelated to debt parties',detail:'East'} as const
  const payment = pay(3,{reference:'B-153'})
  const personal: Command = {...hdr,kind:'expense',id:id(10),amountMinor:'2000',wallet:'cash',category:'food'}
  const entries = [post(payment),post(category),post(party),post(personal)]
  const cash = shellSummary(entries,'2026-12-01','2026-12-08')
  expect(cash.cash).toBe(-2300n)
  expect(cash.expense).toBe(2300n)
  expect(budgets(entries,'2026-12-08')).toEqual(budgets([post(personal)],'2026-12-08'))
  expect(householdView(entries,'2026-12-08').loans).toEqual([])
  expect(projectBusinessRows(entries)).toEqual([{id:payment.id,date:hdr.date,order:0,name:'Unrelated to debt parties · East',
    kind:'expense',minor:300n,category:'Stock',subcategory:undefined,note:'',reference:'B-153'}])
  const reversal = post({...hdr,kind:'reversal',originalId:payment.id,id:id(4)},post(payment))
  const after = [reversal,...entries]
  expect(projectBusinessRows(after)).toEqual([])
  expect(shellSummary(after,'2026-12-01','2026-12-08').cash).toBe(-2000n)
})

it('keeps canonical child IDs and exact minor values, including zero corrections and tampered input', () => {
  const entry = normalize(pay(3,{amountMinor:'999999999999',reference:'  Bill 1 '}))
  expect(entry).toMatchObject({reference:'Bill 1'})
  const {postings} = post(entry)
  expect(postings.map(row=>row.id)).toEqual(envelope(id(1),entry).childIds)
  expect(postings.map(row=>row.delta)).toEqual(['999999999999','-999999999999'])
  const zero = normalize(pay(4,{amountMinor:'0',correctionOf:id(3)}))
  expect(envelope(id(1),zero).childIds).toEqual([])
  expect(()=>normalize(pay(5,{amountMinor:'0'}))).toThrow('DAILY_AMOUNT_INVALID')
  expect(()=>normalize(pay(6,{partyId:'cross-scope'}))).toThrow('DAILY_REFERENCE_INVALID')
  expect(()=>normalize(pay(7,{reference:'secret\u0000text'}))).toThrow('DAILY_COMMAND_INVALID')
})
