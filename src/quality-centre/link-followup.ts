import { runLottery } from '../lottery/service'
import { lotteryProjection } from '../customer-view/relay/source'
import { exchange, type RelayPorts } from '../customer-view/relay/sync'
import { difference, relayCommand, sameScope, type Cache, type Dataset, type Envelope, type Link, type RelayCommand, type Scope } from '../customer-view/relay/model'
import { inspectLinkCache } from './link-cache-evidence'
import type { SyntheticCheck } from './relay-synthetic'

const ids=['KH-AND-SELLER-FINAL-001','KH-AND-LOT-002','KH-AND-DUAL-QA-001','KH-AND-FULL-QA-001','KH-AND-LEGACY-SELLER-RECOVERY-01'] as const
type Id=typeof ids[number]
type Receipt={id:Id,status:'PASS'|'FAIL'|'INCOMPLETE',scope:'ISOLATED_PRODUCT_RELAY_NO_EXTERNAL_WRITES',physical:'NOT_RUN',checks:SyntheticCheck[]}
const actor='11111111-1111-7111-8111-111111111112'
const day='2026-12-19'
const check=(field:string,expected:unknown,actual:unknown):SyntheticCheck=>({field,expected:String(expected),actual:String(actual)})
const digest=(data:Dataset|undefined)=>data?JSON.stringify(data):''
const amount=(data:Dataset|undefined)=>data?.rows.reduce((n,r)=>n+BigInt(r.amount),0n).toString()
const key=(n:number)=>'44444444-4444-4444-8444-'+String(n).padStart(12,'0')
const fresh=():Cache=>({version:1,links:{}})

async function productFixture(seed:number,signal:AbortSignal){
 let state:unknown={}
 let step=0
 async function apply(method:string,payload:Record<string,unknown>){
  signal.throwIfAborted()
  const outcome=await runLottery(state,{method,payload,operationId:key(++step)},actor,()=>new Date(day+'T10:00:00Z'))
  state=outcome.state
  return outcome.result
 }
 const org=await apply('createOrganization',{name:'Synthetic QA link book'})
 const seller=await apply('createParty',{organizationId:org.id,name:'Synthetic QA seller',partyType:'SELLER',ticketRatePaise:'1000'})
 const stockist=await apply('createParty',{organizationId:org.id,name:'Synthetic QA stockist',partyType:'STOCKIST',ticketRatePaise:'900'})
 const other=await apply('createParty',{organizationId:org.id,name:'Unlinked QA seller',partyType:'SELLER',ticketRatePaise:'1000'})
 await apply('saveDailyStockistEntry',{organizationId:org.id,partyId:stockist.id,occurredAt:day,purchaseQuantity:'100',commissionPaise:'0'})
 const bill={organizationId:org.id,partyId:seller.id,occurredAt:day,dispatchQuantity:'10',morningReturnQuantity:'0',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionPaise:'0',expectedStatus:'NEW',expectedVersion:0}
 const paid=500+seed%100
 await apply('saveDailySellerWithReceipt',{bill,receipt:{totalAmountPaise:String(paid),methodSplit:{cashPaise:String(paid)}}})
 await apply('finalizeDailySellerEntry',{...bill,partyId:other.id,dispatchQuantity:'3'})
 const scope:Scope={module:'lottery',company:org.id,party:seller.id,companyName:'Synthetic QA link book',partyName:'Synthetic QA seller'}
 const read=async()=>lotteryProjection(await apply('getWorkspace',{organizationId:org.id}),scope,true)
 const original=await read()
 const reopen=()=>{state=JSON.parse(JSON.stringify(state))}
 const correct=async()=>{
  const book=await apply('getWorkspace',{organizationId:org.id})
  const payment=book.payments.find((p:{partyId:string})=>p.partyId===seller.id)
  await apply('correctAccountingTransaction',{organizationId:org.id,entityType:'PAYMENT',entityId:payment.id,operationId:'qa-fixture-payment-correction',expectedVersion:0,replacement:{totalAmountPaise:String(paid+100),methodSplit:{cashPaise:String(paid+100)}},reason:'Synthetic explicit correction'})
  return read()
 }
 return {scope,original,read,reopen,correct,expected:String(10000-paid),corrected:String(10000-paid-100)}
}

