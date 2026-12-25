import * as store from 'virtual:qa/demo/store'
import type {Report} from '../accounting/model'
import type {ExpenseReport} from '../accounting/expense-model'
import {defaultSettings} from '../accounting/workspace-contract'
import type {InventoryReport} from '../inventory/model'
import {productionCost} from '../production/costing'
import {encryptFinancialBackup,inspectFinancialBackup,generateFinancialBackupKey} from '../sync/financial-backup'
import {assertBusinessReferences,projectBusinessMasters,projectBusinessRows} from '../daily-ledger/business-accounts'
import {post,summarize,type Command,type Entry} from '../daily-ledger/journal'

const date='2026-10-01',later='2026-10-02'
const uid=(i:number)=>'99999999-9999-4999-8999-'+String(i).padStart(12,'0')
const company=uid(1),other=uid(2),party=uid(3),feed=uid(4),milk=uid(5)
const range={company,from:date,to:'2026-10-31',offset:0,party:null}
const request=store.demoRequest
const report=()=>request<Report>('report',range)
const inventory=()=>request<InventoryReport>('inventory-report',range)
const snapshot=store.readDeviceLocalSnapshot
const restore=store.restoreDeviceLocalSnapshot
const ids=['KH-COMP-001','KH-MAST-001','KH-BILL-001','KH-LEDG-001','KH-SEC-001','KH-SYNC-001',
 'KH-INV-001','KH-PROD-001','KH-EXP-001','KH-REP-001','KH-OFF-001','KH-BAK-001','KH-AND-DL-BIZ-MASTER-LIFECYCLE'] as const
type Id=typeof ids[number]
type Observation={field:string,expected:string,actual:string}
type Observe=(field:string,expected:unknown,actual:unknown)=>void
type Receipt={id:Id,status:'NOT_RUN'|'PASS'|'FAIL'|'INCOMPLETE',checks:Observation[],physical:'NOT_RUN'}
async function rejection(action:()=>unknown){
  try{await action();return 'ACCEPTED'}catch(error){return error instanceof Error?error.message:'UNKNOWN'}
}
async function lifecycle(amount:string,observe:Observe){
  const head=(n:number)=>({version:1 as const,date,id:uid(n),note:'Synthetic'})
  const rows:Entry[]=[]
  function add(command:Command,original?:Entry){
    assertBusinessReferences(command,rows,true)
    const entry=post(command,original)
    rows.push(entry)
    return entry
  }
  add({...head(20),kind:'businessParty',name:'Trader'})
  add({...head(21),kind:'businessCategory',name:'Income',direction:'receive'})
  add({...head(22),kind:'businessCategory',name:'Retail',direction:'receive',parentId:uid(21)})
  const sale={...head(23),kind:'businessCash',amountMinor:amount,partyId:uid(20),categoryId:uid(21),subcategoryId:uid(22),direction:'receive'} as const
  const original=add(sale)
  for(const i of [22,21,20]){
    const rename={...head(i+10),kind:'businessMasterChange',action:'rename',targetId:uid(i),previousId:uid(i),name:'Renamed '+i} as const
    add(rename)
    observe('stale revision '+i,'DAILY_BUSINESS_MASTER_CONFLICT',await rejection(()=>add({...rename,id:uid(i+30)})))
    add({...head(i+20),kind:'businessMasterChange',action:'retire',targetId:uid(i),previousId:rename.id})
  }
  observe('stable retired IDs','20,21,22',projectBusinessMasters(rows).filter(m=>m.retired).map(m=>Number(m.id.slice(-2))).sort())
  observe('original cash',amount,summarize(rows,date).balance.cash)
  observe('new reference denied','DAILY_REFERENCE_INVALID',await rejection(()=>add({...sale,id:uid(70)})))
  add({...head(71),kind:'reversal',originalId:sale.id},original)
  add({...sale,id:uid(72),correctionOf:sale.id,amountMinor:'301'})
  const reopened=structuredClone(rows)
  const [row]=projectBusinessRows(reopened)
  observe('renamed references','Renamed 20,Renamed 21,Renamed 22',[row.name,row.category,row.subcategory])
  observe('corrected cash',301,summarize(reopened,date).balance.cash)
}

