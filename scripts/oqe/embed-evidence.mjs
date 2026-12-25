import {readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {resolve} from 'node:path'
import {verifyReport} from '../web-e2e/evidence.mjs'
import {auditBrowser,auditDatabase} from './full-coverage-receipt.mjs'
const [dir,version]=process.argv.slice(2)
if(!dir||!/^[1-9][0-9]*$/u.test(version??''))throw Error('OQE_EVIDENCE_ARGS')
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim()
const sha=git('rev-parse','HEAD'),tree=git('rev-parse','HEAD^{tree}')
const read=name=>JSON.parse(readFileSync(resolve(dir,name),'utf8'))
const local=read('local.json')
const requiredGates=['registry-self-test','populated-host-upgrade','feature-map','changed-code-mapping','control-inventory','registered-browser-discovery','unit-and-security-regressions','typecheck','isolated-http-security','isolated-sql-security','isolated-durable-rpc']
if(local.sha!==sha||local.tree!==tree||local.localGate!=='PASS'||!local.exactTreeUnchanged||local.results?.length!==requiredGates.length||requiredGates.some(id=>local.results.filter(x=>x.id===id&&x.verdict==='PASS').length!==1))throw Error('OQE_STALE_OR_FAILED_LOCAL_RECEIPT')
if(Number(version)>=13){
 const full=read('full-web-db-receipt.json')
 const p=full.provenance
 if(full.schema!==1||full.errors?.length!==0||p?.sameSource!==true||
    [p.browserAndDatabase,p.qaRepository].some(row=>row?.sha!==sha||row.tree!==tree||row.run!==process.env.GITHUB_RUN_ID))throw Error('FULL_COVERAGE_STALE_OR_INCOMPLETE')
 const webMeta=read('full-browser/evidence.json')
 if(webMeta.sha!==sha||webMeta.runUrl!==('https://github.com/orbisaideveloper/orbis-khata/actions/runs/'+process.env.GITHUB_RUN_ID)||webMeta.passed!==true)throw Error('FULL_COVERAGE_WEB_SOURCE_MISMATCH')
 const browserAudit=auditBrowser(Object.fromEntries(['central','ledger','smoke','google'].map(suite=>[suite,read('full-browser/'+suite+'.json')])))
 const dbAudit=auditDatabase({raw:read('full-database/database.json'),accounting:read('full-database/database-evidence.json'),production:read('full-database/khata-production.json'),relay:read('full-database/relay-policy.json'),party:read('full-database/party-sharing-policy.json'),seller:read('full-database/lottery-row-storage.json'),local,durable:read('local.json.oqe-durable-book.json'),sourceSha:sha,tree})
 if(browserAudit.errors.length||dbAudit.errors.length||JSON.stringify(browserAudit)!==JSON.stringify(full.browser)||JSON.stringify(dbAudit)!==JSON.stringify(full.database))throw Error('FULL_COVERAGE_RAW_RECEIPT_MISMATCH')
 const browser=browserAudit.rows.flatMap(row=>row.profiles.map(x=>({id:row.id,profile:x.profile,status:x.status==='passed'?'PASS':'NOT_APPLICABLE'})))
 const database=dbAudit.rows.map(row=>({id:row.id,scope:row.scope,status:row.status}))
 if(browserAudit.rows.some(row=>row.status!=='PASS')||database.some(row=>row.status!=='PASS'))throw Error('FULL_COVERAGE_MISSING_CASE')
 console.log(JSON.stringify({schema:1,scope:'PRE_SIGN_CI_EXACT_SOURCE',sha,tree,versionCode:Number(version),packageId:'com.orbisaideveloper.khata.tablettest',localGate:'PASS',localChecks:local.results.map(row=>row.id),browser,database,coverageScope:'FULL_REGISTERED_BROWSER_DATABASE',runId:process.env.GITHUB_RUN_ID}))
 process.exit(0)
}
const {scenarios}=JSON.parse(readFileSync(new URL('../web-e2e/acceptance.json',import.meta.url),'utf8'))
const scopes={central:['e2e-central/lottery.spec.ts','e2e-central/seller-statement-parity.spec.ts','e2e-central/lottery-results.spec.ts','e2e-central/oqe-controls.spec.ts'],ledger:['e2e-ledger/accounting.spec.ts']}
const browser=[]
for(const [suite,files] of Object.entries(scopes)){
 const required=scenarios.filter(row=>row.suite===suite&&files.includes(row.spec))
 if(files.some(file=>!required.some(row=>row.spec===file)))throw Error('OQE_UNREGISTERED_BROWSER_SCOPE')
 const verified=verifyReport(suite,required,read(suite+'.json'))
 if(verified.errors.length)throw Error('OQE_BROWSER_RECEIPT_FAILED')
 browser.push(...verified.findings.map(row=>({id:row.id,profile:row.project,status:row.status==='passed'?'PASS':'NOT_APPLICABLE'})))
}
console.log(JSON.stringify({schema:1,scope:'PRE_SIGN_CI_EXACT_SOURCE',sha,tree,versionCode:Number(version),packageId:'com.orbisaideveloper.khata.tablettest',localGate:'PASS',localChecks:local.results.map(row=>row.id),browser}))
