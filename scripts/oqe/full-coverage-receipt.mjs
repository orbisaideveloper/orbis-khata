import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {verifyReport,suites} from '../web-e2e/evidence.mjs'

const read=(path)=>JSON.parse(readFileSync(path,'utf8'))
const locate=(path)=>read(new URL(path,import.meta.url))
const browserRegister=locate('../web-e2e/acceptance.json').scenarios
const databaseRegister=locate('../web-e2e/database-cases.json')
const khataRegister=locate('../web-e2e/khata-database-cases.json')
const androidRegister=locate('../../tests/registry/android-acceptance.json').cases
const nativeRegister=locate('../../tests/registry/native-ui-control-evidence.json').rows
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const canon=(obj)=>Object.fromEntries(Object.entries(obj??{}).sort(([a],[b])=>a.localeCompare(b)))
const equalMap=(a,b)=>!!a&&!!b&&Object.keys(a).length>0&&same(canon(a),canon(b))
const requiredKeys=(o,keys)=>keys.every(k=>o?.[k]===true)

export function auditBrowser(raw){
 const out=Object.keys(suites).map(s=>verifyReport(s,browserRegister.filter(r=>r.suite===s),raw[s]))
 const errors=out.flatMap(r=>r.errors)
 const rows=browserRegister.map(r=>{
   const profiles=out.flatMap(s=>s.findings).filter(x=>x.id===r.id)
   const pass=profiles.filter(x=>x.status==='passed').length
   const good=profiles.length===r.profiles.length&&profiles.every(x=>['passed','skipped'].includes(x.status))
   return {id:r.id,level:'browser',status:good?(pass?'PASS':'NOT_APPLICABLE'):'INCOMPLETE',profiles:profiles.map(x=>({profile:x.project,status:x.status,reason:x.reason}))}
 })
 return {rows,errors,profiles:out.map(r=>({suite:r.name,...r.counts}))}
}

export function auditDatabase({raw,accounting,production,relay,seller,party,local,durable,sourceSha,tree}){
 const errors=[]
 const rows=[]
 const rawAssertions=raw?.testResults?.flatMap(r=>r.assertionResults??[])??[]
 const rec=accounting?.reconciliation??[]
 const browser=rec.find(r=>r.kind==='browser-database'),seed=rec.find(r=>r.kind==='seed-started'),seeded=rec.find(r=>r.kind==='seeded-accounting')
 const accountingOK=raw?.success===true&&rawAssertions.length===databaseRegister.length&&
   new Set(rawAssertions.map(r=>r.title)).size===rawAssertions.length&&
   Array.isArray(accounting?.cases)&&accounting.cases.length===databaseRegister.length&&
   rec.length===3&&Number.isSafeInteger(seed?.seed)&&seed?.seed===seeded?.seed&&seed?.size===seeded?.size&&
   equalMap(browser?.expected,browser?.actual)&&equalMap(seeded?.expected,seeded?.actual)&&equalMap(seeded?.periodExpected,seeded?.periodActual)
 for(const item of databaseRegister){
  const receipt=accounting?.cases?.filter(r=>r.id===item.id&&r.title===item.title&&r.status==='passed')??[]
  const actual=rawAssertions.filter(r=>r.title===item.title&&r.status==='passed')
  rows.push({id:item.id,level:'database',scope:'DISPOSABLE_POSTGRES_AND_BROWSER',status:accountingOK&&receipt.length===1&&actual.length===1?'PASS':'INCOMPLETE'})
 }
 const p=production,s=p?.settlement,c=p?.creditPurchase
 const checks={
 'DB-KHATA-01':p?.id==='DB-KHATA-01'&&equalMap(p.expected,p.posted)&&same(canon(p.expected),canon({cash:'-100000',payable:'-2400000'}))&&same(canon(p.reversed),{cash:'0',payable:'0'})&&p.stockMinor==='500000000',
 'DB-KHATA-02':s?.id==='DB-KHATA-02'&&s.persistedVouchers===3&&s.saleDate==='2025-12-31'&&s.receiptDate==='2026-01-02'&&equalMap(s.yearEnd,{cash:'0',receivable:'37035'})&&equalMap(s.partial,{cash:'13700',receivable:'23335'})&&equalMap(s.reversed,s.yearEnd),
 'DB-KHATA-03':c?.id==='DB-KHATA-03'&&c.persistedVouchers===3&&c.purchaseDate==='2026-09-30'&&c.paymentDate==='2026-10-02'&&c.stockMinor==='2000000'&&equalMap(c.unpaid,{cash:'0',payable:'-13086',purchases:'13086'})&&equalMap(c.partial,{cash:'-2507',payable:'-10579',purchases:'13086'})&&equalMap(c.reversed,c.unpaid),
 'DB-RELAY-01':relay?.id==='DB-RELAY-01'&&relay.passed===true,
 'DB-LOTTERY-SELLER-FINAL-01':seller?.id==='DB-LOTTERY-SELLER-FINAL-01'&&seller.passed===true&&requiredKeys(seller,['draftNotPosted','replay','atomicCorrection','distinctReceipts','ownerScope','atomicCombinedSave','midCommitRollback','mixedVersionLegacyReceipt','negativeStockAllowed','negativeStockReconciled'])&&seller.independentBalancePaise==='55000'&&seller.negativeStockBalancePaise==='8000',
 'DB-PARTY-SHARING-01':party?.id==='DB-PARTY-SHARING-01'&&party.passed===true&&requiredKeys(party,['ownerScope','recipientConsent','revocation','unchangedFinancialData','partyLifecycle']),
 }
 const validLocal=local?.sha===sourceSha&&local?.tree===tree&&local?.localGate==='PASS'&&local.exactTreeUnchanged===true
 const actualGate=id=>validLocal&&local.results?.filter(x=>x.id===id&&x.verdict==='PASS'&&x.exitCode===0).length===1
 checks['DB-RELAY-QA-HTTP-01']=actualGate('isolated-http-security')
 checks['DB-OQE-DURABLE-01']=actualGate('isolated-durable-rpc')&&durable?.id==='DB-OQE-DURABLE-01'&&durable.status==='PASS'&&durable.level==='ISOLATED_FILE_BACKED_PGLITE_RPC'&&requiredKeys(durable,['reopen','retry','conflictRejected','foreignActorRejected'])&&
 same(durable.expected?.entries,durable.actual?.entries)&&durable.expected?.entries?.length===2&&equalMap(durable.expected?.balances,durable.actual?.balances)
 const scopes={'DB-RELAY-QA-HTTP-01':'ISOLATED_HTTP_PROTOCOL','DB-OQE-DURABLE-01':'ISOLATED_FILE_BACKED_PGLITE_RPC','DB-RELAY-01':'ISOLATED_RELAY_PROTOCOL','DB-PARTY-SHARING-01':'ISOLATED_PARTY_POLICY','DB-LOTTERY-SELLER-FINAL-01':'ISOLATED_LEDGER_AND_EDGE_FIXTURE'}
 for(const row of khataRegister)rows.push({id:row.id,level:'database',scope:scopes[row.id]??'DISPOSABLE_POSTGRES',status:checks[row.id]?'PASS':'INCOMPLETE'})
 for(const row of rows)if(row.status!=='PASS')errors.push('MISSING_OR_INVALID_DATABASE_EVIDENCE:'+row.id)
 return {rows,errors}
}