// Called only behind the package check. The virtual store is a distinct pinned module instance.
export async function logicalJourneys(seed:number,signal:AbortSignal){
  const rows:Receipt[]=ids.map(id=>({id,status:'NOT_RUN',checks:[],physical:'NOT_RUN'}))
  const amount=10000+seed
  async function run(id:Id,work:(observe:Observe)=>Promise<void>){
    if(signal.aborted)return
    const row=rows.find(r=>r.id===id)!
    const observe:Observe=(field,expected,actual)=>row.checks.push({field,expected:String(expected),actual:String(actual)})
    try{await work(observe)}catch{observe('execution','completed','exception')}
    row.status=signal.aborted?'INCOMPLETE':row.checks.length&&row.checks.every(c=>c.expected===c.actual)?'PASS':'FAIL'
  }
  const sale={id:uid(6),company,party,kind:'sale',date,amount:String(amount),method:'cash',reference:'QA',note:'',reverses:null}
  const receipt={...sale,id:uid(7),date:later,kind:'receipt',amount:'250'}
  const balance=()=>store.demoPreviousBalance(company,party,later,'sale')
  try{
    restore(store.emptyDeviceLocalSnapshot())
    await run('KH-COMP-001',async eq=>{
      for(const id of [company,other])await request('create',{table:'khata_companies',row:{id,name:'Synthetic '+id.slice(-1)}})
      await request('create',{table:'khata_parties',row:{company_id:company,id:party,name:'Customer',kind:'both'}})
      restore(JSON.parse(JSON.stringify(snapshot())))
      eq('companies after reopen',2,snapshot().companies.length)
      eq('selected company parties',1,store.demoMasters(company).parties.length)
      eq('other company parties',0,store.demoMasters(other).parties.length)
    })
    await run('KH-MAST-001',async eq=>{
      store.editDemoParty(party,'Updated')
      const item={company,name:'Feed',id:feed,unit:'kg',code:'F',default_rate:null}
      store.saveDemoItem(item)
      eq('duplicate SKU','DUPLICATE_CODE',await rejection(()=>store.saveDemoItem({...item,id:milk})))
      store.saveDemoItem({...item,id:milk,name:'Milk',code:'M',unit:'litre'})
      store.editDemoItem(feed,{name:'Raw',code:'R',unit:'kg'})
      eq('party rename','Updated',store.demoMasters(company).parties[0].name)
      eq('item rename','Raw',store.demoMasters(company).items[0].name)
    })
    await run('KH-BILL-001',async eq=>{
      await request('post',sale)
      eq('unpaid balance',amount,balance())
      await request('post',receipt)
      eq('partial settlement',amount-250,balance())
      eq('party in use','PARTY_IN_USE',await rejection(()=>store.deleteDemoParty(company,party)))
    })
    await run('KH-LEDG-001',async eq=>{
      await request('post',{...receipt,id:uid(8),kind:'reversal',reverses:receipt.id,note:'Correct'})
      await request('post',{...receipt,id:uid(9),amount:'300'})
      const next=await request<Report>('report',{...range,from:later})
      eq('opening',amount,next.balances.receivable?.opening)
      eq('correction',amount-300,next.balances.receivable?.closing)
      eq('dated balance',amount,store.demoPreviousBalance(company,party,date,'sale'))
    })
    await run('KH-SEC-001',async eq=>{
      eq('foreign party rejected','PARTY_NOT_ACCESSIBLE',await rejection(()=>request('post',{...sale,id:uid(10),company:other})))
      eq('foreign journal unchanged',0,(await request<Report>('report',{...range,company:other})).entries.length)
    })
    await run('KH-SYNC-001',async eq=>{
      await request('post',sale)
      eq('conflicting retry','IDEMPOTENCY_CONFLICT',await rejection(()=>request('post',{...sale,amount:'1'})))
      eq('one sale after retry',1,snapshot().entries.filter(r=>r.id===sale.id).length)
      eq('unchanged after conflict',amount-300,balance())
    })
    const warehouse=()=>snapshot().warehouses.find(w=>w.company===company)!.id
    const entry=(id:number,kind:string,item:string,quantity:string)=>({id:uid(id),company,action:'production',date,kind,item,warehouse:warehouse(),quantity,note:'QA'})
    const settings=(production:boolean)=>request('workspace',{company,action:'settings-save',settings:{...defaultSettings(),production}})
    await run('KH-INV-001',async eq=>{
      await settings(true)
      await request('inventory-post',{company,id:uid(11),kind:'purchase',party,date,name:'',unit:'',code:'',reference:'',note:'',
        lines:[{item:feed,warehouse:warehouse(),to:null,quantity:'5000000',rate:'500'}]})
      eq('short input rejected','INSUFFICIENT_PRODUCTION_STOCK',await rejection(()=>request('workspace',entry(12,'input',feed,'6000000'))))
      eq('intact after rejection',5000000,(await inventory()).stocks[0].closing)
      eq('item in use','ITEM_IN_USE',await rejection(()=>store.deleteDemoItem(company,feed)))
    })
    await run('KH-PROD-001',async eq=>{
      await request('workspace',entry(13,'input',feed,'4000000'))
      const output=entry(14,'output',milk,'2000000')
      await request('workspace',output)
      await request('workspace',output)
      await settings(false)
      eq('disabled output','PRODUCTION_DISABLED',await rejection(()=>request('workspace',entry(15,'output',milk,'2000000'))))
      const cost=productionCost(await inventory(),later)
      eq('input cost',2000,cost.inputCost)
      eq('output once',2000000,cost.outputQuantity)
      eq('unit cost',1000,cost.average)
    })
    await run('KH-EXP-001',async eq=>{
      const charge={id:uid(16),company,date,kind:'charge',amount:String(amount),category:'Power',payee:'Utility',method:null,parent:null,reference:'',note:''}
      await request('expense-post',charge)
      const pay={...charge,id:uid(17),kind:'payment',method:'bank',amount:'400',parent:charge.id}
      await request('expense-post',pay)
      const expenses=()=>request<ExpenseReport>('expense-report',range)
      eq('partial due',amount-400,(await expenses()).bills[0].due)
      await request('expense-post',{...pay,id:uid(18),amount:String(amount-400)})
      eq('settled',0,(await expenses()).bills.length)
    })
    await run('KH-REP-001',async eq=>{
      const monthly=await report()
      eq('monthly expenses',amount,monthly.balances.expenses?.closing)
      eq('month end receivable',amount-300,monthly.balances.receivable?.closing)
      eq('day one receivable',amount,(await request<Report>('report',{...range,to:date})).balances.receivable?.closing)
    })
    await run('KH-OFF-001',async eq=>{
      const payload=JSON.stringify(snapshot())
      restore(store.emptyDeviceLocalSnapshot())
      restore(JSON.parse(payload))
      await request('post',sale)
      eq('reopen and retry',amount-300,balance())
      eq('snapshot preserved',true,JSON.stringify(snapshot())===payload)
    })
    await run('KH-BAK-001',async eq=>{
      const key=generateFinancialBackupKey()
      try{
        const original=snapshot()
        const bytes=await encryptFinancialBackup(company,original,key)
        eq('foreign archive','FINANCIAL_BACKUP_CONTENT_INVALID',await rejection(()=>inspectFinancialBackup(bytes,other,key)))
        const restored=await inspectFinancialBackup(bytes,company,key)
        restore(store.emptyDeviceLocalSnapshot())
        restore(restored)
        eq('readback',true,JSON.stringify(snapshot())===JSON.stringify(original))
        eq('restored balance',amount-300,balance())
      }finally{key.fill(0)}
    })
    await run('KH-AND-DL-BIZ-MASTER-LIFECYCLE',eq=>lifecycle(String(amount),eq))
  }finally{restore(store.emptyDeviceLocalSnapshot())}
  return rows
}
