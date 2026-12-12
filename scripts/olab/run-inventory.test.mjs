import assert from 'node:assert/strict'
import test from 'node:test'
import { inventory } from './run-inventory.mjs'

const repo={id:101,full_name:'orbisaideveloper/orbis-khata'}
const sha=n=>String(n).repeat(40)
const run=(id,head,patch={})=>({
  id, head_sha:head, status:'completed',conclusion:'success', head_branch:'main',
  repository:repo,head_repository:repo,workflow_id:443547506,event:'push',run_attempt:1,...patch,
})
const receipt=(id,head,patch={})=>({run:id,head,attempt:1,verification:'PASSED',artifacts:'AVAILABLE',...patch})

test('consecutive and rapid pushes retain separate outcomes; later success does not launder cancellation',()=>{
  const r=inventory({
    runs:[run(1,sha(1),{conclusion:'cancelled'}),run(2,sha(2)),run(3,sha(3),{status:'in_progress',conclusion:null})],
    receipts:[receipt(2,sha(2),{delivery:'VERIFIED'})],
  },101)
  assert.deepEqual(r.rows.map(x=>x.status),['CANCELLED','DELIVERED','PENDING'])
})
test('missed scheduler run can recover multiple eligible artifacts without passing failed or expired evidence',()=>{
  const runs=[1,2,3,4,5,6].map(n=>run(n,sha(n)))
  const r=inventory({runs,receipts:[receipt(1,sha(1)),receipt(2,sha(2)),receipt(3,sha(3),{artifacts:'EXPIRED'}),
    receipt(4,sha(4),{artifacts:'MISSING'}),receipt(5,sha(5),{verification:'FAILED'}),
    receipt(6,sha(6),{attempt:2,delivery:'VERIFIED'})]},101)
  assert.deepEqual(r.rows.map(x=>x.status),['VERIFY_AND_DELIVER','VERIFY_AND_DELIVER','EVIDENCE_EXPIRED',
    'EVIDENCE_MISSING','VERIFICATION_FAILED','INSPECT_ATTEMPT'])
})
test('known push range is not inferred from HEAD parent; distinguish missing run and bounded lookback',()=>{
  const knownPushes=[{head:sha(4),base:sha(1)}]
  assert.equal(inventory({runs:[],knownPushes},101).rows[0].status,'RUN_NOT_FOUND')
  assert.equal(inventory({runs:[],knownPushes,truncated:true},101).rows[0].status,'LOOKBACK_INCOMPLETE')
  assert.equal(inventory({runs:[run(4,sha(4))],knownPushes},101).rows.length,1)
})
test('forks and manual actions cannot substitute; duplicate observations fail closed',()=>{
  const valid=run(1,sha(1))
  assert.deepEqual(inventory({runs:[{...valid,event:'workflow_dispatch'},
    {...valid,head_repository:{...repo,id:999}}]},101).rows,[])
  assert.throws(()=>inventory({runs:[valid,valid]},101),/Ambiguous/u)
})
