import {createLotteryAccountingService,serialize} from '../../vendor/foundation-lottery/runtime/lottery-accounting-service.js'
import metadata from '../../vendor/foundation-lottery/runtime/model-metadata.ts'
import {createLotteryStore,decodeLottery,encodeLottery,validateLotteryTransferState,type LotteryState} from './domain-store'
import {executeSellerCommand,isSellerTableMethod} from './service'
import {correctPartyDay} from './day-correction'
import {nativeLotteryInput,type LotteryInput} from './protocol'
import {openJournal,requireJournal,type Delta,type Lease} from '../native-local/lottery-journal'
import type {DeviceLocalSnapshot} from '../demo/store'

const stateKey='android-lottery:state'
const receiptKey=(id:string)=>'android-lottery:receipt:'+id
type Command=LotteryInput & {operationId:string}
function check(input:LotteryInput,company:string):asserts input is Command {
  requireJournal(nativeLotteryInput(input)&&input.operationId&&
    (isSellerTableMethod(input.method)||input.method==='correctPartyDay'))
  const bill=input.method==='saveDailySellerWithReceipt'?input.payload.bill:input.payload
  requireJournal(bill&&typeof bill==='object'&&'organizationId' in bill&&bill.organizationId===company&&
    'partyId' in bill&&typeof bill.partyId==='string'&&bill.partyId.length)
  if(input.method==='recordPayment')requireJournal(input.payload.direction==='RECEIPT')
}

function verify(delta:Delta,company:string){
  const command:LotteryInput=JSON.parse(delta.request)
  check(command,company)
  requireJournal(command.operationId===delta.id)
  for(const {model,id,value} of delta.changes){
    requireJournal(Object.hasOwn(metadata,model)&&typeof id==='string'&&id.length)
    if(value)requireJournal(value.id===id&&(model==='foundationAccountingOrganization'?id:value.organizationId)===company)
  }
}

// Cold open only. Apply the stored values, never re-run accounting or generate
// replacement timestamps, IDs or posting numbers during recovery.
export async function openRecordSession(source:Lease,verifiedBase:DeviceLocalSnapshot,initialize=false){
  const lease={...source}
  const {company,actor,guard}=lease
  guard()
  const baseline=JSON.stringify(verifiedBase)
  const base:DeviceLocalSnapshot=JSON.parse(baseline)
  const events=base.workspaceEvents
  const state:LotteryState=decodeLottery(events[stateKey]?.result)
  requireJournal(state?.foundationAccountingOrganization?.some(row=>row.id===company))
  const index=new Map(Object.entries(state).map(([name,rows])=>[name,new Map(rows.map(row=>[row.id,row]))]))
  const append=await openJournal(lease,baseline,initialize,delta=>{
    verify(delta,company)
    const key=receiptKey(delta.id)
    requireJournal(!events[key])
    for(const {model,id,value} of delta.changes){
      if(!index.has(model))index.set(model,new Map())
      const rows=index.get(model)!
      const old=rows.get(id)
      if(old)requireJournal((model==='foundationAccountingOrganization'?id:old.organizationId)===company)
      if(value)rows.set(id,decodeLottery(value))
      else requireJournal(rows.delete(id))
    }
    events[key]={payload:delta.request,result:delta.result}
  })
  for(const [name,rows] of index)state[name]=Array.from(rows.values())
  const store=createLotteryStore(state,()=>new Date(),'undo')
  const service=(preserveCorrectionRates:boolean)=>createLotteryAccountingService({
    prisma:store.client,now:()=>new Date(),preserveCorrectionRates,
  })
  const ordinary=service(false),correction=service(true)
  let closed=false,waiting=0
  let tail=Promise.resolve()
  function ready(){
    guard()
    if(closed)throw Error('REOPEN_REQUIRED')
  }
  function queue<T>(work:()=>Promise<T>){
    if(waiting>=50)throw Error('QUEUE_FULL')
    waiting++
    const task=tail.then(()=>{ready();return work()})
    tail=task.then(()=>undefined,()=>undefined)
    return task.finally(()=>{waiting--})
  }
  async function execute(commands:Command[]){
    const deltas:Delta[]=[]
    const answers=[]
    for(const command of commands){
      ready()
      const id=command.operationId,key=receiptKey(id),request=JSON.stringify(command)
      const prior=events[key]
      if(prior){
        if(prior.payload!==request)throw Error('IDEMPOTENCY_CONFLICT')
        answers.push({id,replay:true,result:structuredClone(prior.result)})
        continue
      }
      let result
      try {
        result=serialize(await store.client.$transaction(()=>command.method==='correctPartyDay'
          ?correctPartyDay(store.client,correction,command.payload,actor,id)
          :executeSellerCommand(store,ordinary,command,actor)))
      } catch(error){
        if(!(error instanceof Error)||!['SELLER_FINAL_INVALID','SELLER_FINAL_CONFLICT'].includes(error.message))throw error
        answers.push({id,rejected:error.message})
        continue
      }
      const delta={id,request,result,changes:store.takeChanges()}
      verify(delta,company)
      deltas.push(delta)
      events[key]={payload:request,result:structuredClone(result)}
      answers.push({id,replay:false,result})
    }
    await append(deltas)
    ready()
    return answers
  }
  return {
    async save(inputs:readonly LotteryInput[]){
      ready()
      requireJournal(inputs.length>0&&inputs.length<=50)
      const commands=inputs.map(input=>{
        const command=structuredClone(input)
        check(command,company)
        requireJournal(JSON.stringify(command).length<=32000)
        return command
      })
      requireJournal(new Set(commands.map(c=>c.operationId)).size===commands.length)
      return queue(async()=>{
        // The private store is never visible outside the lane. On uncertain
        // COMMIT invalidate it, including every waiting caller, until reopened.
        try{return await execute(commands)}catch(error){closed=true;throw error}
      })
    },
    async materialize(){
      return queue(async()=>{
        await append([])
        ready()
        const snapshot=structuredClone(base)
        snapshot.workspaceEvents[stateKey]={payload:'',result:encodeLottery(store.snapshot())}
        validateLotteryTransferState(snapshot.workspaceEvents[stateKey].result)
        return snapshot
      })
    },
    close(){closed=true},
  }
}
