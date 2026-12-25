import {readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {resolve} from 'node:path'
import {verifyReport} from '../web-e2e/evidence.mjs'
const [dir,version]=process.argv.slice(2)
if(!dir||!/^[1-9][0-9]*$/u.test(version??''))throw Error('OQE_EVIDENCE_ARGS')
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim()
const sha=git('rev-parse','HEAD'),tree=git('rev-parse','HEAD^{tree}')
const read=name=>JSON.parse(readFileSync(resolve(dir,name),'utf8'))
const local=read('local.json')
const requiredGates=['registry-self-test','populated-host-upgrade','feature-map','changed-code-mapping','control-inventory','registered-browser-discovery','unit-and-security-regressions','typecheck','isolated-http-security','isolated-sql-security','isolated-durable-rpc']
if(local.sha!==sha||local.tree!==tree||local.localGate!=='PASS'||!local.exactTreeUnchanged||local.results?.length!==requiredGates.length||requiredGates.some(id=>local.results.filter(x=>x.id===id&&x.verdict==='PASS').length!==1))throw Error('OQE_STALE_OR_FAILED_LOCAL_RECEIPT')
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
