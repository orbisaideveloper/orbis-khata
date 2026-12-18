import { requestStatementRelay } from '../../accounting/api'
import { readRelayCache, saveRelayCache } from './storage'
import { exchange } from './sync'
import { readSource } from './source'
import { rememberRelayStages, type RelayStage } from './status'
import type { Cache } from './model'
const pending=new Map<string,Promise<Cache>>()
export function syncStatements(actor: string,active: ()=>boolean) {
  const existing=pending.get(actor)
  if(existing) return existing
  const stages=new Map<string,RelayStage>()
  const task=exchange({read:()=>readRelayCache(actor),save:async cache=>{if(!active()){throw new Error('SHARE_ACTOR_CHANGED')}
    await saveRelayCache(actor,cache)},request:command=>{if(!active()){throw new Error('SHARE_ACTOR_CHANGED')}
    return requestStatementRelay(actor,command)},source:(scope,rich)=>rich ? readSource(actor,scope,true) : readSource(actor,scope),active,issue:(id,stage)=>stages.set(id,stage)}).finally(()=>{
      pending.delete(actor)
      if (active()) rememberRelayStages(actor,stages)
    })
  pending.set(actor,task)
  return task
}
