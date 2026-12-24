import { accountingBusinessDate as date } from '../../vendor/foundation-lottery/src/admin/models/lotteryAccountingBusinessDate.ts'
import type { createLotteryStore } from './domain-store.ts'
import type { createLotteryAccountingService } from '../../vendor/foundation-lottery/runtime/lottery-accounting-service.js'
import { finalizeSellerEntry } from './seller-finalize.ts'

export type DayBill = {
  dispatchQuantity?: string
  purchaseQuantity?: string
  morningReturnQuantity: string
  dayReturnQuantity: string
  eveningReturnQuantity: string
  commissionPaise: string
}
export type DayPayment = {totalAmountPaise: string; methodSplit: Record<string,string>}
export type DayChange = {
  entityType: 'SELLER_SALE'|'STOCKIST_ENTRY'|'PAYMENT'
  entityId: string
  expectedVersion: number
  expectedUpdatedAt: string
  /** Required for mutable daily stockist rows, whose old saves can leave timestamps unchanged. */
  expectedOriginal?: DayBill
  replacement: DayBill|DayPayment
}
export type DayCorrectionInput = {
  organizationId: string
  partyId: string
  partyType: 'SELLER'|'STOCKIST'|'SERVICE_STOCKIST'
  occurredAt: string
  nativeDayOperationId: string
  changes: DayChange[]
}

type Client = ReturnType<typeof createLotteryStore>['client']
type Service = ReturnType<typeof createLotteryAccountingService>
type Row = Record<string,string> & {methodSplit?:Record<string,string>}
const common=['morningReturnQuantity','dayReturnQuantity','eveningReturnQuantity','commissionPaise']
const methods=['cashPaise','bankPaise','upiPaise','chequePaise','pwtPaise']
function fail(code='DAY_CORRECTION_INVALID'):never {throw Object.assign(new Error(code),{code})}
function keys(value:unknown, allowed:string[]){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!allowed.includes(key)))fail()
}
function amount(value:unknown){
 if(typeof value!=='string'||!/^(0|[1-9]\d{0,17})$/u.test(value))fail()
 return BigInt(value)
}
function validatePayment(payment:DayPayment){
 keys(payment,['totalAmountPaise','methodSplit'])
 keys(payment.methodSplit,methods)
 const split=Object.values(payment.methodSplit)
 if(!split.length||split.reduce((total,v)=>total+amount(v),0n)!==amount(payment.totalAmountPaise))fail('PAYMENT_SPLIT_MISMATCH')
}
function validateBill(bill:object,fields:string[]){
 keys(bill,fields)
 for(const key of fields){
  const value=amount((bill as Row)[key])
  if(key.endsWith('Quantity')&&value>BigInt(Number.MAX_SAFE_INTEGER))fail()
 }
}
function validateChange(change:DayChange,partyType:string){
 const stock=change?.entityType==='STOCKIST_ENTRY'
 keys(change,['entityType','entityId','expectedVersion','expectedUpdatedAt','replacement',...(stock?['expectedOriginal']:[])])
 if(typeof change.entityId!=='string'||!change.entityId||typeof change.expectedUpdatedAt!=='string'||
    !Number.isSafeInteger(change.expectedVersion)||change.expectedVersion<0)fail()
 if(change.entityType==='PAYMENT')return validatePayment(change.replacement as DayPayment)
 if(change.entityType!==(partyType==='SELLER'?'SELLER_SALE':'STOCKIST_ENTRY'))fail()
 const fields=[...common,stock?'purchaseQuantity':'dispatchQuantity']
 validateBill(change.replacement,fields)
 if(stock)validateBill(change.expectedOriginal as DayBill,fields)
}
function parse(payload:Record<string,unknown>){
 keys(payload,['organizationId','partyId','occurredAt','partyType','nativeDayOperationId','changes'])
 const input=payload as DayCorrectionInput
 const {organizationId,partyId,partyType,occurredAt,changes}=input
 if(typeof organizationId!=='string'||!organizationId||typeof partyId!=='string'||!partyId||
    !['SELLER','STOCKIST','SERVICE_STOCKIST'].includes(partyType)||typeof occurredAt!=='string'||!/^\d{4}-\d{2}-\d{2}$/u.test(occurredAt)||
    !Array.isArray(changes)||!changes.length)fail()
 const ids=new Set<string>()
 for(const change of changes){
  validateChange(change,partyType)
  if(ids.has(change.entityId))fail()
  ids.add(change.entityId)
 }
 return input
}
type Books={sales:Row[];stockistEntries:Row[];payments:Row[];draftSales:Row[];parties:Row[];expensePayments:Row[]}
function target(books:Books,input:DayCorrectionInput,change:DayChange){
 const {entityType,entityId,expectedOriginal,expectedVersion,expectedUpdatedAt}=change
 const seller=entityType==='SELLER_SALE'
 const nonSellerRows=entityType==='PAYMENT'?books.payments:books.stockistEntries
 const rows=seller?books.sales:nonSellerRows
 const row=rows.find(r=>r.id===entityId)
 if(row?.organizationId!==input.organizationId||row.partyId!==input.partyId||date(row.occurredAt)!==input.occurredAt)fail('DAY_SOURCE_MISMATCH')
 if(entityType==='STOCKIST_ENTRY'&&row.source!=='DAILY')fail('DAY_LEGACY_UNSUPPORTED')
 if(entityType!=='STOCKIST_ENTRY'&&row.status!=='POSTED')fail('DAY_SOURCE_MISMATCH')
 if(entityType==='PAYMENT'&&row.direction!==(input.partyType==='SELLER'?'RECEIPT':'PAYMENT'))fail('DAY_SOURCE_MISMATCH')
 if(Number(seller?row.syncVersion??1:row.correctionVersion??0)!==expectedVersion||
    (row.updatedAt??row.createdAt)!==expectedUpdatedAt||
    Object.entries(expectedOriginal??{}).some(([k,v])=>String(row[k])!==v))fail('DAY_REVISION_CONFLICT')
 return row
}
async function applyChange(client:Client,service:Service,input:DayCorrectionInput,change:DayChange,row:Row,owner:string,index:number){
 const {organizationId,partyId,occurredAt}=input
 const {entityType,entityId,replacement,expectedVersion}=change
 const operationId='DAY:'+input.nativeDayOperationId+':'+index
 if(entityType==='SELLER_SALE'){
  const {sale}=await finalizeSellerEntry(client,service,{organizationId,partyId,occurredAt,saleId:entityId,
   expectedStatus:'POSTED',expectedVersion,...replacement},{owner,operationId})
  if(sale.correctionOfSaleId!==entityId||sale.periodId!==row.periodId||sale.occurredAt!==row.occurredAt||
     String(sale.ticketRatePaise)!==String(row.ticketRatePaise)||Number(sale.tdsRateBps)!==Number(row.tdsRateBps))fail('DAY_HISTORICAL_RATE_CONFLICT')
  return sale.id
 }
 const request={organizationId,entityType,entityId,operationId,reason:'Owner day correction'}
 if(entityType==='PAYMENT'&&row.bankChannel&&(replacement as DayPayment).totalAmountPaise!=='0'&&
    !BigInt((replacement as DayPayment).methodSplit.bankPaise??0))fail('DAY_BANK_CHANNEL_CONFLICT')
 if(entityType==='PAYMENT'&&(replacement as DayPayment).totalAmountPaise==='0'){
  if(await client.foundationLotterySettlement.count({where:{organizationId,paymentId:entityId}}))fail('PAYMENT_HAS_SETTLEMENTS')
  const {previewToken,effects}=await service.previewAccountingVoid(request)
  if(effects.settlements)fail('PAYMENT_HAS_SETTLEMENTS')
  if(effects.transactions!==1||effects.payments!==1||effects.stockAdjustments)fail('DAY_LINKED_TRANSACTION')
  await service.voidAccountingTransaction({...request,previewToken},owner)
 }else{
  await service.correctAccountingTransaction({...request,expectedVersion,replacement},owner)
 }
 return entityId
}

