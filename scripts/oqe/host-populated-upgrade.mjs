import {requireHistory} from './upgrade-matrix.mjs'
// Host-only populated cross-version source test. No Android signing or hardware claims.
import {execFileSync,spawnSync} from 'node:child_process'
import {vitestReceipt} from './runner-evidence.mjs'
import {readFileSync,copyFileSync,mkdirSync,mkdtempSync,rmSync,symlinkSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname,join,resolve} from 'node:path'
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim()
const candidate=git('rev-parse','HEAD'),root=git('rev-parse','--show-toplevel'),baseline=process.argv[2]
if(!/^[a-f0-9]{40}$/u.test(baseline??''))throw Error('HOST_UPGRADE_EXACT_BASE_REQUIRED')
requireHistory(baseline,candidate)
const tree=git('rev-parse',candidate+'^{tree}'),baselineTree=git('rev-parse',baseline+'^{tree}')
if(git('status','--porcelain'))throw Error('HOST_UPGRADE_CLEAN_CANDIDATE_REQUIRED')
const dir=mkdtempSync(join(tmpdir(),'khata-host-upgrade-'))
const old=join(dir,'baseline'),fixtureDir=join(dir,'data'),test='tests/lottery/host-populated-upgrade.test.ts'
const env=Object.fromEntries(['PATH','HOME','TMPDIR','LANG','TZ'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]))
mkdirSync(fixtureDir)
let created=false
try {
  git('worktree','add','--detach',old,baseline);created=true
  if(execFileSync('git',['-C',old,'rev-parse','HEAD^{tree}'],{encoding:'utf8'}).trim()!==baselineTree)throw Error('HOST_UPGRADE_BASELINE_TREE_MISMATCH')
  mkdirSync(dirname(join(old,test)),{recursive:true})
  copyFileSync(join(root,test),join(old,test)) // test-only harness, never touches original product sources
  symlinkSync(resolve(root,'node_modules'),join(old,'node_modules'),'dir')
  const phases=[]
  for(const [phase,cwd] of [['seed',old],['verify',root],['rollback',old]]){
    const report=join(dir,phase+'.json')
    const result=spawnSync(process.execPath,[join(root,'node_modules/vitest/vitest.mjs'),'run','--maxWorkers=1','--testTimeout=30000','--reporter=default','--reporter=json','--outputFile.json='+report,test],{
      cwd,env:{...env,KHATA_HOST_UPGRADE_BASELINE:baseline,KHATA_HOST_UPGRADE_PHASE:phase,KHATA_HOST_UPGRADE_DIR:fixtureDir},stdio:'inherit',timeout:180000
    })
    if(result.status!==0||result.error)throw Error('HOST_UPGRADE_'+phase.toUpperCase()+'_FAILED')
    const receipt=JSON.parse(readFileSync(report,'utf8'))
    if(!vitestReceipt(receipt,[test],cwd)||receipt.numPassedTests!==1)throw Error('HOST_UPGRADE_PHASE_EVIDENCE_INVALID')
    phases.push(phase)
  }
  if(git('status','--porcelain')||git('rev-parse','HEAD^{tree}')!==tree)throw Error('HOST_UPGRADE_SOURCE_CHANGED')
  console.log(JSON.stringify({status:'PASS',scope:'HOST_SQLITE_SOFTWARE_AES_SOURCE_UPGRADE',baseline,baselineTree,candidate,tree,phases,isolatedSynthetic:true,rollbackSourceReadback:true,businessLegacyReadback:true,businessLifecycleIsolatedRestore:true,signedAndroid:'NOT_VERIFIED'}))
} finally{
  if(created)git('worktree','remove','--force',old)
  rmSync(dir,{recursive:true,force:true})
}
