import test from 'node:test'
import assert from 'node:assert/strict'
import {vitestReceipt} from './runner-evidence.mjs'
test('requires executed passing assertions from every exact registered test file',()=>{
 const root='/fixture', names=['a.test.ts','b.test.ts']
 const report={success:true,testResults:names.map(name=>({name,assertionResults:[{status:'passed'}]}))}
 assert.equal(vitestReceipt(report,names,root),true)
 for(const bad of [null,{...report,success:false},{...report,testResults:[report.testResults[0]]},
 {...report,testResults:[report.testResults[0],report.testResults[0]]},
 {...report,numPendingTests:1},{...report,testResults:[{name:names[0],assertionResults:[]},report.testResults[1]]},
 {...report,testResults:[{name:names[0],assertionResults:[{status:'skipped'}]},report.testResults[1]]}]) {
   assert.equal(vitestReceipt(bad,names,root),false)
 }
})
