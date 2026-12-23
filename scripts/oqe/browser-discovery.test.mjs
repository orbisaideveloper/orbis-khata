import test from 'node:test'
import assert from 'node:assert/strict'
import {verifyDiscovery} from './browser-discovery.mjs'
const registration=[{file:'x.spec.ts',title:'new feature',profiles:['mobile']}]
const spec={file:'x.spec.ts',title:'new feature',tests:[{projectName:'mobile',results:[]}]}
test('browser discovery accepts exact registered cases but never masks missing, new or duplicate tests',()=>{
 const report={errors:[],suites:[{specs:[spec]}]}
 assert.deepEqual(verifyDiscovery(registration,report),{expected:1,discovered:1,errors:[]})
 for(const specs of [[],[spec,spec],[{...spec,title:'unregistered'}]])assert.ok(verifyDiscovery(registration,{errors:[],suites:[{specs}]}).errors.length)
 assert.ok(verifyDiscovery(registration,{...report,errors:[{}]}).errors.length)
})
