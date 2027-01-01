import type { Link } from '../customer-view/relay/model'
import type { inspectLinkCache } from './link-cache-evidence'
import type { RelayPhase } from '../accounting/api'
import { isAcceptedQaLink } from '../customer-view/relay/qa-binding'
import { classifyQaLookupFailure, qaLookupHttpEvidence } from '../customer-view/useMasterPartyLink'
function deliveryEvidence(revision: number, acknowledged: number) {
  if (revision === 0) return 'NO_DELIVERY'
  return revision === acknowledged ? 'ACK_OBSERVED_NOT_CONTENT_VERIFIED' : 'PENDING_NOT_VERIFIED'
}

function failureEvidence(error: unknown, aborted: boolean) {
  const timeout = error instanceof Error && error.message === 'QA_LINK_READ_TIMEOUT'
  if (timeout) return {status: aborted ? 'INCOMPLETE' : 'BLOCKED', reason: 'READ_TIMEOUT'}
  if (aborted) return {status: 'INCOMPLETE', reason: 'CANCELLED'}
  return {status: 'FAIL', reason: classifyQaLookupFailure(error)}
}

export async function inspectApprovedLink(actor:string|null, read:(actor:string,control:{signal:AbortSignal;phase:(phase:RelayPhase)=>void})=>Promise<unknown>, signal:AbortSignal, currentActor?:()=>string|null,readLocal?:(link:Link,signal:AbortSignal)=>ReturnType<typeof inspectLinkCache>,readBaseline?:(link:Link,signal:AbortSignal)=>Promise<Record<string,unknown>>) {
  if(!actor)return {id:'KH-AND-OQE-LINK-READ-01',status:'BLOCKED',reason:'VERIFIED_TEST_SESSION_REQUIRED'}
  if(signal.aborted)return {id:'KH-AND-OQE-LINK-READ-01',status:'INCOMPLETE',reason:'CANCELLED'}
  const started=performance.now()
  const owned = new AbortController()
  const stages:{phase:RelayPhase;elapsedMs:number}[]=[]
  let timer:ReturnType<typeof setTimeout>|undefined
  let listener:(()=>void)|undefined
  let rejectTimeout:((error:Error)=>void)|undefined
  let deadlinePhase:'initial'|'session'|'relay'='initial'
  // A cold central identity service can start after the original 20s total
  // deadline. Give session restoration one bounded startup budget; keep the
  // original 20s bound for actual relay reads. Neither phase retries or
  // bypasses verification, and repeated phase notifications cannot extend it.
  const arm=(ms:number)=>{
    if(timer)clearTimeout(timer)
    timer=setTimeout(()=>{rejectTimeout?.(new Error('QA_LINK_READ_TIMEOUT'));owned.abort()},ms)
  }
  const phase=(value:RelayPhase)=>{
    if(owned.signal.aborted)return
    if(stages.length<16)stages.push({phase:value,elapsedMs:Math.round(performance.now()-started)})
    if(value==='session'&&deadlinePhase==='initial'){
      deadlinePhase='session'
      arm(Math.max(0,45000-(performance.now()-started)))
    }else if(value==='session-ready'&&deadlinePhase==='session'){
      deadlinePhase='relay'
      arm(Math.min(20000,Math.max(0,65000-(performance.now()-started))))
    }
  }
  try{
    const timeout=new Promise<never>((_,reject)=>{rejectTimeout=reject;arm(20000);listener=()=>{reject(new Error('QA_LINK_READ_CANCELLED'));owned.abort()};signal.addEventListener('abort',listener,{once:true})})
    // Only discovery, no invoke/publish/pull/resync/ack and no raw IDs in the report.
    const rows=await Promise.race([read(actor,{signal:owned.signal,phase}),timeout])
    if(currentActor&&currentActor()!==actor)return {id:'KH-AND-OQE-LINK-READ-01',status:'BLOCKED',reason:'ACTOR_CHANGED',stages}
    if(!Array.isArray(rows)||rows.length!==1||!isAcceptedQaLink(rows[0]))return {id:'KH-AND-OQE-LINK-READ-01',status:'FAIL',reason:'APPROVED_LINK_RESPONSE_INVALID',stages}
    let accountBaseline:Record<string,unknown>|undefined
    if(readBaseline){
      arm(20000)
      try{accountBaseline=await Promise.race([readBaseline(rows[0],owned.signal),timeout])}
      catch{accountBaseline={status:signal.aborted?'INCOMPLETE':'BLOCKED',reason:'BASELINE_READ_UNAVAILABLE'}}
      if(currentActor&&currentActor()!==actor)return {id:'KH-AND-OQE-LINK-READ-01',status:'BLOCKED',reason:'ACTOR_CHANGED',stages}
    }
    let localEvidence:Awaited<ReturnType<typeof inspectLinkCache>>|undefined
    if(readLocal&&!owned.signal.aborted){
      // Only a bounded, read-only cache/source check after successful discovery.
      // The raw approved link remains internal; report contains no identifiers.
      arm(8000)
      try{localEvidence=await Promise.race([readLocal(rows[0],owned.signal),timeout])}
      catch{localEvidence={scope:'READ_ONLY_SINGLE_ACTOR_CACHE_AND_SERVER_REVISION',status:signal.aborted?'INCOMPLETE':'BLOCKED',reason:signal.aborted?'CANCELLED':'LOCAL_READBACK_UNAVAILABLE'}}
      if(currentActor&&currentActor()!==actor)return {id:'KH-AND-OQE-LINK-READ-01',status:'BLOCKED',reason:'ACTOR_CHANGED',stages}
    }
    const {outgoing,revision,acknowledged,resync}=rows[0]
    return {id:'KH-AND-OQE-LINK-READ-01',status:'PASS',scope:'APPROVED_LINK_DISCOVERY_ONLY',accepted:true,matchedLinks:1,outgoing,revision,acknowledged,resync,
      delivery:deliveryEvidence(revision,acknowledged),...(localEvidence?{localEvidence}:{}),...(accountBaseline?{accountBaseline}:{}),
      durationMs:Math.round(performance.now()-started),stages}
  }catch(error){
    return {id:'KH-AND-OQE-LINK-READ-01',...failureEvidence(error,signal.aborted),
      http:qaLookupHttpEvidence(error),durationMs:Math.round(performance.now()-started),stages}
  } finally {
    if (timer) { clearTimeout(timer) }
    if (listener) { signal.removeEventListener('abort',listener) }
  }
}
export async function runApprovedLinkReadback(signal:AbortSignal){
  if(import.meta.env.VITE_KHATA_QA_CENTRE!=='true')return {id:'KH-AND-OQE-LINK-READ-01',status:'NOT_RUN',reason:'QA_BUILD_REQUIRED'}
  const {readQualityBuildInfo}=await import('./build-info')
  if(!await readQualityBuildInfo())return {id:'KH-AND-OQE-LINK-READ-01',status:'BLOCKED',reason:'QA_PACKAGE_REQUIRED'}
  const {nativeLocalActor,readNativeStatementSource,readNativeQaLotteryBaseline}=await import('../native-local/runtime')
  const {readRelayCache}=await import('../customer-view/relay/storage')
  const {inspectLinkCache}=await import('./link-cache-evidence')
  const {requestStatementRelay}=await import('../accounting/api')
  const actor=nativeLocalActor()
  return inspectApprovedLink(actor,(participant,control)=>requestStatementRelay(participant,{action:'list'},control),signal,nativeLocalActor,
    async(link,owned)=>{
      if(!actor||owned.aborted||nativeLocalActor()!==actor)return {scope:'READ_ONLY_SINGLE_ACTOR_CACHE_AND_SERVER_REVISION',status:'BLOCKED',reason:'ACTOR_CHANGED'}
      const cache=await readRelayCache(actor)
      if(owned.aborted||nativeLocalActor()!==actor)return {scope:'READ_ONLY_SINGLE_ACTOR_CACHE_AND_SERVER_REVISION',status:'INCOMPLETE',reason:'CANCELLED_OR_ACTOR_CHANGED'}
      return inspectLinkCache(link,cache,(scope,rich)=>readNativeStatementSource(actor,scope,rich),owned)
    },async(link,owned)=>actor?readNativeQaLotteryBaseline(actor,link,owned):{status:'BLOCKED',reason:'VERIFIED_TEST_SESSION_REQUIRED'})
}
