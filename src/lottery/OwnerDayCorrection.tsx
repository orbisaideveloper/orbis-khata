import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { inLanguage } from '../localize'
import type {Language} from '../i18n'
import { useRecordDialog } from '../accounting/use-record-dialog'
import { useLotteryLanguage } from './language'
import { accountingBusinessDate } from '../../vendor/foundation-lottery/src/admin/models/lotteryAccountingBusinessDate'
import { formatPaise, rupeesToPaise } from '../../vendor/foundation-lottery/src/admin/models/lotteryAccountingMoney'
import type { LotteryParty, LotteryWorkspace } from '../../vendor/foundation-lottery/src/admin/models/lotteryAccountingTypes'
import {
  HistoricalSellerGrid, sellerHistoricalRow, sellerHistoricalCalculation, type DailySellerRow,
} from '../../vendor/foundation-lottery/src/admin/dashboard/sections/DailySellerEntry'
import {
  HistoricalStockistGrid, stockistHistoricalRow, stockistHistoricalCalculation, type StockistRow,
} from '../../vendor/foundation-lottery/src/admin/dashboard/sections/DailyStockistEntry'

type Seller = LotteryWorkspace['sales'][number]
type Stockist = LotteryWorkspace['stockistEntries'][number]
type Payment = LotteryWorkspace['payments'][number]
const methods = [['cashPaise','Cash'],['bankPaise','Bank'],['pwtPaise','PWD'],['upiPaise','UPI'],['chequePaise','Cheque']] as const
type Amounts = Record<(typeof methods)[number][0],string>
type Item = {kind:'SELLER_SALE'; source:Seller; row:DailySellerRow} |
  {kind:'STOCKIST_ENTRY';source:Stockist;row:StockistRow} |
  {kind:'PAYMENT';source:Payment;row:Amounts}
