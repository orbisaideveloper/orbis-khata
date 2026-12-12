import assert from 'node:assert/strict'
import test from 'node:test'
import { digest, json } from './objects.mjs'
import { makeHostedReport, selectHosted } from './hosted-report.mjs'
import { planReport } from './report.mjs'

const head='b'.repeat(40), base='a'.repeat(40), tree='c'.repeat(40), trustedWorkflow='d'.repeat(40)
const repo='orbisaideveloper/orbis-khata', path='.github/workflows/latest-source-recovery.yml'
const expected={head,tree,trustedWorkflow}
const completed={status:'completed',conclusion:'success'}
const source={tree:value=>value===head?tree:'e'.repeat(40),workflow:()=>trustedWorkflow,ancestor:()=>true}
function metadata() {
  const repository={full_name:repo,id:999}
  const run={...completed,id:1,workflow_id:443547506,run_attempt:2,event:'push',head_branch:'main',
    path,repository,head_repository:repository,head_sha:head}
  const job={...completed,run_id:1,run_attempt:2,head_sha:head}
  const steps=['Check scope and install locked tooling without lifecycle scripts','Verify exact push range (report only)',
    'Keep the exact report outcome','Keep pilot reports separate from the source archive'].map(name=>({name,...completed}))
  return {run,jobs:[{...job,name:'OLAB architecture snapshot (report-only pilot)',steps},{...job,name:'export'}],
    artifacts:['olab-pilot','lsre-source'].map((prefix,index)=>({
      id:index+3,name:prefix+'-'+head+'-2',expired:false,digest:'sha256:'+'f'.repeat(64),
      workflow_run:{id:1,head_branch:'main',head_sha:head,repository_id:999,head_repository_id:999}
    }))}
}
function snapshot() {
  const body={repository:repo,base,head,tree,status:'MAPPING_COMPLETE_REVIEW_REQUIRED',evidence:'LOCAL_STRUCTURAL_ONLY',
    counts:{changed:1,mapped:1,tracked:20,views:10,modules:2,foundationRefs:9,findings:0}}
  const files={'owner-index.json':json({...body,sha256:digest(json(body))}),
    'change-mapping.json':json({status:'COMPLETE',mapped:1,total:1,findings:[],
      rows:[{path:'docs/a.md',status:'M',semantic:{doNotReport:'private annotation'},symbols:[],unresolved:[]}]}),
    'blueprint/blueprint-index.json':json({views:[]})}
  const rawManifest=json({repository:repo,base:{commit:base,tree:source.tree(base)},head:{commit:head,tree},
    node:'24.24.0',blockingDrift:[],status:body.status,coverage:{changed:1,mapped:1,tracked:20},
    outputHashes:Object.fromEntries(Object.entries(files).map(([name,content])=>[name,digest(content)]))})
  const provenance=`repository=${repo}\nhead=${head}\ntree=${tree}\nworkflow=${repo}/${path}@refs/heads/main\nrun_id=1\nrun_attempt=2\nnode=v24.24.0\nmode=push-report-only\n`
  return {files,rawManifest,provenance,status:'OLAB push verification (report only): success\n'}
}
test('verified push receipt is allowlisted; replay and interrupted delivery do not duplicate',()=>{
  const report=makeHostedReport(metadata(),expected,snapshot(),source)
  const first=planReport('Canonical history',report)
  assert.equal(first.status,'APPEND_ON_MATCHING_REVISION')
  assert.match(first.text,/separate source export/u)
  assert.doesNotMatch(first.text,/private annotation/u)
  assert.deepEqual(planReport('Canonical history',report),first)
  assert.equal(planReport(first.text,report).status,'ALREADY_PRESENT')
  assert.equal(planReport(first.text.replace('docs/a.md','docs/b.md'),report).status,'CONFLICT')
})
test('overall success does not conceal skipped/failed jobs, wrong attempts, forks or replay',()=>{
  for (const mutate of [
    m=>{m.run.event='workflow_dispatch'},
    m=>{m.run.head_repository={full_name:'someone/fork',id:777}},
    m=>{m.jobs[0].conclusion='skipped'},
    m=>{m.jobs[0].steps[1].conclusion='failure'},
    m=>{m.jobs[0].run_attempt=1},
    m=>{m.jobs[1].conclusion='failure'},
    m=>{m.artifacts[0].name=m.artifacts[0].name.replace(/-2$/u,'-1')},
    m=>{m.artifacts[0].workflow_run.head_sha=base},
    m=>{m.artifacts[0].digest='tampered'},
    m=>{m.artifacts.push(m.artifacts[0])}
  ]) {const m=metadata(); mutate(m); assert.throws(()=>selectHosted(m,expected))}
})
test('receipt does not trust tampered content, invalid history or a changed workflow',()=>{
  const run=metadata()
  for (const mutate of [
    s=>{s.provenance+='extra=unreviewed\n'},
    s=>{s.status=s.status.replace('success','failure')},
    s=>{s.files['blueprint/blueprint-index.json']='{}'},
    s=>{s.files['change-mapping.json']='{}'}
  ]) {const s=snapshot(); mutate(s); assert.throws(()=>makeHostedReport(run,expected,s,source))}
  assert.throws(()=>makeHostedReport(run,expected,snapshot(),{...source,ancestor:()=>false}),/range/)
  assert.throws(()=>makeHostedReport(run,expected,snapshot(),{...source,workflow:()=>base}),/workflow/)
})
