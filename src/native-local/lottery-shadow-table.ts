// Fixture-only entry point, intentionally unreachable from app routes.
// The host must read and write v2 in the supplied transaction and verify
// the exact actor + company baseline. No general-purpose command batching.
import { createLotteryAccountingService, serialize } from '../../vendor/foundation-lottery/runtime/lottery-accounting-service.js'
import { createLotteryStore, decodeLottery, encodeLottery } from '../lottery/domain-store'
import { executeSellerCommand, isSellerTableMethod } from '../lottery/service'
import { nativeLotteryInput, type LotteryInput } from '../lottery/protocol'
import type { DeviceLocalSnapshot } from '../demo/store'
import { readShadow, recordOperation, type ShadowScope } from './lottery-shadow'

type Checkpoint = {
  register?:()=>Promise<void>
  read:()=>Promise<{v2:DeviceLocalSnapshot;revision:number}>
  write:(v2:DeviceLocalSnapshot,revision:number)=>Promise<void>
}
type Command = LotteryInput & {operationId:string}
const stateKey='android-lottery:state'

function validate(scope:ShadowScope, input:LotteryInput):asserts input is Command {
  if (!nativeLotteryInput(input)||!input.operationId||!isSellerTableMethod(input.method)) throw Error('SHADOW_COMMAND')
  const bill=input.method==='saveDailySellerWithReceipt'?input.payload.bill:input.payload
  if (!bill||typeof bill!=='object'||!('organizationId' in bill)||bill.organizationId!==scope.company||
      !('partyId' in bill)||!bill.partyId) throw Error('SHADOW_SCOPE')
  if (input.method==='recordPayment' && input.payload.direction!=='RECEIPT') throw Error('SHADOW_DIRECTION')
}

async function execute(scope:ShadowScope, checkpoint:Checkpoint, commands:readonly LotteryInput[]) {
  scope.assertActive()
  const {v2,revision}=await checkpoint.read()
  const head=await readShadow(scope,'meta','head')
  if ((head?.version??'0')!==String(revision)) throw Error('SHADOW_STALE')
  const events={...v2.workspaceEvents}
  const state=decodeLottery(events[stateKey]?.result??{})
  if (!state.foundationAccountingOrganization?.some((org:{id:string})=>org.id===scope.company)) throw Error('SHADOW_COMPANY')
  const store=createLotteryStore(state)
  const service=createLotteryAccountingService({prisma:store.client,now:()=>new Date(),preserveCorrectionRates:false})
  const answers=[]
  let next=revision
  for (const input of commands) {
    scope.assertActive()
    validate(scope,input)
    const id=input.operationId
    const key='android-lottery:receipt:'+id
    const prior=events[key]
    const request=JSON.stringify(input)
    const shadow=await readShadow(scope,'receipt',id)
    if (prior) {
      if (prior.payload!==request) throw Error('IDEMPOTENCY_CONFLICT')
      if (shadow && JSON.stringify(shadow.value)!==JSON.stringify({request,result:prior.result})) throw Error('SHADOW_RECEIPT')
      answers.push({id,result:structuredClone(prior.result),replay:true})
      continue
    }
    if (shadow) throw Error('SHADOW_MISSING_V2_RECEIPT')
    let result
    try {
      result=serialize(await store.client.$transaction(()=>executeSellerCommand(store,service,input,scope.actor)))
    } catch (error) {
      // Only known domain rejections are independent. Storage or uncertain
      // failures abort the entire experiment without exposing a success.
      if (!(error instanceof Error) || !['SELLER_FINAL_INVALID','SELLER_FINAL_CONFLICT'].includes(error.message)) throw error
      answers.push({id,rejected:error.message})
      continue
    }
    if(next===revision) await checkpoint.register?.()
    await recordOperation(scope,++next,id,request,result,store.takeChanges())
    events[key]={payload:request,result:structuredClone(result)}
    answers.push({id,result,replay:false})
  }
  if (next!==revision) {
    events[stateKey]={payload:'',result:encodeLottery(store.snapshot())}
    await checkpoint.write({...v2,workspaceEvents:events},next)
  }
  scope.assertActive()
  return answers
}

export function isolatedTableWriter(scope:ShadowScope,checkpoint:Checkpoint) {
  let tail=Promise.resolve()
  let waiting=0
  return async (inputs:readonly LotteryInput[])=>{
    if (waiting>=10 || !inputs.length || inputs.length>50) throw Error('SHADOW_LIMIT')
    const commands=structuredClone(inputs)
    waiting++
    try {
      const result=tail.then(()=>scope.db.transaction(()=>execute(scope,checkpoint,commands)))
      tail=result.then(()=>undefined,()=>undefined)
      const answers=await result
      scope.assertActive()
      return answers
    } finally { waiting-- }
  }
}

// One explicit table per ordered native operation. Unrelated clicks never share a
// transaction. Only a fixture owning the enrolled port can supply this boundary.
export function checkpointTable(scope:Omit<ShadowScope,'assertActive'>,
  boundary:typeof import('./runtime').withFixtureCheckpoint) {
  let queued=0
  return async (inputs:readonly LotteryInput[])=>{
    if(queued>=10 || !inputs.length || inputs.length>50) throw Error('SHADOW_LIMIT')
    const commands=structuredClone(inputs)
    queued++
    try {
      return await boundary(scope.db,scope.actor,async(check,read,write)=>{
        const current={...scope,assertActive:check}
        const checkpoint:Checkpoint={
          async read(){
            const v2=await read()
            const head=await readShadow(current,'meta','head')
            const revision=Number(head?.version??0)
            if(head){
              const value=head.value as {revision:number;id:string}
              if(!Number.isSafeInteger(revision)||revision<1||value?.revision!==revision) throw Error('SHADOW_HEAD')
              const receipt=v2.workspaceEvents['android-lottery:receipt:'+value.id]
              const record=await readShadow(current,'receipt',value.id)
              if(!receipt||record?.version!==head.version||
                JSON.stringify(record.value)!==JSON.stringify({request:receipt.payload,result:receipt.result}))
                throw Error('SHADOW_BASELINE')
            }
            return {v2,revision}
          },
          async register(){
            check()
            await current.db.run("INSERT INTO local_companies(actor_id,company_id,created_at) VALUES(?,?,?) ON CONFLICT(actor_id,company_id) DO NOTHING",
              [current.actor,current.company,new Date().toISOString()])
          },
          write,
        }
        return current.db.transaction(()=>execute(current,checkpoint,commands))
      })
    } finally {queued--}
  }
}
