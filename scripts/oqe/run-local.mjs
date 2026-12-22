import { spawnSync, execFileSync } from 'node:child_process'
import { writeFileSync, readFileSync, readdirSync, existsSync } from 'node:fs'
import { randomInt } from 'node:crypto'
import { vitestReceipt } from './runner-evidence.mjs'
import { resolve } from 'node:path'

const output = process.argv[2]
if (!output) throw new Error('Usage: node scripts/oqe/run-local.mjs PRIVATE_REPORT BASE_SHA [--release]')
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
const receipt=destination+'.vitest.json'
const changeReceipt=destination+'.change.json'
if ([destination,receipt,changeReceipt,destination+'.oqe-durable-book.json'].some(existsSync)) throw new Error('Use a fresh report path')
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
  ['registry-self-test',node,['--test','scripts/web-e2e/database-register.test.mjs','scripts/oqe/runner-evidence.test.mjs','scripts/oqe/browser-discovery.test.mjs','scripts/web-e2e/test-with-change.test.mjs']],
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
// No hosted service credentials or database URLs are inherited.
const env = Object.fromEntries(['PATH','HOME','TMPDIR','LANG','TZ'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]))
const report = {schema:1,sha,tree,baseline,seed,startedAt:new Date().toISOString(),scope:'LOCAL_ONLY',
  localGate:'INCOMPLETE',releaseGate:'FAIL',results:[],pending:[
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
  }
  const result=spawnSync(command,id==='unit-and-security-regressions'?[...args,...tests]:args,{
    cwd:root,env:id==='changed-code-mapping'?{...env,KHATA_CHANGE_EVIDENCE_FILE:changeReceipt}:env,
    encoding:'utf8',timeout: ['unit-and-security-regressions','typecheck','registered-browser-discovery'].includes(id)?600000:180000,maxBuffer:8*1024*1024})
  let verified=result.status===0&&!result.error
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
