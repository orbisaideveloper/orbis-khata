import { expect, it } from 'vitest'
import { assertBusinessReferences, businessHistory, businessPartyBalance, projectBusinessRows } from './business-accounts'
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

it('admits only owner-local references with a matching direction and immediate parent category',()=>{
  const party = {...hdr,kind:'businessParty',id:id(1),name:'Local party'} as const
  const category = {...hdr,kind:'businessCategory',id:id(2),name:'Local category',direction:'payment'} as const
  const child = {...category,id:id(4),name:'Child',parentId:category.id}
  const other = {...category,id:id(6),name:'Other'}
  const wrong = {...child,id:id(7),direction:'receive'} as const
  const rows = [party,category,child,other,wrong].map(row=>post(row))
  expect(()=>assertBusinessReferences(pay(5,{subcategoryId:child.id}),rows)).not.toThrow()
  for (const refs of [
    {partyId:id(100)}, {partyId:category.id}, {categoryId:id(100)}, {categoryId:child.id},
    {direction:'receive' as const}, {subcategoryId:id(100)}, {subcategoryId:party.id},
    {subcategoryId:other.id}, {subcategoryId:wrong.id}, {categoryId:other.id,subcategoryId:child.id},
  ]) expect(()=>assertBusinessReferences(pay(5,refs),rows)).toThrow('DAILY_REFERENCE_INVALID')
  expect(()=>assertBusinessReferences({...party,id:id(8),name:'LOCAL PARTY'},rows)).toThrow('DAILY_BUSINESS_DUPLICATE')
  expect(()=>assertBusinessReferences({...party,id:id(8),detail:'East'},rows)).not.toThrow()
  expect(()=>assertBusinessReferences({...child,id:id(8),name:'CHILD'},rows)).toThrow('DAILY_BUSINESS_DUPLICATE')
  expect(()=>assertBusinessReferences({...child,id:id(8),parentId:child.id},rows)).toThrow('DAILY_REFERENCE_INVALID')
  expect(()=>assertBusinessReferences({...child,id:id(8),direction:'receive'},rows)).toThrow('DAILY_REFERENCE_INVALID')
  expect(()=>assertBusinessReferences({...child,id:id(8),parentId:id(100)},rows)).toThrow('DAILY_REFERENCE_INVALID')
  expect(()=>assertBusinessReferences({...child,id:id(8),parentId:other.id},rows)).not.toThrow()
})

it('admits an atomic correction only once and only with the original and its matching reversal',()=>{
  const party = {...hdr,kind:'businessParty',id:id(1),name:'Local party'} as const
  const cat = {...hdr,kind:'businessCategory',id:id(2),name:'Local category',direction:'payment'} as const
  const original = post(pay(3))
  const correction = pay(4,{correctionOf:original.command.id})
  const reversal = post({...hdr,id:id(5),kind:'reversal',originalId:original.command.id},original)
  const rows = [post(party),post(cat)]
  expect(()=>assertBusinessReferences(correction,[original,reversal,...rows],true)).not.toThrow()
  expect(()=>assertBusinessReferences(correction,[original,reversal,...rows])).toThrow('DAILY_CORRECTION_INVALID')
  expect(()=>assertBusinessReferences(correction,[reversal,...rows],true)).toThrow('DAILY_CORRECTION_INVALID')
  expect(()=>assertBusinessReferences(correction,[original,...rows],true)).toThrow('DAILY_CORRECTION_INVALID')
  expect(()=>assertBusinessReferences(pay(6,{correctionOf:original.command.id}),[post(correction),original,reversal,...rows],true))
    .toThrow('DAILY_CORRECTION_INVALID')
})

