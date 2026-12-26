import test from 'node:test'
import assert from 'node:assert/strict'
import {requiredLocalGates,verifyLocalGateReceipt} from './local-gates.mjs'
const sha='a'.repeat(40),tree='b'.repeat(40)
const receipt=()=>({sha,tree,localGate:'PASS',exactTreeUnchanged:true,results:requiredLocalGates.map(id=>({id,verdict:'PASS',exitCode:0}))})
test('exact OQE signing receipt requires both populated upgrade and CI static preflight',()=>{
 assert.equal(requiredLocalGates.length,12)
 assert.ok(verifyLocalGateReceipt(receipt(),sha,tree))
 for(const id of ['quality-static-preflight','populated-host-upgrade']){
  const r=receipt();r.results=r.results.filter(x=>x.id!==id)
  assert.equal(verifyLocalGateReceipt(r,sha,tree),false)
 }
})
test('rejects stale, duplicate, failed, extra and incomplete receipts',()=>{
 for(const change of [
  r=>r.sha='c'.repeat(40),r=>r.tree='c'.repeat(40),r=>r.exactTreeUnchanged=false,
  r=>{r.results[0].verdict='FAIL'},r=>{r.results[0].exitCode=1},
  r=>{r.results[0].id=r.results[1].id},r=>{r.results.push({id:'unexpected',verdict:'PASS',exitCode:0})},
 ]){const r=receipt();change(r);assert.equal(verifyLocalGateReceipt(r,sha,tree),false)}
})
