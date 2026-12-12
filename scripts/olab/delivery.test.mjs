import test from 'node:test'
import assert from 'node:assert/strict'
import { planDelivery } from './delivery.mjs'
import { planReport } from './report.mjs'

const head='1'.repeat(40), base='2'.repeat(40), tree='3'.repeat(40)
const report={
  repository:'orbisaideveloper/orbis-khata', type:'automatic-push-architecture-receipt',
  head, base, tree, verification:'a'.repeat(64),
  counts:{changed:1,mapped:1,views:10,modules:43,foundationRefs:125,findings:0},
  paths:[{path:'docs/a.md',status:'M',symbols:0,unknowns:1}], recovery:null,
  hosted:{run:10,attempt:1,artifact:11,recovery:12,blueprint:'b'.repeat(64),manifest:'c'.repeat(64)},
}

test('first delivery then identical replay, or interruption before submitted write',()=>{
  const p=planDelivery('',report)
  assert.equal(p.kind,'FIRST_SUMMARY')
  assert.deepEqual(planDelivery('',report),p)
  assert.equal(planDelivery(p.text,report).status,'ALREADY_PRESENT')
  assert.equal(planDelivery(p.text.replace('docs/a.md','docs/z.md'),report).status,'CONFLICT')
  assert.equal(planDelivery(p.text+p.text,report).status,'CONFLICT')
})
test('same semantic result at a different verified attempt appends only attempt provenance',()=>{
  const first=planDelivery('',report)
  const rerun={...report,verification:'d'.repeat(64),hosted:{...report.hosted,attempt:2,artifact:21,recovery:22,manifest:'e'.repeat(64)}}
  const second=planDelivery(first.text,rerun)
  assert.equal(second.kind,'COMPACT_ATTEMPT')
  assert.doesNotMatch(second.text,/Mapping|OLAB_SUMMARY|docs\/a/u)
  assert.equal(planDelivery(first.text+second.text,rerun).status,'ALREADY_PRESENT')
  assert.equal(planDelivery(first.text+second.text.replace('artifact 21','artifact 25'),rerun).status,'CONFLICT')
  assert.equal(planDelivery(first.text,{...rerun,counts:{...rerun.counts,modules:44}}).status,'CONFLICT')
  assert.equal(planDelivery(first.text,{...report,verification:'f'.repeat(64)}).status,'CONFLICT')
})
test('genuine legacy shape can replay; different legacy attempt requires original receipt reconciliation',()=>{
  const old=planReport('',report)
  assert.equal(planDelivery(old.text,report).status,'ALREADY_PRESENT')
  assert.equal(planDelivery(old.text.replace('docs/a.md','docs/z.md'),report).status,'CONFLICT')
  const rerun={...report,verification:'f'.repeat(64),hosted:{...report.hosted,attempt:2}}
  assert.equal(planDelivery(old.text,rerun).status,'LEGACY_RECONCILIATION_REQUIRED')
  const compact=planDelivery(old.text,rerun,report)
  assert.equal(compact.kind,'COMPACT_LEGACY_ATTEMPT')
  assert.doesNotMatch(compact.text,/Mapping|OLAB_SUMMARY/u)
  assert.equal(planDelivery(old.text+compact.text,rerun,report).status,'ALREADY_PRESENT')
  assert.equal(planDelivery(old.text,rerun,{...report,tree:'7'.repeat(40)}).status,'CONFLICT')
})
test('distinct published source stays distinct and old attempt remains verifiable',()=>{
  const first=planDelivery('',report)
  const next=planDelivery(first.text,{...report,head:'9'.repeat(40),hosted:{...report.hosted,run:20}})
  assert.equal(next.kind,'FIRST_SUMMARY')
  assert.equal(planDelivery(first.text+next.text,report).status,'ALREADY_PRESENT')
})

test('revision race and lost acknowledgement reconcile using fresh exact readback',()=>{
  let state={revision:11,text:''}
  const old=state
  const plan=planDelivery(old.text,report)
  state={revision:12,text:'Concurrent owner note'}
  const write=(read,p)=>{
    if (read.revision!==state.revision) return false
    state={revision:state.revision+1,text:state.text+p.text}
    return true
  }
  assert.equal(write(old,plan),false)
  const current=state
  assert.equal(write(current,planDelivery(current.text,report)),true)
  assert.equal(planDelivery(state.text,report).status,'ALREADY_PRESENT')
  assert.match(state.text,/Concurrent owner note/u)
})
