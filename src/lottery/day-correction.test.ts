// @vitest-environment node
import {expect,it} from 'vitest'
import {lotteryProjection} from '../customer-view/relay/source'
import {runLottery} from './service'
import {lotteryInput} from './protocol'
const owner='11111111-1111-4111-8111-111111111111'
const occurredAt='2026-12-20'
const common={morningReturnQuantity:'0',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionPaise:'0'}
const sale=(dispatchQuantity:string)=>({...common,dispatchQuantity})
const stock=(purchaseQuantity:string)=>({...common,purchaseQuantity})
const cash=(cashPaise:string)=>({totalAmountPaise:cashPaise,methodSplit:{cashPaise}})
type Source={id:string;syncVersion?:number;correctionVersion?:number;updatedAt:string;createdAt:string}
function change(entityType:string,row:Source,replacement:object){
 return {entityType,entityId:row.id,expectedVersion:entityType==='SELLER_SALE'?row.syncVersion??1:row.correctionVersion??0,expectedUpdatedAt:row.updatedAt??row.createdAt,replacement}
}
async function fixture(){
 let state:unknown={}
 async function run(method:string,payload:Record<string,unknown>,actor=owner){
  const response=await runLottery(state,{method,payload,operationId:String(payload.nativeDayOperationId??crypto.randomUUID())},actor,()=>new Date('2026-12-24T10:00:00Z'))
  state=JSON.parse(JSON.stringify(response.state))
  return response.result
 }
 const organizationId=(await run('createOrganization',{name:'Synthetic'})).id
 const party=async(partyType:string)=>(await run('createParty',{organizationId,partyType,name:partyType,ticketRatePaise:'1000'})).id
 const seller={organizationId,partyId:await party('SELLER'),occurredAt}
 const vendor={organizationId,partyId:await party('STOCKIST'),occurredAt}
 await run('saveDailyStockistEntry',{...vendor,...stock('200')})
 await run('recordSale',{...seller,...sale('100')})
 await run('recordPayment',{...seller,direction:'RECEIPT',...cash('50000')})
 const workspace=()=>run('getWorkspace',{organizationId})
 const w=await workspace()
 const bill=change('SELLER_SALE',w.sales[0],sale('90'))
 const zero=change('PAYMENT',w.payments[0],cash('0'))
 const input={...seller,partyType:'SELLER',nativeDayOperationId:crypto.randomUUID(),changes:[bill,zero]}
 const save=(payload:Record<string,unknown>=input,actor=owner)=>run('correctPartyDay',payload,actor)
 return {run,workspace,w,bill,zero,seller,vendor,input,save,state:()=>JSON.stringify(state)}
}
it('corrects one posted chain and cancels ₹500 once with no residual drafts',async()=>{
 const {input,save,workspace,w,state}=await fixture()
 expect(lotteryInput({method:'correctPartyDay',operationId:input.nativeDayOperationId,payload:input})).toBe(false)
 expect(await save()).toEqual({committed:true,operationId:input.nativeDayOperationId})
 const before=state()
 await save()
 expect(state()).toBe(before)
 await expect(save({...input,changes:input.changes.slice(1)})).rejects.toThrow('IDEMPOTENCY_CONFLICT')
 await expect(save(input,'other')).rejects.toThrow('IDEMPOTENCY_CONFLICT')
 const after=await workspace()
 expect(after.sales).toMatchObject([{correctionOfSaleId:w.sales[0].id,netPayablePaise:'90000'}])
 expect(after.draftSales).toEqual([])
 expect(after.payments).toEqual([])
 expect(after.summary).toMatchObject({stock:{closing:'110'},methodBalances:{cashPaise:'0'}})
 expect(after.auditEvents.length).toBeGreaterThan(w.auditEvents.length)
})

