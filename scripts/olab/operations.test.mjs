import assert from 'node:assert/strict'
import test from 'node:test'
import { eventRange, pushRange, reviewedRange, draftObjects } from './preflight.mjs'
import { makeReport, planReport } from './report.mjs'
import { digest, json } from './objects.mjs'

const base='a'.repeat(40), head='b'.repeat(40), tree='c'.repeat(40), verification='d'.repeat(64)
const repository='orbisaideveloper/orbis-khata'
const branch='refs/heads/main'

test('real push before/after range takes precedence over head parent and rejects synthesized history',()=>{
  const event={ref:branch,repository:{full_name:repository},before:base,after:head,commits:[{},{},{}]}
  assert.deepEqual(eventRange(event,head),{base,head})
  for(const mutation of [{before:'0'.repeat(40)},{after:base},{forced:true},{deleted:true},{ref:'refs/heads/test'}]) {
    assert.throws(()=>eventRange({...event,...mutation},head))
  }
  assert.throws(()=>reviewedRange(base,head,{ref:()=>head,ancestor:()=>true}), /history/)
  assert.throws(()=>reviewedRange(base,head,{ref:x=>x,ancestor:()=>false}), /ancestor/)
  assert.deepEqual(reviewedRange(base,head,{ref:x=>x,ancestor:()=>true}),{base,head})
})

test('pre-push uses remote main tip, skips unrelated refs and rejects deletion',()=>{
  const url='https://github.com/'+repository+'.git'
  const row=branch+' '+head+' '+branch+' '+base+'\n'
  assert.deepEqual(pushRange(url,row),{base,head})
  assert.equal(pushRange(url,row.replaceAll(branch,'refs/heads/topic')),null)
  assert.equal(pushRange('https://github.com/unrelated/test.git',row),null)
  assert.throws(()=>pushRange(url,row+row), /Ambiguous/)
  assert.throws(()=>pushRange(url,row.replace(head,'0'.repeat(40))), /create\/delete/)
})

test('object draft handles rename/delete but does not approve human intent',()=>{
  const file={oid:base,mode:'100644'}
  const g={tree:x=>x===base?[{path:'old.md',...file},{path:'gone.md',...file}]:[{path:'new.md',...file}],
    diff:()=>[{path:'new.md',beforePath:'old.md',status:'R100'},{path:'gone.md',beforePath:'gone.md',status:'D'}]}
  const rows=draftObjects(g,base,head)
  assert.equal(rows[0].reviewedObjectCandidate,'100644:'+base)
  assert.equal(rows[1].reviewedObjectCandidate,'D:100644:'+base)
  assert.ok(rows.every(x=>!x.semantic))
})

function input() {
  const raw={ repository, base, head, tree, evidence:'LOCAL_STRUCTURAL_ONLY',status:'MAPPING_COMPLETE_REVIEW_REQUIRED',
    counts:{tracked:100,changed:1,mapped:1,views:10,modules:43,foundationRefs:80,findings:0}, secret:'must-not-render' }
  return [{...raw,sha256:digest(json(raw))},{status:'COMPLETE',total:1,mapped:1,findings:[],
    rows:[{path:'docs/Small.md',status:'A',semantic:{raw:'must-not-render'},symbols:[],unresolved:['must-not-render']}]},
    {base,head,tree,verification}]
}

test('report has exact-range checks, path safety and a narrow output allowlist',()=>{
  const [i,m,p]=input(); const r=makeReport(i,m,p)
  assert.doesNotMatch(JSON.stringify(r),/must-not-render/)
  assert.throws(()=>makeReport({...i,head:base},m,p),/integrity/)
  assert.throws(()=>makeReport(i,{...m,status:'PARTIAL'},p),/Incomplete/)
  assert.throws(()=>makeReport(i,{...m,rows:[{...m.rows[0],path:'../escape'}]},p),/Unsafe/)
})

test('duplicate and after-write interruption do not append again; ambiguous content conflicts',()=>{
  const report=makeReport(...input())
  const first=planReport('',report)
  assert.equal(first.status,'APPEND_ON_MATCHING_REVISION')
  assert.equal(planReport(first.text,report).status,'ALREADY_PRESENT')
  assert.equal(planReport(first.text+first.text,report).status,'CONFLICT')
  assert.equal(planReport(first.text.replace('docs/Small.md','docs/Other.md'),report).status,'CONFLICT')
  assert.equal(planReport(first.text,{...report,recovery:'DifferentArchiveId'}).status,'CONFLICT')
  assert.notEqual(planReport('',{...report,verification:'e'.repeat(64)}).key,first.key)
})
