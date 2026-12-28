import { verifyUpgrade } from './upgrade-matrix.mjs'
import {requiredLocalGates} from './local-gates.mjs'
import { spawnSync, execFileSync } from 'node:child_process'
import { writeFileSync, readFileSync, readdirSync, existsSync } from 'node:fs'
import { randomInt } from 'node:crypto'
import { vitestReceipt } from './runner-evidence.mjs'
import { registeredTests } from './regression-registry.mjs'
import { partitionRegressionTests,verifyRegressionShards } from './regression-shards.mjs'
import { resolve } from 'node:path'

const output = process.argv[2]
if (!output) throw new Error('Usage: node scripts/oqe/run-local.mjs PRIVATE_REPORT BASE_SHA [--release] [--isolated-regressions]')
const git = (...args) => execFileSync('git',args,{encoding:'utf8'}).trim()
const root = git('rev-parse','--show-toplevel')
const destination = resolve(output)
if (destination === root || destination.startsWith(root + '/')) throw new Error('Report must be outside the source tree')
const exactTree = () => {
  if (git('diff','--name-only') || git('ls-files','--others','--exclude-standard')) throw new Error('Stage the exact candidate before running')
  return git('write-tree')
}
const sha = git('rev-parse','HEAD'), tree = exactTree()
const baseline=process.argv[3]
if (!/^[a-f0-9]{40}$/u.test(baseline??'')) throw new Error('Supply an exact reviewed base commit')
git('merge-base','--is-ancestor',baseline,sha)
const seed = randomInt(1,1000000)
const node = process.execPath
const isolatedRegressions=process.argv.includes('--isolated-regressions')
const receipt=destination+'.vitest.json'
const changeReceipt=destination+'.change.json'
const shardManifest=destination+'.vitest-shards.json'
if ([destination,destination+'.upgrade.json',receipt,changeReceipt,shardManifest,destination+'.oqe-durable-book.json'].some(existsSync)) throw new Error('Use a fresh report path')
let tests = [...readdirSync(resolve(root,'src/quality-centre')).filter(name=>/\.test\.tsx?$/u.test(name)).sort().map(name=>'src/quality-centre/'+name),
    'src/customer-view/MasterPartyLink.test.tsx','src/customer-view/relay/LotteryRelayLedger.test.tsx',
    'src/customer-view/relay/storage.test.ts','src/customer-view/relay/sync.test.ts',
    'src/lottery/seller-single-save.test.tsx','src/lottery/seller-recovery-phone.test.ts',
    'src/native-local/runtime.test.ts','src/accounting/api-boundaries.test.ts',
    'src/daily-ledger/journal.test.ts','src/daily-ledger/budget.test.ts',
    'src/accounting/PartyLedger.test.tsx','src/accounting/ledger-export.test.ts',
    'src/native-local/seller-posted-customer-statement.test.ts','src/lottery/SellerRecoveryActions.test.tsx',
    'tests/daily-ledger/oqe-native-fixture.test.ts','tests/android/khata-test-signing-preflight.test.ts']
const plan = [
  ['quality-static-preflight',node,['scripts/oqe/quality-static-preflight.mjs']],
  ['registry-self-test',node,['--test','scripts/web-e2e/database-register.test.mjs','scripts/oqe/runner-evidence.test.mjs','scripts/oqe/browser-discovery.test.mjs','scripts/web-e2e/test-with-change.test.mjs','scripts/oqe/product-parity.test.mjs','scripts/oqe/full-coverage-receipt.test.mjs','scripts/oqe/regression-registry.test.mjs','scripts/oqe/regression-shards.test.mjs','scripts/oqe/native-provider-contract.test.mjs','scripts/oqe/dependency-compat.test.mjs','scripts/oqe/upgrade-matrix.test.mjs','scripts/oqe/ordinary-upgrade-preflight.test.mjs','scripts/oqe/workspace-read-evidence.test.mjs','scripts/oqe/quality-static-preflight.test.mjs','scripts/oqe/local-gates.test.mjs','scripts/oqe/workspace-contrast.test.mjs']],
  ['populated-host-upgrade',node,['scripts/oqe/upgrade-matrix.mjs',destination+'.upgrade.json']],
  ['feature-map',node,['scripts/web-e2e/check-register.mjs']],
  ['changed-code-mapping',node,['scripts/web-e2e/test-with-change.mjs',baseline]],
  ['control-inventory',node,['scripts/web-e2e/inventory.mjs']],
  ['registered-browser-discovery',node,['scripts/oqe/browser-discovery.mjs']],
  ['unit-and-security-regressions',node,['node_modules/vitest/vitest.mjs','run','--maxWorkers=1','--testTimeout=15000',
    '--reporter=default','--reporter=json','--outputFile.json='+receipt]],
  ['typecheck',node,['node_modules/typescript/bin/tsc','-b']],
  ['isolated-http-security',node,['scripts/verify-qa-private-http.mjs']],
  ['isolated-sql-security',node,['scripts/verify-qa-private-sql.mjs']],
  ['isolated-durable-rpc',node,['scripts/oqe/durable-book.mjs',String(seed),destination+'.oqe-durable-book.json']],
]
if(JSON.stringify(plan.map(([id])=>id))!==JSON.stringify(requiredLocalGates))throw Error('OQE_LOCAL_GATE_PLAN_DRIFT')
// No hosted service credentials or database URLs are inherited.
const env = Object.fromEntries(['PATH','HOME','TMPDIR','LANG','TZ'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]))
const report = {schema:1,sha,tree,baseline,seed,startedAt:new Date().toISOString(),scope:'LOCAL_ONLY',
  runnerProfile:isolatedRegressions?'ISOLATED_SEQUENTIAL_BATCHES':'STANDARD',localGate:'INCOMPLETE',releaseGate:'FAIL',results:[],pending:[
    'full-registered-browser-and-native-PostgreSQL','signed-populated-upgrade','physical-Android-and-actual-PDF',
    'existing-approved-hosted-link-delivery-ACK','full-feature-acceptance-coverage']}
