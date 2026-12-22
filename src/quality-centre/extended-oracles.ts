import {post,summarize} from '../daily-ledger/journal'
import {budgets} from '../daily-ledger/budget'
import {recurringDueDate} from '../daily-ledger/calendar'
import {expenseCommand,type ExpenseEntry,type ExpenseReport} from '../accounting/expense-model'
import {expenseLedgerReport} from '../accounting/expense-ledger'
import {takeRecoveryLink} from '../auth/recovery-link'
import {financialBackupCodec,generateFinancialBackupKey} from '../sync/financial-backup'
import type {SyntheticCheck} from './relay-synthetic'

const day='2026-10-30'
const id=(n:number)=>'55555555-5555-4555-8555-'+String(n).padStart(12,'0')
const header=(n:number,date=day)=>({version:1 as const,id:id(n),date,note:'Synthetic oracle'})
const eq=(field:string,expected:unknown,actual:unknown):SyntheticCheck=>({field,expected:String(expected),actual:String(actual)})
function budget(seed:number){
 const limit=10000+seed,spend=2000+seed%200,old=300+seed%50
 const previous=post({...header(1,'2026-09-30'),kind:'expense',wallet:'cash',category:'food',amountMinor:String(old)})
 const planned=post({...header(2,'2026-10-01'),kind:'budget',category:'food',amountMinor:String(limit)})
 const current=post({...header(3),kind:'expense',wallet:'cash',category:'food',amountMinor:String(spend)})
 const correction=post({...header(4),kind:'reversal',originalId:current.command.id},current)
 const replacement=post({...header(5),kind:'expense',wallet:'cash',category:'food',amountMinor:String(spend-100),correctionOf:current.command.id})
 const row=budgets([previous,planned,current,correction,replacement],day).find(r=>r.key==='food')
 return [eq('monthly plan',limit,row?.limit),eq('corrected spending',spend-100,row?.actual),
  eq('unused plan',limit-spend+100,row?.remaining),eq('previous month kept separate',old,row?.previous),
  eq('leap month anchor','2028-02-29',recurringDueDate('2028-02',31))]
}
function debts(seed:number){
 const old=10000+seed,settled=2000+seed%100,borrowed=5000+seed%500,repaid=900
 const opening=post({...header(10,'2026-10-01'),kind:'openingReceivable',personId:id(11),amountMinor:String(old)})
 const recover=post({...header(12),kind:'loanRepay',wallet:'cash',obligationId:opening.command.id,amountMinor:String(settled)},opening)
 const borrow=post({...header(13),kind:'borrow',personId:id(11),wallet:'bank',amountMinor:String(borrowed)})
 const repay=post({...header(14),kind:'loanRepay',wallet:'bank',obligationId:borrow.command.id,amountMinor:String(repaid)},borrow)
 const entries=[opening,recover,borrow,repay]
 const account=(name:string)=>entries.flatMap(e=>e.postings).filter(p=>p.account===name).reduce((sum,p)=>sum+BigInt(p.delta),0n)
 const totals=summarize(entries,day)
 return [eq('old receivable has no new cash',0,summarize([opening],day).balance.cash),
  eq('receivable amount',old-settled,account('receivable')),eq('payable amount',-(borrowed-repaid),account('payable')),
  eq('cash collected',settled,totals.balance.cash),eq('bank borrowing net',borrowed-repaid,totals.balance.bank),
  eq('loan movements not income',0,totals.month.income)]
}
function expenses(seed:number){
 const amount=30000+seed,pay=7000+seed%100
 const charge={id:id(20),company:id(21),date:day,kind:'charge',amount:String(amount),category:'Synthetic',payee:'Fixture',method:null,parent:null,reference:'',note:''}
 const payment={...charge,id:id(22),kind:'payment',amount:String(pay),method:'bank',parent:charge.id}
 const entries:ExpenseEntry[]=[{id:charge.id,kind:'charge',amount:charge.amount,category:charge.category,payee:charge.payee,method:null,reference:'',note:'',effective_date:day,parent_id:null,reverses_id:null,reversed:false},
  {id:payment.id,kind:'payment',amount:payment.amount,category:charge.category,payee:charge.payee,method:'bank',reference:'',note:'',effective_date:day,parent_id:charge.id,reverses_id:null,reversed:false}]
 const voucher=expenseLedgerReport({balances:{},categories:[],bills:[],entries,count:2} as ExpenseReport,entries,[],BigInt(amount-pay))
 const payable=voucher.entries.reduce((sum,v)=>sum+(v.credit_account==='payable'?BigInt(v.amount_minor):0n)-(v.debit_account==='payable'?BigInt(v.amount_minor):0n),0n)
 return [eq('valid charge accepted',true,expenseCommand(charge)!==null),eq('valid payment accepted',true,expenseCommand(payment)!==null),
  eq('payment missing parent denied',true,expenseCommand({...payment,parent:null})===null),
  eq('malformed date denied',true,expenseCommand({...charge,date:'2026-02-30'})===null),
  eq('independent payable balance',amount-pay,payable),eq('payment bank credit','bank',voucher.entries[1]?.credit_account)]
}
function auth(){
 const token='A'.repeat(40)
 let cleaned=''
 const valid=takeRecoveryLink('https://example.invalid/?orbis_recovery=1&token_hash='+token+'&keep=1',value=>{cleaned=value})
 let rejected=false
 try{takeRecoveryLink('https://example.invalid/?orbis_recovery=1&token_hash='+token+'#token_hash='+token,value=>{cleaned=value})}catch(error){rejected=error instanceof Error&&error.message==='CENTRAL_RECOVERY_LINK_INVALID'}
 return [eq('valid synthetic recovery hash',true,valid===token),eq('duplicate credential denied',true,rejected),
  eq('credential removed before validation',false,cleaned.includes(token))]
}
async function backup(seed:number){
 const codec=financialBackupCodec('orbis.khata.financial.backup.v1'),key=generateFinancialBackupKey()
 const fixture={version:1,amount:String(12000+seed),records:[{id:id(30),balance:String(12000+seed)}]}
 let foreign=false,tampered=false
 try{
  const archive=await codec.encrypt(id(31),fixture,key)
  const restored=await codec.inspect(archive,id(31),key)
  try{await codec.inspect(archive,id(32),key)}catch(error){foreign=error instanceof Error&&error.message==='FINANCIAL_BACKUP_CONTENT_INVALID'}
  const modified=archive.slice();modified[modified.length-1]^=1
  try{await codec.inspect(modified,id(31),key)}catch(error){tampered=error instanceof Error&&error.name==='OperationError'}
  return [eq('authenticated backup bytes',true,archive.length>32),eq('exact decrypted fixture',JSON.stringify(fixture),JSON.stringify(restored)),
    eq('cross-owner restore rejected',true,foreign),eq('tampered ciphertext rejected',true,tampered)]
 }finally{key.fill(0)}
}
export const extendedOracles=[
 {id:'KH-AND-OQE-ORACLE-BUDGET-01',feature:'DL-01',expected:'Independent budget plan, reversal, previous-month spending and leap calendar',execute:budget},
 {id:'KH-AND-OQE-ORACLE-DEBT-01',feature:'DL-01',expected:'Opening due, collection, borrow and settlement without false income',execute:debts},
 {id:'KH-AND-OQE-ORACLE-EXPENSE-01',feature:'EXP-01',expected:'Expense validation and independently reconciled payable voucher postings',execute:expenses},
 {id:'KH-AND-OQE-ORACLE-AUTH-01',feature:'AUTH-03',expected:'Recovery credential cleanup and duplicate token rejection without network',execute:auth},
 {id:'KH-AND-OQE-ORACLE-BACKUP-01',feature:'BACKUP-01',expected:'Actual AES-GCM synthetic archive readback, owner isolation and tamper rejection',execute:backup},
] as const
