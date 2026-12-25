import plan from '../../tests/registry/qa-followup-acceptance.json'
import androidRegistry from '../../tests/registry/android-acceptance.json'
import nativePlan from '../../scripts/oqe/native-android-cases.json'
import type { combinedCoverage } from './combined-coverage'
import type { runLinkFollowup } from './link-followup'

const routeInstructions:Record<string,string>={
 EXISTING_MAIN_ORDINARY_EMULATOR_RECEIPT:'Prior Main ordinary emulator receipt is a separate scope, not a V14 device result.',
 ORDINARY_PLAY_DEVICE:'Prior ordinary V33→V37 on-device Play update verified; no Test package Play prompt expected.',
 ISOLATED_AUTHENTICATED_ANDROID:'Use only a reserved isolated test profile or native QA fixture. Prove exact physical/authenticated portions separately; never write primary books.',
 APPROVED_LINK_AND_LEDGER:'Use only previously approved dedicated test link and separate sender/recipient. Capture before/after ledger, cached content and ACK; no automatic invite, new link or publication from Run All.',
 REAL_DEVICE_UI_PERFORMANCE:'On a disposable test device check actual viewport, system font, language, IME, accessibility, rotation and relevant operation timings. Synthetic host evidence is not physical proof.',
 REAL_BACKUP_CONSENT:'Ordinary tablet manual backup is observed; verify encrypted content and restore only to a separate disposable QA destination. Do not restore over retained books.',
 CROSS_BROWSER_ENGINES:'Run the same registered browser journeys on Firefox and WebKit as well as Chromium; requires available engines or approved CI.',
 DESTRUCTIVE_HISTORY_ACCEPTANCE:'Exercise cancel and confirm only on a disposable synthetic fixture archive; never clear retained owner QA history.',
 INTENTIONALLY_DISABLED_SYNC:'BLOCKED by owner policy. Sync v2 must remain disabled until separate explicit approval.',
 HISTORICAL_UNRECOVERABLE_RECEIPT:'Original missing receipt cannot be recreated. Preserve and validate original contents and report historical execution as incomplete.',
 QA_SESSION_READBACK_LOCAL_FIX:'Current signed QA Run All must revalidate bounded authenticated link discovery; no retries or unauthorized writes.',
}
type Combined=ReturnType<typeof combinedCoverage>
type Observed={id:string;verdict:string;isolated?:unknown;actual?:unknown}
const externalProof=(route:string)=>route==='EXISTING_MAIN_ORDINARY_EMULATOR_RECEIPT'?{
 scope:'PRIOR_ORDINARY_DEBUG_EMULATOR',source:'1c7d5a5a4de1175153ec1d04e1ea840187e25b14',runId:'51726548402',artifact:'17825516815',
 verdict:'SCOPED_PRIOR_EVIDENCE',countsAsCurrentPass:false
}:route==='ORDINARY_PLAY_DEVICE'?{
 scope:'PRIOR_ORDINARY_PLAY_V33_TO_V37',observedAtIST:'2026-12-25 17:17–17:26',versionFrom:33,versionTo:37,
 verdict:'SCOPED_PRIOR_EVIDENCE',countsAsCurrentPass:false
}:route==='REAL_BACKUP_CONSENT'?{
 scope:'PRIOR_ORDINARY_MANUAL_DRIVE_BACKUP_ONLY',observedAtIST:'2026-12-25 17:11',verdict:'PARTIAL',countsAsCurrentPass:false
}:null