it('renames and retires stable masters without posting or changing historical money; denies stale and cross-owner references', () => {
  const party = {...hdr,kind:'businessParty',id:id(1),name:'Local party'} as const
  const parent = {...hdr,kind:'businessCategory',id:id(2),name:'Local category',direction:'payment'} as const
  const child = {...parent,id:id(6),name:'Child',parentId:parent.id}
  const payment = pay(3,{subcategoryId:child.id})
  const change = {...hdr,kind:'businessMasterChange',id:id(4),targetId:party.id,previousId:party.id,action:'rename',name:'New name'} as const
  const retire = {...hdr,kind:'businessMasterChange',id:id(5),targetId:party.id,previousId:change.id,action:'retire'} as const
  const initial = [party,parent,child,payment].map(row=>post(row))
  expect(assertBusinessReferences(normalize(change),initial)).toBeUndefined()
  expect(post(normalize(change)).postings).toEqual([])
  expect(envelope(id(1),change).childIds).toEqual([])
  const renamed = [post(change),...initial]
  expect(projectBusinessRows(renamed)[0]).toMatchObject({id:payment.id,name:'New name',minor:300n})
  expect(shellSummary(renamed,'2026-12-01','2026-12-08')).toEqual(shellSummary(initial,'2026-12-01','2026-12-08'))
  expect(()=>assertBusinessReferences({...retire,previousId:party.id},renamed)).toThrow('DAILY_BUSINESS_MASTER_CONFLICT')
  expect(()=>assertBusinessReferences({...retire,targetId:id(99)},renamed)).toThrow('DAILY_BUSINESS_MASTER_CONFLICT')
  expect(()=>assertBusinessReferences({...retire,targetId:parent.id,previousId:parent.id},renamed)).toThrow('DAILY_BUSINESS_MASTER_CHILDREN')
  assertBusinessReferences(retire,renamed)
  const history = [post(retire),...renamed]
  expect(projectBusinessRows(history)).toEqual(projectBusinessRows(renamed))
  expect(()=>assertBusinessReferences(pay(8,{subcategoryId:child.id}),history)).toThrow('DAILY_REFERENCE_INVALID')
  const correction = pay(9,{subcategoryId:child.id,correctionOf:payment.id,amountMinor:'0'})
  const reversed = post({...hdr,kind:'reversal',id:id(10),originalId:payment.id},post(payment))
  expect(()=>assertBusinessReferences(correction,[reversed,...history],true)).not.toThrow()
  expect(()=>assertBusinessReferences({...correction,partyId:id(99)},[reversed,...history],true)).toThrow('DAILY_REFERENCE_INVALID')
})

it('requires child-first retirement and preserves historical category references across a valid correction', () => {
  const party = {...hdr,kind:'businessParty',id:id(1),name:'Party'} as const
  const parent = {...hdr,kind:'businessCategory',id:id(2),name:'Parent',direction:'payment'} as const
  const child = {...parent,id:id(3),name:'Child',parentId:parent.id}
  const existing = pay(4,{subcategoryId:child.id})
  const rows = [party,parent,child,existing].map(row=>post(row))
  const retireParent = {...hdr,kind:'businessMasterChange',id:id(5),targetId:parent.id,previousId:parent.id,action:'retire'} as const
  const renameChild = {...hdr,kind:'businessMasterChange',id:id(6),targetId:child.id,previousId:child.id,action:'rename',name:'New child'} as const
  const retireChild = {...retireParent,id:id(7),targetId:child.id,previousId:renameChild.id}
  expect(()=>assertBusinessReferences(retireParent,rows)).toThrow('DAILY_BUSINESS_MASTER_CHILDREN')
  assertBusinessReferences(renameChild,rows)
  assertBusinessReferences(retireChild,[post(renameChild),...rows])
  const retired = [post(retireChild),post(renameChild),...rows]
  assertBusinessReferences(retireParent,retired)
  const both = [post(retireParent),...retired]
  expect(projectBusinessRows(both)[0]).toMatchObject({category:'Parent',subcategory:'New child',minor:300n})
  expect(()=>assertBusinessReferences(pay(8,{subcategoryId:child.id}),both)).toThrow('DAILY_REFERENCE_INVALID')
  expect(()=>assertBusinessReferences({...child,id:id(9),name:'Another'},both)).toThrow('DAILY_REFERENCE_INVALID')
  const undo=post({...hdr,kind:'reversal',id:id(10),originalId:existing.id},post(existing))
  expect(()=>assertBusinessReferences(pay(11,{subcategoryId:child.id,correctionOf:existing.id}),[undo,...both],true)).not.toThrow()
})