it('rejects stale, cross-party, cross-tenant, date, role, duplicate and malformed changes',async()=>{
 const {input,save,bill,zero,state,vendor,run}=await fixture()
 const other=await run('createOrganization',{name:'Other'})
 const before=state()
 for(const patch of [{partyId:vendor.partyId},{organizationId:other.id},{occurredAt:'2026-12-21'},
   {partyType:'SERVICE_STOCKIST'},{changes:[bill,bill]},{changes:[{...bill,expectedVersion:0}]},
   {changes:[bill,{...zero,expectedVersion:1}]},{changes:[{...zero,expectedUpdatedAt:'stale'}]},
   {changes:[{...zero,replacement:{...cash('0'),methodSplit:{cashPaise:'1'}}}]},
   {changes:[{...bill,replacement:{...sale('80'),ticketRatePaise:'1'}}]}]){
  await expect(save({...input,...patch})).rejects.toThrow()
  expect(state()).toBe(before)
 }
})
it('rolls back an earlier bill if the last correction fails and rejects both settlement links',async()=>{
 const {input,save,bill,zero,state,run,seller,workspace}=await fixture()
 let before=state()
 await expect(save({...input,changes:[bill,{...zero,replacement:cash('50000')}]})).rejects.toThrow('CORRECTION_NO_CHANGE')
 expect(state()).toBe(before)
 await run('recordSettlement',{organizationId:seller.organizationId,paymentId:zero.entityId,saleId:bill.entityId,amountPaise:'10000'})
 before=state()
 for(const [item,error] of [[zero,'PAYMENT_HAS_SETTLEMENTS'],[bill,'SALE_HAS_SETTLEMENTS']] as const){
  await expect(save({...input,changes:[item]})).rejects.toThrow(error)
  expect(state()).toBe(before)
 }
 expect((await workspace()).settlements).toMatchObject([{amountPaise:'10000'}])
})
it('preserves original price after profile change and blocks old drafts',async()=>{
 const {input,run,seller,save}=await fixture()
 await run('updatePartyProfile',{...seller,ticketRatePaise:'1250'})
 await save()
 const w=await run('getWorkspace',{organizationId:seller.organizationId})
 expect(w.sales).toMatchObject([{ticketRatePaise:'1000',netPayablePaise:'90000',correctionOfSaleId:input.changes[0].entityId}])
 const fresh=await run('recordSale',{...seller,...sale('10'),occurredAt:'2026-12-23'})
 expect(fresh.sale.ticketRatePaise).toBe('1250')
 await run('createDailySellerDraft',{...seller,...sale('10'),operationId:'draft',expectedVersion:0})
 await expect(save({...input,nativeDayOperationId:crypto.randomUUID(),changes:input.changes.slice(1)})).rejects.toThrow('DAY_DRAFT_UNSUPPORTED')
})
it('revises historical stockist quantity and outgoing payment at original rate, preserves later stock and rejects stale source',async()=>{
 const {input,run,vendor,seller,w,workspace,save}=await fixture()
 await run('recordPayment',{...vendor,direction:'PAYMENT',...cash('20000')})
 await run('recordSale',{...seller,occurredAt:'2026-12-22',...sale('10')})
 await run('updatePartyProfile',{...vendor,ticketRatePaise:'1250'})
 const payment=(await workspace()).payments.find((p:{partyId:string})=>p.partyId===vendor.partyId)
 const entry={...change('STOCKIST_ENTRY',w.stockistEntries[0],stock('180')),expectedOriginal:stock('200')}
 const payload={...input,...vendor,partyType:'STOCKIST',changes:[entry,change('PAYMENT',payment,cash('15000'))]}
 await expect(save({...payload,changes:[{...entry,expectedOriginal:stock('199')}]})).rejects.toThrow('DAY_REVISION_CONFLICT')
 await save(payload)
 const after=await workspace()
 expect(after.stockistEntries).toMatchObject([{unitRatePaise:'1000',netPayablePaise:'180000',correctionVersion:1}])
 expect(after.summary).toMatchObject({stock:{closing:'70'},methodBalances:{cashPaise:'35000'},outgoingPaise:'15000'})
 await expect(save({...payload,nativeDayOperationId:crypto.randomUUID()})).rejects.toThrow('DAY_REVISION_CONFLICT')
})
it('keeps equal receipts distinct across multi-bill changes and carries the corrected balance forward',async()=>{
 const {input,run,seller,bill,zero,workspace,save}=await fixture()
 await run('recordSale',{...seller,...sale('25')})
 await run('recordPayment',{...seller,direction:'RECEIPT',...cash('50000')})
 await run('recordSale',{...seller,occurredAt:'2026-12-22',...sale('5')})
 const before=await workspace()
 const second=before.sales.find((r:Source&{dispatchQuantity:number})=>r.dispatchQuantity===25)
 const payment=before.payments.find((r:Source)=>r.id!==zero.entityId)
 await save({...input,changes:[bill,change('SELLER_SALE',second,sale('20')),zero,change('PAYMENT',payment,{totalAmountPaise:'30000',methodSplit:{bankPaise:'30000'}})]})
 const after=await workspace()
 expect(after.payments).toMatchObject([{id:payment.id,totalAmountPaise:'30000',correctionVersion:1}])
 expect(after.sales).toHaveLength(3)
 const rows=lotteryProjection(after,{module:'lottery',company:seller.organizationId,party:seller.partyId,companyName:'Synthetic',partyName:'SELLER'},true).rows
 const balance=(day:string)=>rows.filter(r=>r.date<=day).reduce((sum,r)=>sum+BigInt(r.amount),0n)
 expect(balance('2026-12-20')).toBe(80000n)
 expect(balance('2026-12-22')).toBe(85000n)
 expect(rows.filter(r=>r.kind==='payment')).toHaveLength(1)
 expect(after.summary).toMatchObject({stock:{closing:'85'},outstandingPaise:'85000',methodBalances:{cashPaise:'0',bankPaise:'30000'}})
})
it('keeps original TDS and exact chain after a retroactive rule change',async()=>{
 const {input,run,seller,save}=await fixture()
 await run('updateOrganizationTdsRate',{organizationId:seller.organizationId,effectiveFrom:occurredAt,tdsRateBps:500})
 await save({...input,changes:[{...input.changes[0],replacement:{...sale('90'),commissionPaise:'1000'}}]})
 const workspace=()=>run('getWorkspace',{organizationId:seller.organizationId})
 const row=(await workspace()).sales[0]
 expect(row).toMatchObject({tdsRateBps:200,tdsPaise:'20',netPayablePaise:'89020',correctionOfSaleId:input.changes[0].entityId})
 await save({...input,nativeDayOperationId:crypto.randomUUID(),changes:[change('SELLER_SALE',row,sale('85'))]})
 expect((await workspace()).sales).toMatchObject([{correctionOfSaleId:row.id,tdsRateBps:200,netPayablePaise:'85000'}])
})
it('does not turn a legacy stock movement into a daily purchase',async()=>{
 const {input,run,vendor,workspace,save,state}=await fixture()
 const scope={...vendor,occurredAt:'2026-12-21'}
 await run('recordStockMovement',{...scope,type:'RECEIPT',quantity:'10'})
 const legacy=(await workspace()).stockistEntries.find((r:{source:string})=>r.source==='LEGACY')
 expect(legacy).toBeDefined()
 const before=state()
 await expect(save({...input,...scope,partyType:'STOCKIST',changes:[{
  ...change('STOCKIST_ENTRY',legacy,stock('20')),expectedUpdatedAt:scope.occurredAt,expectedOriginal:stock('10')
 }]})).rejects.toThrow('DAY_LEGACY_UNSUPPORTED')
 expect(state()).toBe(before)
})
it('does not cancel the funding of later PWT spending, even after a later top-up',async()=>{
 const {input,run,vendor,seller,workspace,save,state}=await fixture()
 const pwt={totalAmountPaise:'5000',methodSplit:{pwtPaise:'5000'}}
 const receipt={...seller,direction:'RECEIPT',...pwt}
 const first=await run('recordPayment',receipt)
 await run('recordPayment',{...vendor,occurredAt:'2026-12-21',direction:'PAYMENT',...pwt})
 await run('recordPayment',{...receipt,occurredAt:'2026-12-22'})
 const row=(await workspace()).payments.find((r:Source)=>r.id===first.payment.id)
 const before=state()
 await expect(save({...input,changes:[change('PAYMENT',row,cash('0'))]})).rejects.toThrow('INVALID_PAYMENT')
 expect(state()).toBe(before)
})
it('binds the action UUID to the exact envelope and refuses forged flags',async()=>{
 const {input,state}=await fixture()
 const command={method:'correctPartyDay',payload:input,operationId:crypto.randomUUID()}
 await expect(runLottery(JSON.parse(state()),command,owner)).rejects.toThrow('LOTTERY_INPUT_INVALID')
 for(const id of ['------------------------------------','x']){
  await expect(runLottery(JSON.parse(state()),{...command,operationId:id,payload:{...input,nativeDayOperationId:id}},owner)).rejects.toThrow('LOTTERY_INPUT_INVALID')
 }
 await expect(runLottery(JSON.parse(state()),{...command,operationId:input.nativeDayOperationId,payload:{...input,owner}},owner)).rejects.toThrow('DAY_CORRECTION_INVALID')
})

