import {test} from 'node:test'
import assert from 'node:assert/strict'
import {partitionRegressionTests,verifyRegressionShards} from './regression-shards.mjs'
const tests=['src/a.test.ts','src/b.test.ts','src/c.test.ts']
const receipt=(paths)=>({success:true,numPendingTests:0,numTodoTests:0,numFailedTests:0,
 testResults:paths.map(name=>({name,assertionResults:[{status:'passed'}]}))})
const shard=paths=>({tests:paths,exitCode:0,report:receipt(paths)})
test('every planned path appears exactly once; failure, timeout or missing raw receipt fail',()=>{
 const plan=partitionRegressionTests(tests,2)
 assert.deepEqual(plan,[tests.slice(0,2),tests.slice(2)])
 const good=plan.map(shard)
 assert.equal(verifyRegressionShards(good,tests,process.cwd()),true)
 for(const bad of [good.slice(0,1),[good[0],shard([tests[0],tests[2]])],
  [good[0],{...good[1],exitCode:1}],[good[0],{...good[1],error:'ETIMEDOUT'}],
  [good[0],{...good[1],report:null}],[good[0],{...good[1],report:{...good[1].report,numPendingTests:1}}]])assert.equal(verifyRegressionShards(bad,tests,process.cwd()),false)
 assert.throws(()=>partitionRegressionTests([tests[0],tests[0]],2),/INVALID_SHARD_PLAN/)
})
