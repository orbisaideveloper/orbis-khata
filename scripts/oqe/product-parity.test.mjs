import {test} from 'node:test'
import assert from 'node:assert/strict'
import {inspectQaFlags,inspectOrdinaryBundle} from './product-parity.mjs'
test('rejects accounting business rule divergence while allowing reviewed QA-only boundaries',()=>{
 const flag='import.meta.env.VITE_KHATA_QA_CENTRE'
 assert.deepEqual(inspectQaFlags([{path:'src/accounting/new-rule.ts',contents:flag},{path:'src/quality-centre/runner.ts',contents:flag},{path:'src/WorkspaceMenu.tsx',contents:flag}]),['src/accounting/new-rule.ts'])
})

test('ordinary artifact scan fails missing assets and detects private endpoint and diagnostic UI strings in any chunk',()=>{
 assert.throws(()=>inspectOrdinaryBundle([]),/ORDINARY_BUNDLE_MISSING/)
 assert.throws(()=>inspectOrdinaryBundle([{path:'chunk.js',contents:''}]),/ORDINARY_BUNDLE_MISSING/)
 assert.deepEqual(inspectOrdinaryBundle([{path:'app.js',contents:'ordinary ledger'}]),[])
 assert.deepEqual(inspectOrdinaryBundle([{path:'private.js',contents:'orbis-khata-test-relay qualityCentreMetrics'}]),[
  {path:'private.js',marker:'orbis-khata-test-relay'},{path:'private.js',marker:'qualityCentreMetrics'}])
})
test('ordinary chunks exclude isolated controls, provider and accounting probes',()=>{
 for(const marker of ['DETACHED_REACT_SYNTHETIC_PORTS','QA_CONTROL_ASSERTION','short input rejected','APPROVED_TEST_ACCOUNT_READ_ONLY','V2_JSON_AND_HASH_COMPUTATION_ONLY','COMMITTED_DELTA_HASH_COMPUTATION_ONLY']){
  assert.deepEqual(inspectOrdinaryBundle([{path:'app.js',contents:marker}]),[{path:'app.js',marker}])
 }
})
