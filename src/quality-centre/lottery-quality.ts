import {emptyDeviceLocalSnapshot,type DeviceLocalSnapshot} from '../demo/store'
import {runLottery} from '../lottery/service'
import {openRecordSession} from '../lottery/record-session'
import type {Lease} from '../native-local/lottery-journal'
import {requireJournal,decodeSealed} from '../native-local/lottery-journal'
import {createLocalSqliteRepository,type SqlitePort} from '../local-db/sqlite-repository'
import {encryptFinancialBackup,generateFinancialBackupKey,inspectFinancialBackup} from '../sync/financial-backup'
import {sha256} from '../daily-ledger/backup'
import {legacyHashReference,committedDeltaHashReference} from './lottery-hash-reference'
import type {LotteryWorkspace} from '../../vendor/foundation-lottery/src/admin/models/lotteryAccountingTypes'

function financialProjection(workspace:LotteryWorkspace){
 const sales=workspace.sales.map(s=>[s.partyId,s.occurredAt,s.status,s.dispatchQuantity,s.morningReturnQuantity,s.dayReturnQuantity,s.eveningReturnQuantity,s.netTickets,s.ticketRatePaise,s.grossSalesPaise,s.commissionPaise,s.tdsPaise,s.netPayablePaise,s.settledPaise,s.outstandingPaise]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])))
 const payments=workspace.payments.map(p=>[p.partyId,p.occurredAt,p.direction,p.totalAmountPaise,p.settledPaise,p.availablePaise,Object.entries(p.methodSplit).sort()]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])))
 return JSON.stringify({summary:workspace.summary,sales,payments})
}

const stateKey='android-lottery:state'
const command=(method:string,payload:Record<string,unknown>)=>({method,payload,operationId:crypto.randomUUID()})
export async function syntheticSellers(actor:string,count:number){
  requireJournal(count>=1&&count<=50)
  const org=await runLottery({},command('createOrganization',{name:'Synthetic QA'}),actor)
  const company:string=org.result.id
  let state=org.state
  const commands=[]
  for(let i=0;i<count;i++){
    const seller=await runLottery(state,command('createParty',{organizationId:company,name:'QA '+i,partyType:'SELLER',ticketRatePaise:'100'}),actor)
    state=seller.state
    const bill={organizationId:company,partyId:seller.result.id,occurredAt:'2026-10-30',dispatchQuantity:'10',
      morningReturnQuantity:'0',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionPaise:'0',expectedStatus:'NEW',expectedVersion:0}
    commands.push(command('saveDailySellerWithReceipt',{bill,receipt:{totalAmountPaise:'200',methodSplit:{cashPaise:'200'}}}))
  }
  const base=emptyDeviceLocalSnapshot()
  base.workspaceEvents[stateKey]={payload:'',result:state}
  return {base,company,commands}
}

// The Android entry point passes the QA source database only. No primary
// account or server transport. A fresh synthetic owner is used on each run.
export async function exerciseLotteryQuality(db:SqlitePort,reopen:()=>Promise<SqlitePort>,codec:Lease['codec'],guard:()=>void,count:number,mode:'batch'|'burst'){
  guard()
  const actor=crypto.randomUUID()
  const {base,company,commands}=await syntheticSellers(actor,count)
  const lease={actor,company,db,codec,guard}
  await createLocalSqliteRepository(db).registerScope(actor,company,new Date().toISOString())
  const aad='lottery.qa:'+actor+':'+company+':base:1'
  const sealed=await codec.seal(JSON.stringify(base),aad)
  await db.transaction(async()=>{
    guard()
    requireJournal((await db.run("INSERT INTO local_snapshots(actor_id,company_id,object_type,object_id,server_version,sealed_record,is_deleted) VALUES(?,?,'lottery-qa','base','1',?,0)",[actor,company,sealed])).changes===1)
  })
  const session=await openRecordSession(lease,base,true)
  const start=performance.now()
  const ackMs:number[]=[]
  const answers=mode==='batch'?await session.save(commands):await Promise.all(commands.map(async(input,index)=>{
    const [answer]=await session.save([input])
    ackMs[index]=Math.round(performance.now()-start)
    return answer
  }))
  const elapsedMs=Math.round(performance.now()-start)
  requireJournal(answers.length===count&&answers.every(x=>x.replay===false))
  const before=await session.materialize()
  session.close()
  guard()
  const fresh=await reopen()
  const seed=await fresh.get<{sealed_hex:string}>("SELECT hex(sealed_record) AS sealed_hex FROM local_snapshots WHERE actor_id=? AND company_id=? AND object_type='lottery-qa' AND object_id='base' AND server_version='1' AND is_deleted=0",[actor,company])
  requireJournal(seed)
  const recovered=await openRecordSession({...lease,db:fresh},JSON.parse(await codec.unseal(decodeSealed(seed.sealed_hex),aad)))
  const replay=await recovered.save(commands)
  requireJournal(replay.every((x,i)=>x.replay&&x.id===answers[i].id&&JSON.stringify(x.result)===JSON.stringify(answers[i].result)))
  const after=await recovered.materialize()
  recovered.close()
  const digest=await sha256(JSON.stringify(before))
  requireJournal(digest===await sha256(JSON.stringify(after)))
  const key=generateFinancialBackupKey()
  const restored=await inspectFinancialBackup(await encryptFinancialBackup(actor,after,key),actor,key) as DeviceLocalSnapshot
  requireJournal(digest===await sha256(JSON.stringify(restored)))
  const workspace=(await runLottery(restored.workspaceEvents[stateKey].result,{method:'getWorkspace',payload:{organizationId:company}},actor)).result
  requireJournal(workspace.sales.length===count&&workspace.payments.length===count&&workspace.summary.stock.closing===String(-10*count)&&workspace.summary.methodBalances.cashPaise===String(200*count))
  guard()
  const legacy=await legacyHashReference(base,actor,commands,guard)
  const legacyWorkspace=(await runLottery(legacy.snapshot.workspaceEvents[stateKey].result,{method:'getWorkspace',payload:{organizationId:company}},actor)).result
  requireJournal(financialProjection(legacyWorkspace)===financialProjection(workspace))
  const deltaHash=await committedDeltaHashReference({...lease,db:fresh},count)
  guard()
  return {id:'lottery-delta-reopen-'+mode+'-'+count,expected:String(count),ackMs,actual:String(replay.length),elapsedMs,
    hashComparison:{legacy:legacy.metrics,incremental:deltaHash,financialParity:'PASS',limitation:'Hash computation comparison only, not a measured old durable Save; elapsedMs is the new durable isolated SQLCipher Save.'}}

}