export function createCoveragePlan(){
 return {schema:1,purpose:'Exact case inventory and evidence lanes, not pass claims',
 browser:browserRegister.map(r=>({id:r.id,suite:r.suite,profiles:r.profiles,executor:r.spec,scope:'ISOLATED_BROWSER'})),
 database:[...databaseRegister,...khataRegister].map(r=>({id:r.id,executor:r.spec??'tests/daily-ledger/web-postgres.test.ts',evidence:r.evidence,scope:r.id==='DB-OQE-DURABLE-01'?'ISOLATED_FILE_BACKED_PGLITE_RPC':'ISOLATED_DATABASE_OR_PROTOCOL'})),
 android:androidRegister.map(r=>({id:r.id,status:r.status,flow:r.flow,executor:r.source??null,scope:'ANDROID_ACCEPTANCE_REQUIRES_MATCHING_EXECUTION_RECEIPT'})),
 nativeControls:nativeRegister.map(r=>({id:r.control,hostExecutor:r.hostTest,anchor:r.anchor,assertion:r.assertion,androidAcceptance:r.androidAcceptance,scope:'PHYSICAL_ANDROID_OR_ISOLATED_PROVIDER'}))}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const args=process.argv.slice(2)
 if(args[0]==='--plan'){console.log(JSON.stringify(createCoveragePlan(),null,2));}
 else{
  const [b,d,q,sourceSha,tree,webSourceSha,webTree,webRun,qaRun]=args
  if(!b||!d||!q||![sourceSha,tree,webSourceSha,webTree].every(x=>/^[a-f0-9]{40}$/.test(x??''))||![webRun,qaRun].every(x=>/^[1-9][0-9]*$/.test(x??'')))throw Error('Provide browser dir/database dir/QA dir/QA SHA/tree/web SHA/tree/web run/QA run; caller must authenticate artifact bytes and run provenance')
  const from=(dir,name)=>read(resolve(dir,name))
  const webMeta=from(b,'evidence.json'); if(webMeta.sha!==webSourceSha||webMeta.runUrl!==('https://github.com/orbisaideveloper/orbis-khata/actions/runs/'+webRun)||webMeta.passed!==true)throw Error('WEB_RECEIPT_SOURCE_MISMATCH')
  const browser=auditBrowser(Object.fromEntries(Object.keys(suites).map(s=>[s,from(b,s+'.json')])))
  const database=auditDatabase({raw:from(d,'database.json'),accounting:from(d,'database-evidence.json'),production:from(d,'khata-production.json'),relay:from(d,'relay-policy.json'),seller:from(d,'lottery-row-storage.json'),party:from(d,'party-sharing-policy.json'),local:from(q,'local.json'),durable:from(q,'local.json.oqe-durable-book.json'),sourceSha,tree})
  console.log(JSON.stringify({schema:1,scope:'COVERAGE_RECEIPT_RECONCILIATION_NOT_PHYSICAL_CERTIFICATION',provenance:{browserAndDatabase:{sha:webSourceSha,tree:webTree,run:webRun,scope:'AUTHENTICATED_ARTIFACT_INPUT_REQUIRED'},qaRepository:{sha:sourceSha,tree,run:qaRun,scope:'AUTHENTICATED_ARTIFACT_INPUT_REQUIRED'},sameSource:webSourceSha===sourceSha&&webTree===tree},browser,database,errors:[...browser.errors,...database.errors]},null,2))
  if(browser.errors.length||database.errors.length)process.exitCode=1
 }
}