const save=()=>writeFileSync(destination,JSON.stringify(report,null,2)+'\n',{mode:0o600})
save()
for (const [id,command,args] of plan) {
  process.stdout.write(id+' ... ')
  const start=Date.now()
  if(id==='unit-and-security-regressions'){
    const added=git('diff','--name-only',baseline,'--').split('\n').filter(path=>/^(src|tests|vendor)\/[\w./-]+\.test\.[cm]?[jt]sx?$/u.test(path)&&existsSync(resolve(root,path)))
    tests=[...new Set([...tests,...added])].sort()
    if(existsSync(changeReceipt)){
      const mapped=JSON.parse(readFileSync(changeReceipt,'utf8'))
      if(mapped.sha!==sha||mapped.base!==baseline||mapped.errors.length)throw Error('STALE_CHANGE_RECEIPT')
      tests=[...new Set([...tests,...mapped.tests])].sort()
    }
    tests=registeredTests(baseline,tests)
    if(isolatedRegressions){
      const shards=[]
      const manifest=[]
      const groups=partitionRegressionTests(tests)
      for(const [index,group] of groups.entries()){
        const file=destination+'.vitest-shard-'+String(index+1)+'.json'
        if(existsSync(file))throw Error('OQE_STALE_SHARD_RECEIPT')
        const started=Date.now()
        const budget=900000-(started-start)
        const result=budget>0?spawnSync(command,[...args.filter(a=>!a.startsWith('--outputFile.json=')),'--outputFile.json='+file,...group],{
          cwd:root,env,encoding:'utf8',timeout:Math.min(600000,budget),maxBuffer:8*1024*1024}):{status:null,error:{code:'TOTAL_BUDGET_EXCEEDED'}}
        let raw=null
        try{raw=JSON.parse(readFileSync(file,'utf8'))}catch{/* missing evidence fails closed */}
        const shard={tests:group,exitCode:result.status,error:result.error?.code??null,report:raw}
        shards.push(shard)
        const valid=result.status===0&&!result.error&&vitestReceipt(raw,group,root)
        manifest.push({ordinal:index+1,tests:group,reportFile:file,status:valid?'PASS':'FAIL',durationMs:Date.now()-started,exitCode:result.status,error:shard.error})
        process.stdout.write('\nRegression shard '+(index+1)+'/'+groups.length+' '+manifest.at(-1).status+'\n')
        if(result.stdout)process.stdout.write(result.stdout)
        if(result.stderr)process.stdout.write(result.stderr)
        writeFileSync(shardManifest,JSON.stringify({schema:1,scope:'ACTUAL_SEQUENTIAL_SHARD_RECEIPTS',sha,tree,expected:tests,manifest},null,2)+'\n',{mode:0o600})
      }
      const verified=verifyRegressionShards(shards,tests,root)
      report.results.push({id,verdict:verified?'PASS':'FAIL',exitCode:verified?0:1,signal:null,error:null,durationMs:Date.now()-start,
        evidence:{scope:'ACTUAL_SEQUENTIAL_SHARDS',count:manifest.length,files:tests.length,passedTests:shards.reduce((sum,s)=>sum+(s.report?.numPassedTests??0),0),manifest:shardManifest}})
      process.stdout.write('Regression aggregate '+(verified?'PASS':'FAIL')+'\n');save();continue
    }
  }
  const result=spawnSync(command,id==='unit-and-security-regressions'?[...args,...tests]:args,{
    cwd:root,env:id==='changed-code-mapping'?{...env,KHATA_CHANGE_EVIDENCE_FILE:changeReceipt}:env,
    encoding:'utf8',timeout: ['populated-host-upgrade','unit-and-security-regressions','typecheck','registered-browser-discovery'].includes(id)?600000:180000,maxBuffer:8*1024*1024})
  let verified=result.status===0&&!result.error
  if(id==='populated-host-upgrade'&&verified){
    try {verifyUpgrade(destination+'.upgrade.json',sha,tree)}
    catch(error){verified=false;console.error(error.message)}
  }
  if (id==='unit-and-security-regressions'&&verified) {
    try {verified=vitestReceipt(JSON.parse(readFileSync(receipt,'utf8')),tests,root)} catch {verified=false}
  }
  const verdict=verified?'PASS':'FAIL'
  report.results.push({id,verdict,exitCode:result.status,signal:result.signal,error:result.error?.code??null,durationMs:Date.now()-start})
  process.stdout.write(verdict+'\n')
  if (result.stdout) process.stdout.write(result.stdout)
  if (result.stderr) process.stderr.write(result.stderr)
  save()
}
let unchanged=false
try {unchanged=exactTree()===tree&&git('rev-parse','HEAD')===sha} catch {/* fail closed */}
report.localGate=unchanged&&report.results.length===plan.length&&report.results.every(row=>row.verdict==='PASS')?'PASS':'FAIL'
report.exactTreeUnchanged=unchanged
report.finishedAt=new Date().toISOString()
save()
process.exitCode=report.localGate==='PASS'&&!process.argv.includes('--release')?0:1