it('supports the existing service-stockist daily writer without relaxing exact party-type scope',async()=>{
 const {run,seller,workspace,save,state}=await fixture()
 const organizationId=seller.organizationId
 const party=await run('createParty',{organizationId,name:'Service supplier',partyType:'SERVICE_STOCKIST',ticketRatePaise:'1000'})
 const scope={organizationId,partyId:party.id,occurredAt}
 await run('saveDailyStockistEntry',{...scope,...stock('15')})
 const w=await workspace()
 const row=w.stockistEntries.find((entry:{partyId:string})=>entry.partyId===party.id)
 const patch={...change('STOCKIST_ENTRY',row,stock('10')),expectedOriginal:stock('15')}
 const payload={...scope,partyType:'SERVICE_STOCKIST',nativeDayOperationId:crypto.randomUUID(),changes:[patch]}
 const before=state()
 await expect(save({...payload,partyType:'STOCKIST'})).rejects.toThrow('DAY_PARTY_MISMATCH')
 expect(state()).toBe(before)
 await expect(save(payload)).resolves.toEqual({committed:true,operationId:payload.nativeDayOperationId})
 const after=await workspace()
 expect(after.stockistEntries.find((entry:{partyId:string})=>entry.partyId===party.id)).toMatchObject({purchaseQuantity:'10',unitRatePaise:'1000',netPayablePaise:'10000',correctionVersion:1})
})
