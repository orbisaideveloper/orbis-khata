import {afterEach,expect,it} from 'vitest'
import {readLegacyReceiptCandidates,receiptWorkingConfirmed,parseReceiptWorking,receiptWorkingKey,validateReceiptWorking} from './receipt-working'
const actor='owner',organizationId='org',partyId='seller',day='2026-12-24',operationId='11e11111-1111-4111-8111-111111111111'
async function legacy(method:string,payload:unknown,id=operationId,owner=actor){
 const signature=JSON.stringify(payload)
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(signature))),b=>b.toString(16).padStart(2,'0')).join('')
 sessionStorage.setItem('orbis.lottery.pending.v1:'+owner+':'+method+':'+digest,JSON.stringify({id,signature}))
}
afterEach(()=>sessionStorage.clear())
it('recovers exact old receipt values only from a matching actor, seller and verified command digest',async()=>{
 const payment={organizationId,partyId,occurredAt:day,direction:'RECEIPT',totalAmountPaise:'1234',methodSplit:{cashPaise:'1000',bankPaise:'234'}}
 await legacy('recordPayment',payment)
 await legacy('recordPayment',{...payment,partyId:'foreign'},crypto.randomUUID())
 await legacy('recordPayment',{...payment,totalAmountPaise:'999'},crypto.randomUUID())
 await legacy('recordPayment',payment,crypto.randomUUID(),'different-owner')
 const result=await readLegacyReceiptCandidates(sessionStorage,actor,organizationId,day,[partyId])
 expect(result).toEqual([{partyId,operationId,draft:{amounts:{cashPaise:'10.00',pwtPaise:'',bankPaise:'2.34',upiPaise:'',chequePaise:''},bankChannel:''}}])
 expect(sessionStorage).toHaveLength(4)
 await legacy('saveDailySellerWithReceipt',{bill:{organizationId,partyId,occurredAt:day},receipt:{totalAmountPaise:'555',methodSplit:{cashPaise:'555'}}},crypto.randomUUID())
 let ambiguous:string[]=[]
 expect(await readLegacyReceiptCandidates(sessionStorage,actor,organizationId,day,[partyId],parties=>{ambiguous=parties})).toEqual([])
 expect(ambiguous).toEqual([partyId])
})
it('only a matching authoritative payment receipt marks the working entry confirmed',async()=>{
 const payment={organizationId,partyId,occurredAt:day,direction:'RECEIPT',totalAmountPaise:'100',methodSplit:{cashPaise:'100'}}
 await legacy('recordPayment',payment)
 const [entry]=await readLegacyReceiptCandidates(sessionStorage,actor,organizationId,day,[partyId])
 const input={method:'recordPayment',payload:payment}
 const key='android-lottery:receipt:'+operationId
 expect(receiptWorkingConfirmed({},entry,organizationId,day)).toBe(false)
 expect(receiptWorkingConfirmed({[key]:{payload:JSON.stringify(input),result:{payment:{id:'p'}}}},entry,organizationId,day)).toBe(true)
 expect(receiptWorkingConfirmed({[key]:{payload:JSON.stringify(input),result:{payment:{id:'p'}}}},entry,organizationId,'2026-12-23')).toBe(false)
 expect(receiptWorkingConfirmed({[key]:{payload:JSON.stringify(input),result:{}}},entry,organizationId,day)).toBe(false)
})
it('does not acknowledge a payment of a different amount even if the operation key is identical',async()=>{
 await legacy('recordPayment',{organizationId,partyId,occurredAt:day,direction:'RECEIPT',totalAmountPaise:'100',methodSplit:{cashPaise:'100'}})
 const [entry]=await readLegacyReceiptCandidates(sessionStorage,actor,organizationId,day,[partyId])
 const payload={organizationId,partyId,occurredAt:day,totalAmountPaise:'200',methodSplit:{cashPaise:'200'}}
 expect(receiptWorkingConfirmed({['android-lottery:receipt:'+operationId]:{payload:JSON.stringify({method:'recordPayment',payload}),result:{payment:{id:'different'}}}},entry,organizationId,day)).toBe(false)
})

it('fails closed on corrupt working rows, invalid scope, or duplicate identities',()=>{
 const draft={amounts:{cashPaise:'2',pwtPaise:'',bankPaise:'',upiPaise:'',chequePaise:''},bankChannel:''}
 const valid={partyId,operationId,draft}
 expect(receiptWorkingKey(organizationId,day)).toBe('lottery-receipt-working-v1:org:2026-12-24')
 expect(parseReceiptWorking(null)).toEqual([])
 expect(parseReceiptWorking(JSON.stringify([valid]))).toEqual([valid])
 for(const bad of [null,{}, {...valid,partyId:'bad:scope'},{...valid,operationId:'bad'},{...valid,draft:null},
  {...valid,draft:{...draft,bankChannel:'x'.repeat(129)}},{...valid,draft:{...draft,amounts:{cashPaise:'2'}}}]){
  expect(()=>validateReceiptWorking(bad)).toThrow('SELLER_RECEIPT_WORKING_INVALID')
 }
 for(const rows of [{},Array(1001).fill(valid),[valid,valid],[valid,{...valid,partyId:'other'}]])expect(()=>parseReceiptWorking(JSON.stringify(rows))).toThrow()
 expect(()=>receiptWorkingKey('other:org',day)).toThrow()
 expect(()=>receiptWorkingKey(organizationId,'bad')).toThrow()
})
it('ignores invalid legacy signatures and never reconstructs a negative, mismatched or unknown amount',async()=>{
 const base={organizationId,partyId,occurredAt:day,direction:'RECEIPT',totalAmountPaise:'100',methodSplit:{cashPaise:'100'}}
 for(const changed of [{direction:'PAYMENT'},{occurredAt:'2026-12-23'},{organizationId:'other'},{totalAmountPaise:'0'},
  {totalAmountPaise:'-100'},{methodSplit:{unknown:'100'}},{methodSplit:{cashPaise:'-100'}},{methodSplit:null}]){
  await legacy('recordPayment',{...base,...changed},crypto.randomUUID())
 }
 await legacy('unrelated',base)
 await legacy('recordPayment',base,'bad')
 sessionStorage.setItem('orbis.lottery.pending.v1:'+actor+':recordPayment:'+'a'.repeat(64),JSON.stringify({id:operationId,signature:JSON.stringify(base)}))
 sessionStorage.setItem('orbis.lottery.pending.v1:'+actor+':recordPayment:'+'b'.repeat(64),'bad-json')
 expect(await readLegacyReceiptCandidates(sessionStorage,actor,organizationId,day,[partyId])).toEqual([])
})

it('does not recover a combined command missing its authoritative bill scope',async()=>{
 const receipt={totalAmountPaise:'100',methodSplit:{cashPaise:'100'}}
 await legacy('saveDailySellerWithReceipt',{receipt})
 await legacy('saveDailySellerWithReceipt',{bill:null,receipt},crypto.randomUUID())
 expect(await readLegacyReceiptCandidates(sessionStorage,actor,organizationId,day,[partyId])).toEqual([])
 expect(sessionStorage).toHaveLength(2)
})
