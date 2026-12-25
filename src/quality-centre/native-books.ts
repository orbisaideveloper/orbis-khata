import { ledgerRows } from '../accounting/ledger-model'
import type { Report, Voucher } from '../accounting/model'
import { sha256 } from '../daily-ledger/backup'
import { projectBusinessMasters } from '../daily-ledger/business-accounts'
import { summarize } from '../daily-ledger/journal'
import { openDailyLedger } from '../daily-ledger/repository'
import { createLocalSqliteRepository, type SqlitePort } from '../local-db/sqlite-repository'
import { runLottery } from '../lottery/service'
import type { NativeRecordCodec } from '../offline-integration/native-transactional-sync-store'
import { generateFinancialBackupKey } from '../sync/financial-backup'

type Open = (slot:'source'|'restore') => Promise<SqlitePort>
const day = '2026-10-30'
const createdAt = day+'T10:00:00Z'
const uuid = () => crypto.randomUUID()

function verify(ok:unknown): asserts ok {
  if (!ok) throw Error('QA_NATIVE_BOOK_MISMATCH')
}

// Only called inside the ordered QA lane. No active store hydration or transport.
async function persisted(open:Open, codec:NativeRecordCodec, actorId:string, companyId:string,
  commandType:string, records:unknown[], guard:()=>void) {
  guard()
  const repo=createLocalSqliteRepository(await open('source'))
  await repo.registerScope(actorId,companyId,createdAt)
  const expected=[]
  for(const record of records) {
    guard()
    const operationId=uuid()
    const aad=[actorId,companyId,commandType,operationId].join(':')
    const text=JSON.stringify(record)
    const payloadDigest=await sha256(text)
    const input={actorId,companyId,operationId,commandType,createdAt,payloadDigest,sealedRecord:await codec.seal(text,aad)}
    verify(await repo.appendEncryptedCommand(input)==='created')
    verify(await repo.appendEncryptedCommand(input)==='already-present')
    expected.push({operationId,aad,payloadDigest})
  }
  guard()
  const db=await open('source')
  const read=createLocalSqliteRepository(db)
  verify((await read.pending(actorId,companyId)).length===records.length)
  verify((await read.pending(uuid(),companyId)).length===0)
  verify((await read.pending(actorId,uuid())).length===0)
  const restored=[]
  for(const {operationId,aad,payloadDigest} of expected) {
    guard()
    const row=await db.get<{body:string;digest:string}>(`SELECT hex(sealed_record) AS body,payload_digest AS digest
      FROM local_outbox WHERE actor_id=? AND company_id=? AND operation_id=? AND command_type=? AND state='queued'`,
      [actorId,companyId,operationId,commandType])
    verify(row?.digest===payloadDigest && /^(?:[0-9a-f]{2})+$/iu.test(row.body))
    const bytes=Uint8Array.from(row.body.match(/../gu)!,pair=>Number.parseInt(pair,16))
    const text=await codec.unseal(bytes,aad)
    verify(await sha256(text)===payloadDigest)
    restored.push(JSON.parse(text) as unknown)
  }
  return {restored,digests:expected.map(row=>row.payloadDigest)}
}

async function khata(open:Open,codec:NativeRecordCodec,actor:string,guard:()=>void) {
  const fields={party_id:uuid(),party_name:'QA party',effective_date:day,note:'QA',reversed:false}
  const sale:Voucher={...fields,id:uuid(),kind:'sale',reference:'B1',amount_minor:'20000',debit_account:'receivable',credit_account:'sales'}
  const receipt:Voucher={...fields,id:uuid(),kind:'receipt',reference:'R1',amount_minor:'8000',debit_account:'cash',credit_account:'receivable',bill_id:sale.id}
  const {restored,digests}=await persisted(open,codec,actor,uuid(),'qa-voucher',[sale,receipt],guard)
  const report:Report={entries:restored as Voucher[],parties:[],balances:{},ledger_balances:{},count:2,as_of:day}
  const ledger=ledgerRows(report,day)
  verify(ledger.bills===20000n && ledger.payments===8000n && ledger.closing===12000n && ledger.rows.length===1)
  return {digests,billed:String(ledger.bills),received:String(ledger.payments),closing:String(ledger.closing)}
}

