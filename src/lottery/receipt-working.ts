import type { SellerReceiptDraft } from './SellerReceipt'
import {rupeesToPaise} from '../../vendor/foundation-lottery/src/admin/models/lotteryAccountingMoney'

export type ReceiptWorkingEntry = {partyId:string; operationId:string; draft:SellerReceiptDraft}
const sellerId=/^[A-Za-z0-9_-]{1,128}$/u
const operationId=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu
const amountKeys=['cashPaise','pwtPaise','bankPaise','upiPaise','chequePaise'] as const

export function validReceiptOperationId(value:unknown):value is string {
 return typeof value==='string'&&operationId.test(value)
}
export function validateReceiptWorking(value:unknown):ReceiptWorkingEntry {
 if(!value||typeof value!=='object')throw new Error('SELLER_RECEIPT_WORKING_INVALID')
 const row=value as Partial<ReceiptWorkingEntry>,draft=row.draft
 if(typeof row.partyId!=='string'||!sellerId.test(row.partyId)||!validReceiptOperationId(row.operationId)||
  !draft||typeof draft.bankChannel!=='string'||draft.bankChannel.length>128||!draft.amounts||
  !amountKeys.every(key=>typeof draft.amounts[key]==='string'&&draft.amounts[key].length<=40))throw new Error('SELLER_RECEIPT_WORKING_INVALID')
 return {partyId:row.partyId,operationId:row.operationId,draft:{bankChannel:draft.bankChannel,
  amounts:Object.fromEntries(amountKeys.map(key=>[key,draft.amounts[key]])) as SellerReceiptDraft['amounts']}}
}
export function receiptWorkingKey(organizationId:string,day:string) {
 if(!sellerId.test(organizationId)||!/^\d{4}-\d{2}-\d{2}$/u.test(day))throw new Error('SELLER_RECEIPT_WORKING_SCOPE_INVALID')
 return 'lottery-receipt-working-v1:'+organizationId+':'+day
}
export function parseReceiptWorking(raw:string|null):ReceiptWorkingEntry[] {
 if(raw===null)return []
 const list:unknown=JSON.parse(raw)
 if(!Array.isArray(list)||list.length>1000)throw new Error('SELLER_RECEIPT_WORKING_INVALID')
 const entries=list.map(validateReceiptWorking)
 if(new Set(entries.map(entry=>entry.partyId)).size!==entries.length||new Set(entries.map(entry=>entry.operationId)).size!==entries.length)
  throw new Error('SELLER_RECEIPT_WORKING_INVALID')
 return entries
}
export function receiptWorkingConfirmed(events:Record<string,{payload:string;result:unknown}>,entry:ReceiptWorkingEntry,organizationId:string,day:string) {
 const event=events['android-lottery:receipt:'+entry.operationId]
 if(!event)return false
 const input=JSON.parse(event.payload),payload=input?.payload
 const bill=input?.method==='saveDailySellerWithReceipt'?payload?.bill:payload
 const payment=event.result as {payment?:{id?:unknown}}|null
 const receipt=input?.method==='saveDailySellerWithReceipt'?payload?.receipt:payload
 return ['recordPayment','saveDailySellerWithReceipt'].includes(input?.method)&&bill?.organizationId===organizationId&&
  bill?.partyId===entry.partyId&&bill?.occurredAt===day&&typeof payment?.payment?.id==='string'&&
  receiptMatchesDraft(receipt,entry.draft)
}

function receiptMatchesDraft(receipt:{methodSplit?:Record<string,string>;totalAmountPaise?:string;bankChannel?:string}|null,draft:SellerReceiptDraft) {
 if(!receipt?.methodSplit||(receipt.bankChannel??'')!==draft.bankChannel)return false
 const amounts=amountKeys.map(key=>rupeesToPaise(draft.amounts[key]||'0'))
 if(amounts.some(value=>value===null))return false
 const same=amountKeys.every((key,index)=>amounts[index]===(receipt.methodSplit?.[key]??'0'))
 return same&&amounts.reduce((sum,value)=>sum+BigInt(value??'0'),0n).toString()===receipt.totalAmountPaise
}

function paiseDraft(value:unknown):string {
 if(value===undefined)return ''
 if(typeof value!=='string'||!/^\d{1,18}$/u.test(value))throw Error('SELLER_RECEIPT_WORKING_INVALID')
 const paise=BigInt(value)
 return paise===0n?'':String(paise/100n)+'.'+String(paise%100n).padStart(2,'0')
}
type LegacyReceiptScope={actor:string;organization:string;day:string;parties:Set<string>}
function candidateReceipt(payload:Record<string,any>,method:string,scope:LegacyReceiptScope,id:string) {
 const bill=method==='recordPayment'?payload:payload?.bill
 const receipt=method==='recordPayment'?payload:payload?.receipt
 if(!bill||bill.organizationId!==scope.organization||bill.occurredAt!==scope.day||!scope.parties.has(bill.partyId)||
    (method==='recordPayment'&&payload.direction!=='RECEIPT'))return
 if(!receipt?.methodSplit||typeof receipt.totalAmountPaise!=='string'||!/^\d{1,18}$/u.test(receipt.totalAmountPaise)||
    BigInt(receipt.totalAmountPaise)<=0n)return
 if(Object.keys(receipt.methodSplit).some(key=>!amountKeys.includes(key as typeof amountKeys[number])))return
 const amounts=Object.fromEntries(amountKeys.map(key=>[key,paiseDraft(receipt.methodSplit[key])])) as SellerReceiptDraft['amounts']
 const sum=amountKeys.reduce((total,key)=>total+BigInt(receipt.methodSplit[key]??'0'),0n)
 if(sum!==BigInt(receipt.totalAmountPaise))return
 return validateReceiptWorking({partyId:bill.partyId,operationId:id,draft:{amounts,bankChannel:receipt.bankChannel??''}})
}
async function parseLegacyReceipt(key:string,raw:string|null,scope:LegacyReceiptScope) {
 const prefix='orbis.lottery.pending.v1:'+scope.actor+':'
 if(!key.startsWith(prefix)||!raw||raw.length>24000)return
 const [method,digest]=key.slice(prefix.length).split(':')
 if(!['recordPayment','saveDailySellerWithReceipt'].includes(method)||!/^\w{64}$/u.test(digest))return
 const {id,signature}=JSON.parse(raw)
 if(!validReceiptOperationId(id)||typeof signature!=='string')return
 const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(signature)))
 if(Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')!==digest)return
 return candidateReceipt(JSON.parse(signature),method,scope,id)
}
/** Only import an exact, surviving old operation. No guess from a balance or bill. */
export async function readLegacyReceiptCandidates(storage:Storage,actor:string,organization:string,day:string,parties:readonly string[],onAmbiguous?:(partyIds:string[])=>void) {
 const result=new Map<string,ReceiptWorkingEntry[]>(),scope={actor,organization,day,parties:new Set(parties)}
 for(let i=0;i<Math.min(storage.length,1000);i++){
  const key=storage.key(i)
  if(!key?.startsWith('orbis.lottery.pending.v1:'+actor+':'))continue
  try{
   const entry=await parseLegacyReceipt(key,storage.getItem(key),scope)
   if(entry)result.set(entry.partyId,[...(result.get(entry.partyId)??[]),entry])
  }catch{/* Corrupt, foreign and unverifiable records remain untouched. */}
 }
 const ambiguous=[...result].filter(([,entries])=>entries.length>1).map(([party])=>party);
 if(ambiguous.length)onAmbiguous?.(ambiguous);
 return [...result.values()].filter(entries=>entries.length===1).map(entries=>entries[0])
}
