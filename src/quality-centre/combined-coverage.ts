import browserRegistry from '../../scripts/web-e2e/acceptance.json'
import databaseRegistry from '../../scripts/web-e2e/database-cases.json'
import khataDatabaseRegistry from '../../scripts/web-e2e/khata-database-cases.json'
import androidRegistry from '../../tests/registry/android-acceptance.json'
import type { readExternalEvidence } from './external-evidence'

type Disposition='PASS'|'FAIL'|'BLOCKED'|'NOT_RUN'|'INCOMPLETE'
type Case={id:string;verdict:string;actual?:unknown}
type IsolatedCase={id:string;status:string;physical:string;checks:readonly {expected:string;actual:string}[]}
const known=(value:string|undefined):Disposition=>['PASS','FAIL','BLOCKED','NOT_RUN','INCOMPLETE'].includes(value??'')?value as Disposition:'NOT_RUN'

// Do not relabel the on-device catalogue. External CI and current Android
// observations remain distinct, so a browser/host receipt never proves physical UI.
export function combinedCoverage(external:ReturnType<typeof readExternalEvidence>,deviceCases:readonly Case[],logicalCases:readonly IsolatedCase[]=[]){
 const source=external.status==='VERIFIED_SOURCE'?external.receipt:undefined
 const browser=browserRegistry.scenarios.map(row=>{
  const profiles=source?.browser.filter(x=>x.id===row.id)??[]
  const states=new Map(profiles.map(x=>[x.profile,x.status]))
  const expected=row.profiles.map(profile=>({profile,status:Object.hasOwn(row.notApplicable??{},profile)?'NOT_APPLICABLE':'PASS'}))
  const complete=profiles.length===expected.length&&expected.every(x=>states.get(x.profile)===x.status)
  return {id:row.id,level:'browser',scope:'ISOLATED_PRE_SIGN_BROWSER',verdict:complete?'PASS':'NOT_RUN',profiles,sourceSha:complete?source?.sha:undefined}
 })
 const database=[...databaseRegistry,...khataDatabaseRegistry].map(row=>{
  const actual=source?.database?.find(x=>x.id===row.id)
  return {id:row.id,level:'database',scope:actual?.scope??'ISOLATED_DATABASE_OR_PROTOCOL',verdict:actual?.status==='PASS'?'PASS':'NOT_RUN',sourceSha:actual?source?.sha:undefined}
 })
 const android=androidRegistry.cases.map(row=>{
  const matches=deviceCases.filter(x=>x.id===row.id)
  const synthetic=logicalCases.filter(x=>x.id===row.id)
  const logical=synthetic.length===1?synthetic[0]:undefined
  const valid=logical?.physical==='NOT_RUN'&&logical.checks.length>0&&logical.checks.every(x=>x.expected===x.actual)
  const isolated=logical?{scope:'ISOLATED_SEEDED_LOGIC',status:logical.status==='PASS'&&!valid?'INCOMPLETE':known(logical.status),checks:logical.checks.length}:synthetic.length>1?{scope:'ISOLATED_SEEDED_LOGIC',status:'INCOMPLETE',checks:0}:null
  return {id:row.id,level:'android',scope:'SIGNED_QA_DEVICE_REPORT',verdict:matches.length===1?known(matches[0].verdict):matches.length>1?'INCOMPLETE':'NOT_RUN',actual:matches.length===1?matches[0].actual:undefined,isolated}
 })
 const cases=[...browser,...database,...android]
 const counts=(rows:typeof cases)=>({total:rows.length,pass:rows.filter(r=>r.verdict==='PASS').length,fail:rows.filter(r=>r.verdict==='FAIL').length,blocked:rows.filter(r=>r.verdict==='BLOCKED').length,incomplete:rows.filter(r=>r.verdict==='INCOMPLETE').length,notRun:rows.filter(r=>r.verdict==='NOT_RUN').length})
 return {schema:1,scope:'COMBINED_DISTINCT_EXECUTION_LANES',source:source?{sha:source.sha,tree:source.tree,runId:source.runId}:null,counts:counts(cases),byLevel:{browser:counts(browser),database:counts(database),android:counts(android)},cases,
  limitation:'CI cases are isolated browser/database proof; not physical Android, real-account, ordinary Play upgrade or release acceptance.'}
}