async function lottery(open:Open,codec:NativeRecordCodec,actor:string,guard:()=>void) {
  let state:unknown={}
  const run=async(method:string,payload:Record<string,unknown>)=>{
    guard()
    const result=await runLottery(state,{method,payload,operationId:uuid()},actor,()=>new Date(createdAt))
    state=result.state
    return result.result
  }
  const {id:organizationId}=await run('createOrganization',{name:'QA isolated'})
  const party=async(partyType:string,ticketRatePaise:string)=>run('createParty',{organizationId,name:'QA '+partyType,partyType,ticketRatePaise})
  const stock=await party('STOCKIST','900')
  const seller=await party('SELLER','1000')
  const date={organizationId,occurredAt:day}
  await run('saveDailyStockistEntry',{...date,partyId:stock.id,purchaseQuantity:'30',commissionPaise:'0'})
  const bill={...date,partyId:seller.id,dispatchQuantity:'10',morningReturnQuantity:'0',dayReturnQuantity:'0',
    eveningReturnQuantity:'0',commissionPaise:'0',expectedStatus:'NEW',expectedVersion:0}
  const receipt={totalAmountPaise:'5000',methodSplit:{cashPaise:'2000',bankPaise:'3000'}}
  await run('saveDailySellerWithReceipt',{bill,receipt})
  const {restored,digests}=await persisted(open,codec,actor,organizationId,'qa-lottery',[state],guard)
  state=restored[0]
  const book=await run('getWorkspace',{organizationId})
  const {cashPaise,bankPaise}=book.summary.methodBalances
  verify(book.stockistEntries.length===1 && book.sales.length===1 && book.payments.length===1 &&
    book.payments[0].partyId===seller.id && book.payments[0].totalAmountPaise==='5000' &&
    cashPaise==='2000' && bankPaise==='3000')
  return {digests,cashPaise,bankPaise,sales:book.sales.length,payments:book.payments.length}
}

async function business(open:Open,codec:NativeRecordCodec,owner:string,guard:()=>void) {
  const header=()=>({version:1,date:day,id:uuid(),note:'QA'} as const)
  const party={...header(),kind:'businessParty',name:'Party'} as const
  const category={...header(),kind:'businessCategory',name:'Sales',direction:'receive'} as const
  const child={...category,id:uuid(),name:'Retail',parentId:category.id}
  const sale={...header(),kind:'businessCash',direction:'receive',amountMinor:'9500',
    partyId:party.id,categoryId:category.id,subcategoryId:child.id} as const
  const source=async()=>openDailyLedger(await open('source'),codec,owner,guard)
  const ledger=await source()
  verify((await ledger.list()).length===0)
  for(const command of [party,category,child,sale]) await ledger.save(command)
  const masters=[party,child,category]
  for(const {id,name} of masters) {
    const change={...header(),kind:'businessMasterChange',targetId:id,previousId:id,action:'rename',name:name+' revised'} as const
    await ledger.save(change)
    await ledger.save({...header(),kind:'businessMasterChange',targetId:id,previousId:change.id,action:'retire'})
  }
  const reopened=await source()
  const before=await reopened.list()
  const projected=projectBusinessMasters(before)
  verify(before.length===10 && summarize(before,day).balance.cash===9500n &&
    masters.every(m=>projected.some(p=>p.id===m.id && p.retired && p.name===m.name+' revised')))
  const correction={reversal:{...header(),kind:'reversal',originalId:sale.id},
    replacement:{...sale,id:uuid(),correctionOf:sale.id,amountMinor:'0'}} as const
  await reopened.savePartyCorrection(correction)
  await reopened.savePartyCorrection(correction)
  const entries=await reopened.list()
  verify(entries.length===12 && summarize(entries,day).balance.cash===0n)
  const key=generateFinancialBackupKey()
  try {
    const archive=await reopened.exportBackup(key)
    const destination=async()=>openDailyLedger(await open('restore'),codec,owner,guard)
    const target=await destination()
    verify((await target.restoreBackup(archive,key)).inserted===12)
    verify((await target.restoreBackup(archive,key)).inserted===0)
    const rows=await (await destination()).list()
    verify(JSON.stringify(rows)===JSON.stringify(entries))
    return {digest:await sha256(JSON.stringify(rows)),masters:projected.length,restored:rows.length,cash:String(summarize(rows,day).balance.cash)}
  } finally {key.fill(0)}
}

export async function exerciseBooks(open:Open,codec:NativeRecordCodec,guard:()=>void) {
  const actor=uuid()
  const results:Record<string,unknown>={}
  for(const [name,exercise] of Object.entries({khata,lottery,business})) {
    guard()
    try { results[name]={status:'PASS',checks:await exercise(open,codec,actor,guard)} }
    catch { guard();return {status:'FAIL' as const,failed:name,results} }
  }
  return {status:'PASS' as const,results}
}
