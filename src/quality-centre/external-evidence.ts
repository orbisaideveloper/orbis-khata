type BrowserReceipt={id:string;profile:string;status:'PASS'|'NOT_APPLICABLE'}
type Receipt={schema:1;scope:'PRE_SIGN_CI_EXACT_SOURCE';sha:string;tree:string;versionCode:number;packageId:string;localGate:'PASS';localChecks:string[];browser:BrowserReceipt[]}
const hex=(value:unknown)=>typeof value==='string'&&/^[0-9a-f]{40}$/u.test(value)
const safe=(value:unknown)=>typeof value==='string'&&/^[a-zA-Z0-9-]{1,128}$/u.test(value)
export function readExternalEvidence(raw:unknown,fullSha:unknown,version:number|null):{status:'VERIFIED_SOURCE'|'NOT_RUN'|'FAIL';reason?:string;receipt?:Receipt;postSign:'NOT_EMBEDDED'}{
 const absent={status:'NOT_RUN' as const,reason:'NO_EMBEDDED_CI_RECEIPT',postSign:'NOT_EMBEDDED' as const}
 if(typeof raw!=='string'||!raw)return absent
 const fail={status:'FAIL' as const,reason:'INVALID_OR_STALE_CI_RECEIPT',postSign:'NOT_EMBEDDED' as const}
 try{
  if(raw.length>100000||!hex(fullSha)||!Number.isSafeInteger(version))return fail
  const x=JSON.parse(raw) as Receipt
  if(x.schema!==1||x.scope!=='PRE_SIGN_CI_EXACT_SOURCE'||x.sha!==fullSha||!hex(x.tree)||x.versionCode!==version||x.packageId!=='com.orbisaideveloper.khata.tablettest'||x.localGate!=='PASS')return fail
  const required=['registry-self-test','populated-host-upgrade','feature-map','changed-code-mapping','control-inventory','registered-browser-discovery','unit-and-security-regressions','typecheck','isolated-http-security','isolated-sql-security','isolated-durable-rpc']
  const count=x.versionCode>=12?required.length:10
  if(!Array.isArray(x.localChecks)||x.localChecks.length!==count||x.localChecks.some(v=>!safe(v))||new Set(x.localChecks).size!==count||count===11&&required.some(id=>!x.localChecks.includes(id)))return fail
  if(!Array.isArray(x.browser)||!x.browser.length||x.browser.length>500||x.browser.some(b=>!safe(b.id)||!safe(b.profile)||!['PASS','NOT_APPLICABLE'].includes(b.status))||new Set(x.browser.map(b=>b.id+':'+b.profile)).size!==x.browser.length)return fail
  // Reconstruct fields rather than forwarding any unknown untrusted values.
  const receipt:Receipt={schema:1,scope:x.scope,sha:x.sha,tree:x.tree,versionCode:x.versionCode,packageId:x.packageId,localGate:'PASS',localChecks:x.localChecks.map(v=>v),browser:x.browser.map(b=>({id:b.id,profile:b.profile,status:b.status}))}
  return {status:'VERIFIED_SOURCE',receipt,postSign:'NOT_EMBEDDED'}
 }catch{return fail}
}