import type {DayBill, DayPayment, DayChange, DayCorrectionInput} from "./day-correction"
type DayCorrectionChange = DayChange
export type OwnerDayCorrectionRequest = DayCorrectionInput
type Props = Readonly<{
  workspace:LotteryWorkspace;party:LotteryParty;date:string;
  save:(payload:OwnerDayCorrectionRequest)=>Promise<unknown>;
  refresh:()=>Promise<boolean>;onBack:()=>void;
  dayBalancePaise:bigint;
}>
const inputClass='w-full rounded-lg border border-emerald-100 bg-white px-2 py-2 text-[11px] text-slate-800 outline-hidden focus:border-emerald-500'
const buttonClass='min-h-10 rounded-xl border border-emerald-200 px-4 py-2 text-xs font-bold'
function moneyInput(paise:string) {
  const n=BigInt(paise);return (n/100n).toString()+'.'+(n%100n).toString().padStart(2,'0')
}
function selectedItems(workspace:LotteryWorkspace,party:LotteryParty,date:string):Item[] {
  const matches=(row:{partyId:string;occurredAt:string})=>row.partyId===party.id&&accountingBusinessDate(row.occurredAt)===date
  const stockist=party.partyType!=='SELLER'
  return [
    ...(!stockist?workspace.sales.filter(matches).map(source=>({kind:'SELLER_SALE' as const,source,row:sellerHistoricalRow(source)})):[]),
    ...(stockist?workspace.stockistEntries.filter(matches).map(source=>({kind:'STOCKIST_ENTRY' as const,source,row:stockistHistoricalRow(source)})):[]),
    ...workspace.payments.filter(row=>matches(row)&&row.direction===(stockist?'PAYMENT':'RECEIPT')).map(source=>({
      kind:'PAYMENT' as const,source,row:Object.fromEntries(methods.map(([key])=>[key,moneyInput(source.methodSplit[key]||'0')])) as Amounts,
    })),
  ]
}
function correctionVersion(source:Stockist|Payment) {
  const version=source.correctionVersion??0
  return typeof version==='number'&&Number.isSafeInteger(version)&&version>=0?version:0
}
function itemReplacement(item:Item):DayBill|DayPayment {
  if(item.kind==='PAYMENT'){
    const methodSplit=Object.fromEntries(methods.map(([key])=>{
      const amount=rupeesToPaise(item.row[key])
      if(amount===null){
        throw new Error('INVALID_PAYMENT')
      }
      return [key,amount]
    }))
    const totalAmountPaise=Object.values(methodSplit).reduce((sum,value)=>sum+BigInt(value??'0'),0n).toString()
    return {methodSplit,totalAmountPaise}
  }
  const quantity=item.kind==='SELLER_SALE'?item.row.dispatchQuantity:item.row.purchaseQuantity
  const fields={morningReturnQuantity:item.row.morningReturnQuantity,dayReturnQuantity:item.row.dayReturnQuantity,eveningReturnQuantity:item.row.eveningReturnQuantity}
  if([quantity,...Object.values(fields)].some(value=>!/^\d+$/u.test(value)))throw new Error('INVALID_QUANTITY')
  const commissionPaise=rupeesToPaise(item.row.commissionRupees)
  if(commissionPaise===null)throw new Error('INVALID_COMMISSION')
  return {morningReturnQuantity:BigInt(fields.morningReturnQuantity).toString(),dayReturnQuantity:BigInt(fields.dayReturnQuantity).toString(),eveningReturnQuantity:BigInt(fields.eveningReturnQuantity).toString(),[item.kind==='SELLER_SALE'?'dispatchQuantity':'purchaseQuantity']:BigInt(quantity).toString(),commissionPaise}
}
function sourceUpdatedAt(source:Item["source"]) {
  const value=source.updatedAt??source.createdAt
  return typeof value==="string"&&value.length>0?value:undefined
}
function changeSet(initial:Item[],items:Item[]):DayCorrectionChange[]{
  return items.flatMap((item,index)=>{
    const replacement=itemReplacement(item)
    if(JSON.stringify(replacement)===JSON.stringify(itemReplacement(initial[index])))return []
    if(item.kind==='STOCKIST_ENTRY'&&item.source.source!=='DAILY')throw new Error('LEGACY_STOCKIST_READ_ONLY')
    const expectedUpdatedAt=sourceUpdatedAt(item.source)
    if(!expectedUpdatedAt)throw new Error("DAY_CORRECTION_VERSION_UNAVAILABLE")
    return [{entityType:item.kind,entityId:item.source.id,expectedUpdatedAt,
      expectedVersion:item.kind==='SELLER_SALE'?item.source.syncVersion??1:correctionVersion(item.source),
      ...(item.kind==="STOCKIST_ENTRY"?{expectedOriginal:itemReplacement(initial[index]) as DayBill}:{}),replacement}]
  })
}
function balancePreview(items:Item[],party:LotteryParty,closing:bigint) {
  try {
    return items.reduce((balance,item)=>{
      if(item.kind==='PAYMENT')return balance+BigInt(item.source.totalAmountPaise)-BigInt((itemReplacement(item) as DayPayment).totalAmountPaise)
      if(item.kind==='SELLER_SALE'){
        const value=sellerHistoricalCalculation(item.source,party,item.row)
        if(value.hasInvalidReturn||value.hasInvalidCommission||value.commissionPaise>value.grossAmountPaise)throw new Error("INVALID_BILL")
        return balance+value.partyPayablePaise-BigInt(item.source.netPayablePaise)
      }
      const value=stockistHistoricalCalculation(item.source,party,item.row)
      if(value.invalidCommission)throw new Error("INVALID_BILL")
      return balance+value.payable-BigInt(item.source.netPayablePaise)
    },closing)
  }catch{return undefined}
}
function updatedItem<T extends Item>(item:T,field:string,value:string):T {
  return {...item,row:{...item.row,[field]:value}}
}
const rejectedCodes=new Set(['DAY_CORRECTION_INVALID','PAYMENT_SPLIT_MISMATCH','DAY_SOURCE_MISMATCH','DAY_LEGACY_UNSUPPORTED','DAY_REVISION_CONFLICT','DAY_PARTY_MISMATCH','DAY_DRAFT_UNSUPPORTED','DAY_HISTORICAL_RATE_CONFLICT','SALE_HAS_SETTLEMENTS','PAYMENT_HAS_SETTLEMENTS','INVALID_PAYMENT','CORRECTION_NO_CHANGE','DAY_LINKED_TRANSACTION','DAY_BANK_CHANNEL_CONFLICT','CORRECTION_CONFLICT','CORRECTION_SOURCE_NOT_FOUND','TRANSACTION_ALREADY_VOIDED','SELLER_FINAL_CONFLICT','SELLER_FINAL_COMMISSION_INVALID'])
function errorCode(error:unknown){
  if(error instanceof Error&&"code" in error&&typeof error.code==="string")return error.code
  return error instanceof Error?error.message:''
}
function rejectionDetail(code:string,language:Language) {
  if(code==='SALE_HAS_SETTLEMENTS'||code==='PAYMENT_HAS_SETTLEMENTS')return inLanguage(language,'আগের সমন্বয় করা পেমেন্ট আছে। নিরাপদ সংশোধন প্রয়োজন।','पहले से समायोजित भुगतान है। सुरक्षित सुधार आवश्यक है।','This record has linked settlements. It needs a separate safe correction.')
  if(code==='DAY_REVISION_CONFLICT'||code==='CORRECTION_CONFLICT'||code==='SELLER_FINAL_CONFLICT')return inLanguage(language,'অন্য পরিবর্তন হয়েছে। স্টেটমেন্ট আবার খুলুন।','अन्य बदलाव हुआ है। विवरण फिर खोलें।','A newer revision exists. Reopen the statement.')
  return code
}
function newRequest(workspace:LotteryWorkspace,party:LotteryParty,date:string,initial:Item[],items:Item[]):OwnerDayCorrectionRequest|undefined{
  const changes=changeSet(initial,items)
  if(changes.length===0)return
  if(party.partyType!=='SELLER'&&party.partyType!=='STOCKIST'&&party.partyType!=='SERVICE_STOCKIST')throw new Error('DAY_PARTY_MISMATCH')
  return {organizationId:workspace.organization.id,partyId:party.id,partyType:party.partyType,occurredAt:date,changes,nativeDayOperationId:crypto.randomUUID()}
}
function confirmedAck(ack:unknown,operationId:string){
  return Boolean(ack&&typeof ack==='object'&&'committed' in ack&&ack.committed===true&&'operationId' in ack&&ack.operationId===operationId)
}
function PaymentGrid({item,readOnly,change,organization}:Readonly<{item:Extract<Item,{kind:'PAYMENT'}>;readOnly:boolean;change:(field:string,value:string)=>void;organization:LotteryWorkspace["organization"]}>){
  const language=useLotteryLanguage()
  const total=methods.reduce((sum,[key])=>sum+BigInt(rupeesToPaise(item.row[key])??'0'),0n)
  const displayed=methods.filter(([key])=>key!=="upiPaise"&&key!=="chequePaise"||BigInt(item.source.methodSplit[key]||"0")>0n||(key==="upiPaise"?organization.paymentOptions?.upi:organization.paymentOptions?.cheque))
  return <fieldset disabled={readOnly} className="rounded-[22px] border border-emerald-100 bg-white p-4">
    <legend className="font-bold">{inLanguage(language,'পেমেন্ট','भुगतान','Payment')} · {item.source.reference}</legend>
    {item.source.bankChannel&&<p className="text-xs">{item.source.bankChannel}</p>}
    <div className="grid grid-cols-2 gap-2">
      {displayed.map(([key,label])=><label key={key} className="text-xs">{label} (₹)
        <input className={inputClass} aria-label={item.source.reference+' '+label} inputMode="decimal" value={item.row[key]}
          onFocus={event=>event.currentTarget.select()} onChange={event=>change(key,event.target.value)}/>
      </label>)}
    </div>
    <p className="mt-2 text-xs font-bold">{inLanguage(language,'মোট','कुल','Total')}: {formatPaise(total)}</p>
    {!readOnly&&total===0n&&BigInt(item.source.totalAmountPaise)>0n&&<p className="text-xs text-amber-800">{inLanguage(language,'শূন্য সেভ করলে এই পেমেন্ট বাতিল হবে; পুরোনো রেকর্ড অডিটে থাকবে।','शून्य सहेजने से यह भुगतान रद्द होगा; पुराना रिकॉर्ड ऑडिट में रहेगा।','Saving zero cancels this payment; the original remains in the audit history.')}</p>}
  </fieldset>
}
export function OwnerDayCorrection({workspace,party,date,save,refresh,onBack,dayBalancePaise}:Props){
  const language=useLotteryLanguage()
  const t=(bn:string,hi:string,en:string)=>inLanguage(language,bn,hi,en)
  const currentItems=useMemo(()=>selectedItems(workspace,party,date),[workspace,party,date])
  const [initial,setInitial]=useState(currentItems)
  const [items,setItems]=useState(initial)
  const [editing,setEditing]=useState(false)
  const [busy,setBusy]=useState(false)
  const locked=useRef(false)
  const pending=useRef<OwnerDayCorrectionRequest|undefined>(undefined)
  const [uncertain,setUncertain]=useState(false)
  const [message,setMessage]=useState('')
  const [readbackPending,setReadbackPending]=useState(false)
  const dirty=editing&&JSON.stringify(items.map(item=>item.row))!==JSON.stringify(initial.map(item=>item.row))
  const back=useCallback(()=>{
    if(locked.current)return
    if((dirty||uncertain)&&!window.confirm(inLanguage(language,'সেভ হয়নি। পরিবর্তন বাদ দিয়ে ফিরবেন?','सहेजा नहीं गया। बदलाव छोड़कर लौटें?','Changes are not confirmed. Leave without saving?')))return
    onBack()
  },[dirty,uncertain,language,onBack])
  const dialog=useRecordDialog(back)
  useEffect(()=>{
    if(!dirty&&!uncertain)return
    const warn=(event:BeforeUnloadEvent)=>event.preventDefault()
    window.addEventListener('beforeunload',warn)
    return()=>window.removeEventListener('beforeunload',warn)
  },[dirty,uncertain])
  function startEditing(){
    setInitial(currentItems);setItems(currentItems);setMessage('');setEditing(true)
  }
  function change(index:number,field:string,value:string){
    if(locked.current||!editing||uncertain)return
    setItems(current=>current.map((item,i)=>i===index?updatedItem(item,field,value):item))
  }
  async function saveChanges(){
    if(locked.current)return
    let request=pending.current
    if(!request){
      try{
        request=newRequest(workspace,party,date,initial,items)
        if(!request){setEditing(false);setMessage('');return}
      }catch(error){setMessage(error instanceof Error?error.message:'INVALID_DAY_CORRECTION');return}
      pending.current=request
    }
    locked.current=true;setBusy(true);setMessage('')
    try{
      const ack=await save(request)
      if(!confirmedAck(ack,request.nativeDayOperationId))throw new Error("DAY_CORRECTION_ACK_INVALID")
      pending.current=undefined;setUncertain(false);setEditing(false)
      setReadbackPending(true)
      const refreshed=await refresh().catch(()=>false)
      setReadbackPending(!refreshed)
      setMessage(refreshed?t('সংশোধন সেভ হয়েছে','सुधार सहेजा गया','Correction saved'):t('সেভ হয়েছে, স্টেটমেন্ট আবার লোড করুন','सहेजा गया, विवरण फिर खोलें','Saved; reopen statement to refresh'))
    }catch(error){
      const code=errorCode(error)
      if(rejectedCodes.has(code)){
        pending.current=undefined;setUncertain(false)
        setMessage(t('সেভ হয়নি। হিসাব অপরিবর্তিত।','सहेजा नहीं गया। हिसाब अपरिवर्तित।','Not saved. Accounts unchanged.')+' '+rejectionDetail(code,language))
      }else{
        setUncertain(true)
        setMessage(t('সেভ নিশ্চিত নয়। একই পরিবর্তন আবার চেষ্টা করুন।','सहेजना पुष्ट नहीं। वही बदलाव फिर प्रयास करें।','Save not confirmed. Retry the same changes.')+' '+code)
      }
    }finally{locked.current=false;setBusy(false)}
  }
  const displayedItems=editing?items:currentItems
  const scopeBlocked=workspace.draftSales.some(row=>row.partyId===party.id&&accountingBusinessDate(row.occurredAt)===date)||
    displayedItems.some(item=>item.kind==='STOCKIST_ENTRY'&&item.source.source!=='DAILY')
  const linked=(item:Item)=>(workspace.settlements??[]).some(row=>item.kind==='PAYMENT'?row.paymentId===item.source.id:item.kind==='SELLER_SALE'&&row.saleId===item.source.id)
  const canEdit=(item:Item)=>!scopeBlocked&&Boolean(sourceUpdatedAt(item.source))&&!linked(item)
  const editable=displayedItems.some(canEdit)
  const readOnly=!editing||busy||uncertain
  let preview:bigint|undefined
  if(!readbackPending){
    preview=editing?balancePreview(items,party,dayBalancePaise):dayBalancePaise
  }
  return <dialog ref={dialog} onCancel={event=>{event.preventDefault();back()}}
    className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none overflow-auto bg-white p-3 text-slate-900"
    aria-label={t('দিনের হিসাব','दिन का हिसाब','Owner day entry')}>
    <main className="mx-auto max-w-3xl space-y-3">
      <header><h2 className="text-lg font-bold">{party.name}</h2><p className="text-sm">{date}</p></header>
      {displayedItems.map((item,index)=>{
        const update=(field:string,value:string)=>change(index,field,value)
        if(item.kind==='SELLER_SALE')return <HistoricalSellerGrid key={item.source.id} sale={item.source} party={party} row={item.row} onChange={update} readOnly={readOnly||!canEdit(item)}/>
        if(item.kind==='STOCKIST_ENTRY')return <HistoricalStockistGrid key={item.source.id} entry={item.source} party={party} row={item.row} onChange={update} readOnly={readOnly||!canEdit(item)}/>
        return <PaymentGrid key={item.source.id} item={item} organization={workspace.organization} readOnly={readOnly||!canEdit(item)} change={update}/>
      })}
      {scopeBlocked&&<output className="block text-xs text-amber-800">{t('পুরোনো অসম্পূর্ণ বা Legacy এন্ট্রি আছে। আগে নিরাপদ Recovery করুন।','पुरानी अधूरी या Legacy प्रविष्टि है। पहले सुरक्षित Recovery करें।','This date has an old draft or legacy entry. Review recovery before correction.')}</output>}
      {displayedItems.some(linked)&&<output className="block text-xs text-amber-800">{t('আগে সমন্বয় করা বিল বা পেমেন্ট এখানে শুধুমাত্র দেখা যাবে।','पहले से समायोजित बिल या भुगतान यहाँ केवल दिखेंगे।','Settlement-linked bills and payments are read-only here.')}</output>}
      {!displayedItems.length&&<p>{t('এই দিনে কোনো সেভ করা এন্ট্রি নেই','इस दिन कोई सहेजी गई प्रविष्टि नहीं','No saved entries on this date')}</p>}
      {preview!==undefined&&<p className="font-bold text-sm">{editing?t('প্রস্তাবিত ব্যালেন্স (সেভ হয়নি)','प्रस्तावित शेष (सहेजा नहीं)','Preview balance (not saved)'):t('দিনের শেষ ব্যালেন্স','दिन का अंतिम शेष','Closing balance')}: {formatPaise(preview)}</p>}
      {message&&<p role={editing?'alert':'status'} className="text-sm">{message}</p>}
      <div className="flex justify-end gap-2">
        <button className={buttonClass} type="button" disabled={busy} onClick={back}>{t('ফিরুন','वापस','Back')}</button>
        {editing?<button className={buttonClass+' bg-emerald-700 text-white'} type="button" disabled={busy} onClick={()=>void saveChanges()}>{t('সেভ','सहेजें','Save')}</button>:
          <button className={buttonClass+' bg-emerald-700 text-white'} type="button" disabled={!editable||readbackPending||busy} onClick={startEditing}>{t('এডিট','सुधारें','Edit')}</button>}
      </div>
    </main>
  </dialog>
}