// Recheck restricted methods at every day close, including later spending after a void.
function checkBalances(books:Books){
 const days=new Map<string,bigint[]>()
 function add(row:Row,split:Row,sign:bigint){
  const day=date(row.occurredAt)
  const totals=days.get(day)??[0n,0n,0n]
  methods.slice(2).forEach((key,i)=>{totals[i]+=sign*BigInt(split[key]??0)})
  days.set(day,totals)
 }
 for(const row of books.payments)add(row,row.methodSplit??{},row.direction==='RECEIPT'?1n:-1n)
 for(const row of books.expensePayments)add(row,row,-1n)
 const balance=[0n,0n,0n]
 for(const day of [...days.keys()].sort((left,right)=>left.localeCompare(right))){
  days.get(day)?.forEach((delta,i)=>{balance[i]+=delta;if(balance[i]<0n)fail('INVALID_PAYMENT')})
 }
}

/** Called only within runLottery's outer transaction over the owner's isolated aggregate. */
export async function correctPartyDay(client:Client,service:Service,payload:Record<string,unknown>,owner:string,operationId:string){
 const input=parse(payload)
 const {organizationId,partyId,partyType,occurredAt,changes}=input
 if(!owner.trim())fail('AUTH_REQUIRED')
 const request=JSON.stringify(input)
 const where={eventType:'PARTY_DAY_CORRECTED',entityId:operationId}
 const replay=await client.foundationLotteryAuditEvent.findFirst({where})
 const result={committed:true,operationId}
 if(replay){
  if(replay.actorAdminId!==owner||replay.metadata.request!==request)fail('IDEMPOTENCY_CONFLICT')
  return result
 }
 const read=():Promise<Books>=>service.getWorkspace({organizationId},{includeHistory:false,materializeRecurringExpenses:false})
 const books=await read()
 if(!books.parties.some(p=>p.id===partyId&&p.partyType===partyType))fail('DAY_PARTY_MISMATCH')
 if(books.draftSales.some(r=>r.partyId===partyId&&date(r.occurredAt)===occurredAt))fail('DAY_DRAFT_UNSUPPORTED')
 if(books.stockistEntries.some(r=>r.partyId===partyId&&date(r.occurredAt)===occurredAt&&r.source!=='DAILY'))fail('DAY_LEGACY_UNSUPPORTED')
 const rows=changes.map(change=>target(books,input,change))
 const resultingIds=[]
 for(const [index,change] of changes.entries()){
  resultingIds.push(await applyChange(client,service,input,change,rows[index],owner,index))
 }
 if(changes.some(c=>c.entityType==='PAYMENT'))checkBalances(await read())
 await client.foundationLotteryAuditEvent.create({data:{...where,organizationId,actorAdminId:owner,entityType:'PARTY_DAY',metadata:{request,resultingIds}}})
 return result
}