function record(x:unknown):Record<string,unknown>{return x&&typeof x==='object'&&!Array.isArray(x)?x as Record<string,unknown>:{}}
function nativeRepositoryEvidence(native:unknown,fixture:string|null|undefined){
 if(!fixture)return null
 const receipt=record(native),ownership=record(receipt.ownership),repository=record(receipt.repositoryFixtures),results=record(repository.results)
 const header={scope:'ISOLATED_NATIVE_REPOSITORY_SUBCASE',fixture,physical:'NOT_RUN'}
 if(receipt.scope!=='NATIVE_SQLCIPHER_ISOLATED_DAILY_LEDGER'||receipt.cleanup!=='PASS'||ownership.qaHandlesRemaining!==0||ownership.primaryOwnershipUnchanged!==true||
    receipt.currentRun!=='PASS'||repository.schema!==1||repository.scope!=='SYNTHETIC_REPOSITORY_ONLY'||repository.authenticatedUi!=='NOT_VERIFIED'||repository.status!=='PASS')return {...header,status:'NOT_RUN'}
 const checks=(name:string)=>record(record(results[name]).checks)
 const hash=(value:unknown)=>typeof value==='string'&&/^[a-f0-9]{64}$/u.test(value)
 const hashes=(value:unknown,count:number)=>Array.isArray(value)&&value.length===count&&value.every(hash)
 const khata=checks('khata'),lottery=checks('lottery'),business=checks('business')
 const validKhata=record(results.khata).status==='PASS'&&khata.billed==='20000'&&khata.received==='8000'&&khata.closing==='12000'&&hashes(khata.digests,2)
 const validLottery=record(results.lottery).status==='PASS'&&lottery.cashPaise==='2000'&&lottery.bankPaise==='3000'&&lottery.sales===1&&lottery.payments===1&&hashes(lottery.digests,1)
 const validBusiness=record(results.business).status==='PASS'&&business.masters===3&&business.restored===12&&business.cash==='0'&&hash(business.digest)
 const base=receipt.checks
 const validBase=Array.isArray(base)&&base.length===6&&new Set(base.map(r=>record(r).id)).size===6&&base.every(r=>typeof record(r).expected==='string'&&record(r).expected===record(r).actual)
 const valid=(!fixture.includes('khata:')||validKhata)&&(!fixture.includes('lottery:')||validLottery)&&(!fixture.includes('business:')||validBusiness)&&(!fixture.includes('nativeLedger:')||validBase)
 return {...header,status:valid?'PASS_SCOPED':'INCOMPLETE'}
}

export function followupAcceptance(combined?:Pick<Combined,'cases'>,linkedFixtures?:Awaited<ReturnType<typeof runLinkFollowup>>,native?:unknown){
 const ids=plan.cases.map(row=>row.id)
 const registry=new Map(androidRegistry.cases.map(row=>[row.id,row]))
 const nativeRoutes=new Map(nativePlan.cases.map(row=>[row.id,row]))
 const nativeIds=plan.cases.filter(row=>row.route==='ISOLATED_AUTHENTICATED_ANDROID').map(row=>row.id)
 const validNative=nativeIds.length===19&&nativeRoutes.size===19&&nativeIds.every(id=>nativeRoutes.get(id)?.requiredFlow===registry.get(id)?.flow)
 const mappingValid=validNative&&ids.length===43&&new Set(ids).size===43&&plan.cases.every(row=>registry.has(row.id)&&Object.hasOwn(routeInstructions,row.route))
 const observed=new Map<string,Observed[]>()
 for(const row of combined?.cases??[]){const list=observed.get(row.id)??[];list.push(row);observed.set(row.id,list)}
 const rows=plan.cases.map(row=>{
  const current=observed.get(row.id)??[]
  const linked=linkedFixtures?.filter(f=>f.id===row.id)??[]
  return {...row,currentDeviceVerdict:current.length===1?current[0].verdict:current.length>1?'INCOMPLETE':'NOT_RUN',
   isolated:current.length===1&&'isolated' in current[0]?current[0].isolated:null,
   nativeRepository:nativeRepositoryEvidence(native,nativeRoutes.get(row.id)?.fixture),
   linkFixture:linked.length===1?{scope:linked[0].scope,status:linked[0].status,physical:linked[0].physical,checks:linked[0].checks.length}:linked.length>1?{status:'INCOMPLETE',physical:'NOT_RUN'}:null,
   priorEvidence:externalProof(row.route),nextRequired:routeInstructions[row.route],requiredFlow:registry.get(row.id)?.flow??''}
 })
 const priorScoped=rows.filter(row=>row.priorEvidence?.verdict==='SCOPED_PRIOR_EVIDENCE').length
 return {schema:1,scope:'V13_FOLLOWUP_PLAN_DISTINCT_FROM_CURRENT_EXECUTION',baseline:plan.baseline,
  mappingValid,priorScoped,remainingBeforeCurrentRun:rows.length-priorScoped,rows}
}
