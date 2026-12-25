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

export async function inspectApprovedLink(actor:string|null, read:(actor:string,control:{signal:AbortSignal;phase:(phase:RelayPhase)=>void})=>Promise<unknown>, signal:AbortSignal, currentActor?:()=>string|null) {
  if(!actor)return {id:'KH-AND-OQE-LINK-READ-01',status:'BLOCKED',reason:'VERIFIED_TEST_SESSION_REQUIRED'}
  if(signal.aborted)return {id:'KH-AND-OQE-LINK-READ-01',status:'INCOMPLETE',reason:'CANCELLED'}
  const started=performance.now()
  const owned = new AbortController()
  const stages:{phase:RelayPhase;elapsedMs:number}[]=[]
  const phase=(value:RelayPhase)=>{if(!owned.signal.aborted&&stages.length<16)stages.push({phase:value,elapsedMs:Math.round(performance.now()-started)})}
  let timer:ReturnType<typeof setTimeout>|undefined
  let listener:(()=>void)|undefined
  try{
    const timeout=new Promise<never>((_,reject)=>{timer=setTimeout(()=>{reject(new Error('QA_LINK_READ_TIMEOUT'));owned.abort()},20000);listener=()=>{reject(new Error('QA_LINK_READ_CANCELLED'));owned.abort()};signal.addEventListener('abort',listener,{once:true})})
    // Only discovery, no invoke/publish/pull/resync/ack and no raw IDs in the report.
    const rows=await Promise.race([read(actor,{signal:owned.signal,phase}),timeout])
    if(currentActor&&currentActor()!==actor)return {id:'KH-AND-OQE-LINK-READ-01',status:'BLOCKED',reason:'ACTOR_CHANGED',stages}
    if(!Array.isArray(rows)||rows.length!==1||!isAcceptedQaLink(rows[0]))return {id:'KH-AND-OQE-LINK-READ-01',status:'FAIL',reason:'APPROVED_LINK_RESPONSE_INVALID',stages}
    const {outgoing,revision,acknowledged,resync}=rows[0]
    return {id:'KH-AND-OQE-LINK-READ-01',status:'PASS',scope:'APPROVED_LINK_DISCOVERY_ONLY',accepted:true,matchedLinks:1,outgoing,revision,acknowledged,resync,
      delivery:deliveryEvidence(revision,acknowledged),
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
  const {nativeLocalActor}=await import('../native-local/runtime')
  const {requestStatementRelay}=await import('../accounting/api')
  return inspectApprovedLink(nativeLocalActor(),(actor,control)=>requestStatementRelay(actor,{action:'list'},control),signal,nativeLocalActor)
}