function mailbox(scope:Scope,initial:Dataset,signal:AbortSignal){
 let dataset=initial, owner=fresh(), recipient=fresh(), envelope:Envelope|null=null
 let active=true, connected=true, failAck=false, publishes=0,acks=0
 const link:Link={...scope,id:key(99),recipient:'ORB-U-ABCDEFGH',status:'pending',outgoing:true,revision:0,acknowledged:0,resync:false,detailVersion:2}
 function request(outgoing:boolean):RelayPorts['request']{
  return async<T>(cmd:RelayCommand):Promise<T>=>{
   signal.throwIfAborted()
   if(!connected)throw new Error('QA_FIXTURE_OFFLINE')
   if(!relayCommand(cmd))throw new Error('QA_FIXTURE_COMMAND')
   if(cmd.action==='list')return [{...link,outgoing}] as T
   if(cmd.id!==link.id||link.status!=='accepted')throw new Error('QA_FIXTURE_SCOPE')
   if(cmd.action==='publish'&&outgoing){
    if(envelope||cmd.base!==link.revision||!sameScope(cmd.patch.scope,link))throw new Error('QA_FIXTURE_OVERWRITE')
    envelope={revision:++link.revision,base:cmd.base,patch:structuredClone(cmd.patch)}
    publishes++;return {revision:link.revision} as T
   }
   if(cmd.action==='pull'&&!outgoing)return structuredClone(envelope) as T
   if(cmd.action==='ack'&&!outgoing&&cmd.revision===link.revision){
    if(failAck)throw new Error('QA_FIXTURE_ACK_OFFLINE')
    link.acknowledged=cmd.revision;envelope=null;acks++;return {saved:true} as T
   }
   throw new Error('QA_FIXTURE_UNEXPECTED_ACTION')
  }
 }
 const sender:RelayPorts={source:async()=>dataset,request:request(true),read:async()=>structuredClone(owner),save:async c=>{owner=JSON.parse(JSON.stringify(c))},active:()=>active&&!signal.aborted}
 const receiver:RelayPorts={source:async()=>{throw new Error('QA_FIXTURE_RECIPIENT_SOURCE')},request:request(false),read:async()=>structuredClone(recipient),save:async c=>{recipient=JSON.parse(JSON.stringify(c))},active:()=>active&&!signal.aborted}
 return {link, sender, receiver, owner:()=>owner,recipient:()=>recipient,seen:()=>recipient.links[link.id]?.dataset,stats:()=>[publishes,acks].join(','),
  source:(value:Dataset)=>{dataset=value},accept:()=>{link.status='accepted'},revoke:()=>{link.status='revoked'},offline:()=>{connected=false},online:()=>{connected=true},loseAck:(value:boolean)=>{failAck=value},changeActor:()=>{active=false}}
}
async function rejected(action:()=>Promise<unknown>,signal:AbortSignal){
 try{await action();return 'UNEXPECTED_SUCCESS'}catch(e){signal.throwIfAborted();return e instanceof Error?e.message:'UNKNOWN'}
}

/** A single bounded synthetic journey with five independently described receipts.
 * The same production service, projection, and relay state machine execute;
 * every transport and persistence port is local to this fresh fixture. */
export async function runLinkFollowup(seed:number,signal:AbortSignal):Promise<Receipt[]>{
 const checks=new Map<Id,SyntheticCheck[]>(ids.map(id=>[id,[]]))
 const add=(id:Id,...rows:SyntheticCheck[])=>checks.get(id)!.push(...rows)
 try{
  const f=await productFixture(seed,signal)
  const client=mailbox(f.scope,f.original,signal)
  add(ids[0],check('one posted bill and receipt, excludes other party',2,f.original.rows.length),check('independent original balance',f.expected,amount(f.original)))
  await exchange(client.sender);await exchange(client.receiver)
  add(ids[1],check('pending link has zero publication and zero ACK','0,0',client.stats()),check('pending recipient has no financial rows',undefined,client.seen()))
  client.accept()
  client.offline()
  add(ids[2],check('offline transport unavailable','QA_FIXTURE_OFFLINE',await rejected(()=>exchange(client.sender),signal)))
  f.reopen();const reopened=await f.read()
  add(ids[2],check('same durable fixture serialization after reopen',true,digest(f.original)===digest(reopened)))
  client.online()
  await exchange(client.sender)
  client.loseAck(true)
  add(ids[2],check('ACK unavailable after durable receive','QA_FIXTURE_ACK_OFFLINE',await rejected(()=>exchange(client.receiver),signal)),check('first balances received before ACK',f.expected,amount(client.seen())),check('no ACK replay before recovery','1,0',client.stats()))
  // Explicit signed ledger correction must not overwrite the pending earlier statement.
  const corrected=await f.correct();client.source(corrected)
  await exchange(client.sender)
  add(ids[0],check('no overwrite while initial revision pending','1,0',client.stats()),check('corrected source balance',f.corrected,amount(corrected)))
  client.loseAck(false);await exchange(client.receiver)
  await exchange(client.sender);await exchange(client.receiver);await exchange(client.receiver)
  add(ids[2],check('exactly two revisions and two ACKs','2,2',client.stats()),check('corrected recipient balance',f.corrected,amount(client.seen())))
  const sender=await inspectLinkCache(client.link,client.owner(),async()=>corrected,signal)
  const recipient=await inspectLinkCache({...client.link,outgoing:false},client.recipient(),undefined,signal)
  add(ids[3],check('sender source and ACK receipt','PASS',sender.status),check('recipient saved exact ACK revision','PASS',recipient.status),check('recipient projection equals corrected ledger',true,digest(corrected)===digest(client.seen())))
  add(ids[4],check('historical source readback before correction',f.expected,amount(reopened)),check('same record IDs after intentional correction',true,f.original.rows.map(r=>r.id).sort().join()===corrected.rows.map(r=>r.id).sort().join()),check('no other seller rows in delta',2,corrected.rows.length))
  add(ids[0],check('unchanged scope only',true,sameScope(corrected.scope,f.scope)),check('corrected receipt delta exists',true,difference(corrected,reopened)!==null))
  client.revoke();await exchange(client.receiver)
  add(ids[1],check('revoked recipient cache removed',undefined,client.seen()))
  client.changeActor()
  add(ids[1],check('changed actor rejected','SHARE_ACTOR_CHANGED',await rejected(()=>exchange(client.sender),signal)))
 }catch(error){
  // No personal identifiers or raw error bodies in the report.
  for(const id of ids)add(id,check('journey completed','COMPLETED',error instanceof Error&&/^[A-Z_]{3,80}$/u.test(error.message)?error.message:'FIXTURE_FAILED'))
 }
 return ids.map(id=>{const observations=checks.get(id)!;return {id,scope:'ISOLATED_PRODUCT_RELAY_NO_EXTERNAL_WRITES',physical:'NOT_RUN',status:signal.aborted?'INCOMPLETE':observations.length&&observations.every(x=>x.expected===x.actual)?'PASS':'FAIL',checks:observations}})
}
