import { extendedOracles } from './extended-oracles'
import { amountFromRate, rateFromAmount } from '../billing/amounts'
import { ledgerRows } from '../accounting/ledger-model'
import type { Report, Voucher } from '../accounting/model'
import { khataProjection,lotteryProjection } from '../customer-view/relay/source'
import { emptyPartyDetails } from '../demo/master-model'
import { billTotal, inventoryCommand } from '../inventory/model'
import { itemInput,partyInput } from '../master-input'
import { post,summarizeDailyIncome,type Entry } from '../daily-ledger/journal'
import { assertBusinessReferences,businessHistory,businessPartyBalance } from '../daily-ledger/business-accounts'
import { ledgerWorkbook } from '../accounting/ledger-export'
import { unzipSync,strFromU8 } from 'fflate'
import { exerciseSyntheticReconnect,type SyntheticCheck } from './relay-synthetic'
import { runLottery } from '../lottery/service'

const company='11111111-1111-4111-8111-111111111111',party='22222222-2222-4222-8222-222222222222',other='33333333-3333-4333-8333-333333333333'
const earlier='2026-10-29',day='2026-10-30'
const eq=(field:string,expected:unknown,actual:unknown):SyntheticCheck=>({field,expected:String(expected),actual:String(actual)})
const rejected=(work:()=>unknown,code:string)=>{
  try{work();return 'ACCEPTED'}catch(error){return error instanceof Error&&error.message===code?'REJECTED':'UNEXPECTED_ERROR'}
}
const uid=(n:number)=>'44444444-4444-4444-8444-'+String(n).padStart(12,'0')
const header=(n:number,date=day)=>({version:1 as const,id:uid(n),date,note:'OQE fixture'})
// Deterministic integer oracle; expected values never call the product calculator.
export function oracleSamples(seed:number,count=8){
 let x=(seed+1)>>>0
 return Array.from({length:count},()=>{x=(Math.imul(x,1664525)+1013904223)>>>0;return 1+x%10000})
}
const decimal=(n:number,places:number)=>String(Math.floor(n/10**places))+'.'+String(n%10**places).padStart(places,'0')
function pricing(seed:number){
 const checks:SyntheticCheck[]=[]
 for(const q of oracleSamples(seed)){
  const price=101+(q%887), product=BigInt(q)*BigInt(price)
  const expected=product/1000n+(product%1000n>=500n?1n:0n)
  if(expected===0n)continue
  const amount=amountFromRate(decimal(q,3),decimal(price,2))
  checks.push(eq('fractional quantity '+q,expected,amount))
 }
 checks.push(eq('half-paise rounds up','1',amountFromRate('0.5','0.01')),
  eq('zero rejected','REJECTED',rejected(()=>amountFromRate('0','1'),'POSITIVE_REQUIRED')),
  eq('excess precision rejected','REJECTED',rejected(()=>amountFromRate('1.0000001','1'),'INVALID_DECIMAL')),
  eq('localized invoice rate roundtrip','10001',amountFromRate('3',rateFromAmount('3','100.01'))))
 return checks
}
function ledgerFixture(seed:number){
 const n=BigInt(oracleSamples(seed)[0]),billed=100000n+n,partial=15000n+n,advance=1000n+n
 const common={party_id:party,party_name:'Synthetic party',note:'Fixture',reversed:false,reference:'REF',reverses_id:null}
 const sale:Voucher={...common,id:uid(1),kind:'sale',effective_date:day,amount_minor:String(billed),debit_account:'receivable',credit_account:'sales'}
 const receipt:Voucher={...common,id:uid(2),kind:'receipt',effective_date:day,amount_minor:String(partial),debit_account:'cash',credit_account:'receivable',bill_id:sale.id}
 const old:Voucher={...common,id:uid(3),kind:'receipt',effective_date:earlier,amount_minor:String(advance),debit_account:'cash',credit_account:'receivable'}
 const correction:Voucher={...common,id:uid(4),kind:'reversal',effective_date:day,amount_minor:String(advance),debit_account:'receivable',credit_account:'cash',reverses_id:old.id}
 const entries=[sale,receipt,old,correction]
 const selected={...emptyPartyDetails,id:party,company,name:'Synthetic party',kind:'customer' as const,receivable:String(billed-partial),payable:'0'}
 const report:Report={entries,parties:[selected],balances:{},ledger_balances:{},count:entries.length,as_of:day}
 return {sale,receipt,old,correction,report,selected,billed,partial,expected:billed-partial}
}
function khata(seed:number){
 const f=ledgerFixture(seed),report=ledgerRows(f.report,earlier)
 const dataset=khataProjection({companies:[{id:company,name:'Synthetic'}],parties:[f.selected],entries:[
  ...f.report.entries.map(v=>({...v,company})),{...f.sale,id:uid(9),company,party_id:other},
 ],expenses:[]},{module:'khata',company,party,companyName:'Synthetic',partyName:'Synthetic party'})
 return [eq('billed paise',f.billed,report.bills),eq('paid paise',f.partial,report.payments),
  eq('backdated reversal balance',f.expected,report.closing),eq('merged active bill',1,report.rows.length),
  eq('Customer View signed sum excluding foreign party',f.expected,dataset.rows.reduce((n,row)=>n+BigInt(row.amount),0n))]
}
function inventory(seed:number){
 const n=oracleSamples(seed)[1]+1000
 const line={item:party,warehouse:company,to:null,quantity:String(n*1000),rate:'123'}
 const expected=BigInt(n*123)/1000n+(BigInt(n*123)%1000n>=500n?1n:0n)
 const transfer={id:uid(1),company,kind:'transfer',date:day,code:'',name:'',unit:'',party:null,reference:'',note:'Fixture',lines:[{...line,rate:'0',to:other}]}
 return [eq('inventory fractional bill total',expected,billTotal([line])),
  eq('valid transfer',true,!!inventoryCommand(transfer)),
  eq('same warehouse rejected',true,inventoryCommand({...transfer,lines:[{...transfer.lines[0],to:company}]})===null),
  eq('negative quantity rejected',true,inventoryCommand({...transfer,lines:[{...transfer.lines[0],quantity:'-1'}]})===null)]
}
function daily(seed:number){
 const n=oracleSamples(seed)[2],opening=100000+n,income=30000+n,expense=4000+n,transfer=5000+n
 const records=[post({...header(11,earlier),kind:'opening',wallet:'cash',amountMinor:String(opening)}),
  post({...header(12),kind:'income',wallet:'cash',amountMinor:String(income)}),
  post({...header(13),kind:'expense',wallet:'cash',amountMinor:String(expense)}),
  post({...header(14),kind:'transfer',from:'cash',to:'bank',amountMinor:String(transfer)})]
 const actual=summarizeDailyIncome(records,day)
 return [eq('cash',opening+income-expense-transfer,actual.balance.cash),eq('bank',transfer,actual.balance.bank),
  eq('income excludes opening and transfer',income,actual.day.income),eq('expense excludes transfer',expense,actual.day.expense),
  eq('double entry sum','0',records.flatMap(e=>e.postings).reduce((n,p)=>n+BigInt(p.delta),0n))]
}
function sba(seed:number){
 const amount=2000+oracleSamples(seed)[3],pay=300+seed%100
 const partyCommand={...header(30),kind:'businessParty' as const,name:'Synthetic business'}
 const receiveCat={...header(31),kind:'businessCategory' as const,name:'Receive',direction:'receive' as const}
 const payCat={...header(32),kind:'businessCategory' as const,name:'Pay',direction:'payment' as const}
 const entries:Entry[]=[post(partyCommand),post(receiveCat),post(payCat)]
 const receive={...header(33,earlier),kind:'businessCash' as const,direction:'receive' as const,amountMinor:String(amount),partyId:partyCommand.id,categoryId:receiveCat.id}
 const payment={...header(34),kind:'businessCash' as const,direction:'payment' as const,amountMinor:String(pay),partyId:partyCommand.id,categoryId:payCat.id}
 assertBusinessReferences(receive,entries);entries.push(post(receive));assertBusinessReferences(payment,entries);entries.push(post(payment))
 const rows=businessHistory(entries)
 return [eq('SBA prior-date balance',amount,businessPartyBalance(rows,partyCommand.id,earlier)),
  eq('SBA current settlement',amount-pay,businessPartyBalance(rows,partyCommand.id,day)),
  eq('wrong direction category rejected','REJECTED',rejected(()=>assertBusinessReferences({...payment,categoryId:receiveCat.id},entries),'DAILY_REFERENCE_INVALID')),
  eq('duplicate party rejected','REJECTED',rejected(()=>assertBusinessReferences({...partyCommand,id:uid(35)},entries),'DAILY_BUSINESS_DUPLICATE'))]
}
function masters(){
 const item={id:uid(1),company,name:'Synthetic',code:'SKU-1',unit:'pc',default_rate:'10001'}
 const p={...emptyPartyDetails,id:party,company,name:'Synthetic party',kind:'customer',receivable:'0',payable:'0'}
 return [eq('valid item',true,itemInput(item)),eq('invalid owner rejected',false,itemInput({...item,company:'not-uuid'})),
  eq('negative rate rejected',false,itemInput({...item,default_rate:'-1'})),eq('valid party',true,partyInput(p)),
  eq('invalid credit days rejected',false,partyInput({...p,credit_days:3651}))]
}
function documentOracle(seed:number){
 const f=ledgerFixture(seed),ledger=ledgerRows(f.report,earlier)
 const workbook=ledgerWorkbook({name:'Synthetic & Co',from:earlier,to:day,headings:['Bill','Payment','Balance'],
  rows:ledger.rows.map(row=>[String(row.bill),String(row.paid),String(row.balance)]),totals:['Total',String(f.partial),String(f.expected)]})
 const sheet=unzipSync(workbook)['xl/worksheets/sheet1.xml']
 const xml=sheet?strFromU8(sheet):''
 return [eq('xlsx actual bytes not empty',true,workbook.byteLength>0),eq('independent expected closing in workbook',true,xml.includes('>'+f.expected+'<')),
  eq('independent expected receipts in workbook',true,xml.includes('>'+f.partial+'<')),eq('XML escapes heading',true,xml.includes('Synthetic &amp; Co'))]
}
async function lottery(seed:number,signal?:AbortSignal){
 const actor='11111111-1111-7111-8111-111111111112',clock=()=>new Date(day+'T10:00:00Z')
 let state:unknown={},counter=0
 const apply=async(method:string,payload:Record<string,unknown>,operationId=uid(++counter))=>{
  signal?.throwIfAborted()
  const outcome=await runLottery(state,{method,payload,operationId},actor,clock)
  state=outcome.state
  return outcome.result
 }
 const {id:organizationId}=await apply('createOrganization',{name:'Oracle test'})
 const stockist=await apply('createParty',{organizationId,name:'Fixture stockist',partyType:'STOCKIST',ticketRatePaise:'900'})
 const rate=1000+oracleSamples(seed)[4]%200
 const seller=await apply('createParty',{organizationId,name:'Fixture seller',partyType:'SELLER',ticketRatePaise:String(rate)})
 await apply('saveDailyStockistEntry',{organizationId,partyId:stockist.id,occurredAt:day,purchaseQuantity:'50',commissionPaise:'0'})
 const bill={organizationId,partyId:seller.id,occurredAt:day,dispatchQuantity:'25',morningReturnQuantity:'3',dayReturnQuantity:'2',eveningReturnQuantity:'1',commissionPaise:'500',expectedStatus:'NEW',expectedVersion:0}
 const cash=1000+seed%500,pwt=300,bank=100,paid=cash+pwt+bank
 const receipt={totalAmountPaise:String(paid),methodSplit:{cashPaise:String(cash),pwtPaise:String(pwt),bankPaise:String(bank)}}
 const payload={bill,receipt},operation=uid(100)
 await apply('saveDailySellerWithReceipt',payload,operation)
 const postedState=JSON.stringify(state)
 let duplicate='ACCEPTED'
 try{await apply('saveDailySellerWithReceipt',payload,operation)}catch(error){if(signal?.aborted){signal.throwIfAborted()}
 duplicate=error instanceof Error&&error.message==='SELLER_FINAL_CONFLICT'?'SELLER_FINAL_CONFLICT':'UNEXPECTED_ERROR'}
 const duplicateUnchanged=postedState===JSON.stringify(state)
 // Exercise the actual JSON serialization boundary, not an in-memory clone.
 const serializedState=JSON.stringify(state)
 state=JSON.parse(serializedState)
 const book=await apply('getWorkspace',{organizationId})
 const gross=19*rate,tds=10,net=gross-500+tds
 const projection=lotteryProjection(book,{module:'lottery',company:organizationId,party:seller.id,companyName:'Oracle test',partyName:'Fixture seller'},true)
 return [eq('duplicate combined save rejected','SELLER_FINAL_CONFLICT',duplicate),eq('duplicate leaves snapshot unchanged',true,duplicateUnchanged),eq('posted sale once',1,book.sales.length),eq('receipt once',1,book.payments.length),
  eq('net ticket gross',gross,book.sales[0]?.grossSalesPaise),eq('commission',500,book.sales[0]?.commissionPaise),
  eq('TDS',tds,book.sales[0]?.tdsPaise),eq('net payable',net,book.sales[0]?.netPayablePaise),
  eq('cash PWD bank split total',paid,book.payments[0]?.totalAmountPaise),
  eq('customer independent closing',net-paid,projection.rows.reduce((n,row)=>n+BigInt(row.amount),0n)),
  ...await exerciseSyntheticReconnect(projection,signal,String(net-paid))]
}
const legacyRegistry=[
 {id:'KH-AND-OQE-ORACLE-KHATA-01',feature:'BUS-01',expected:'Backdated reversal, merged receipt, independent balance and scoped customer projection',execute:khata},
 {id:'KH-AND-OQE-ORACLE-PRICE-01',feature:'BUS-02',expected:'Seeded integer paise amounts and decimal boundary',execute:pricing},
 {id:'KH-AND-OQE-ORACLE-STOCK-01',feature:'STOCK-01',expected:'Independent fractional inventory bill and transfer validation',execute:inventory},
 {id:'KH-AND-OQE-ORACLE-DAILY-01',feature:'DL-01',expected:'Daily wallet, opening, transfer, expense and double-entry totals',execute:daily},
 {id:'KH-AND-OQE-ORACLE-SBA-01',feature:'SBA-01',expected:'Business cash settlement by date and reference rejection',execute:sba},
 {id:'KH-AND-OQE-ORACLE-MASTERS-01',feature:'BUS-02',expected:'Master input security and amount boundaries (not persistence)',execute:masters},
 {id:'KH-AND-OQE-ORACLE-DOC-01',feature:'DOC-01',expected:'Real XLSX bytes reconcile expected values; no physical PDF claim',execute:documentOracle},
 {id:'KH-AND-OQE-ORACLE-LOTTERY-01',feature:'LOT-01',expected:'Canonical Lottery service, independent ticket commission/TDS, PWD split, idempotent reconnect',execute:lottery},
] as const
const registry=[...legacyRegistry,...extendedOracles] as const
export const advancedOracleCatalogue=registry.map(({id,feature,expected})=>({id,feature,expected}))
export async function runAdvancedOracle(seed:number,signal?:AbortSignal,version:1|2=2){
 const results=[]
 for(const row of version===1?legacyRegistry:registry){
  if(signal?.aborted){results.push({id:row.id,verdict:'NOT_RUN' as const,checks:[] as SyntheticCheck[],scope:'SYNTHETIC_PRODUCT_ORACLE'});continue}
  const start=performance.now()
  let checks: SyntheticCheck[]=[]
  try{checks=await row.execute(seed,signal)}catch{checks=[eq('fixture execution','completed','unexpected error')]}
  let verdict: 'NOT_RUN'|'PASS'|'FAIL'='FAIL'
  if(signal?.aborted)verdict='NOT_RUN'
  else if(checks.length>0&&checks.every(c=>c.actual===c.expected))verdict='PASS'
  results.push({id:row.id,verdict,
    checks,scope:'SYNTHETIC_PRODUCT_ORACLE',durationMs:Math.round(performance.now()-start)})
 }
 return results
}
