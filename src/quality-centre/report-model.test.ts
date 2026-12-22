import {expect,it} from 'vitest'
import {acquireQualityRun,countCases,reportGates} from './report-model'
it('separates fixture pass, independent native failure, unexecuted registry and release gate',()=>{
 const result=reportGates('PASS',[{id:'f',verdict:'PASS'}],[{id:'all',required:['unknown','x']}],[{id:'x',verdict:'PASS'}],{id:'n',status:'FAIL'},{id:'l',status:'BLOCKED'})
 expect(result).toMatchObject({mappingGate:'PASS',executionGate:'FAIL',releaseGate:'FAIL',onDevice:{total:3,PASS:1,FAIL:1,BLOCKED:1},featureCoverage:[{total:2,NOT_RUN:1,PASS:1}]})
 expect(countCases([{id:'x',verdict:'made-up'}]).INCOMPLETE).toBe(1)
})
it('does not permit a second run while the previous operation is draining',()=>{
 const release=acquireQualityRun()
 expect(release).toBeTypeOf('function')
 expect(acquireQualityRun()).toBeNull()
 release?.()
 const next=acquireQualityRun()
 release?.()
 expect(acquireQualityRun()).toBeNull()
 next?.()
})

it('fails closed on missing or duplicate executable oracle receipts',()=>{
 const catalogue=[{id:'KH-AND-OQE-ORACLE-X',verdict:'NOT_RUN'}]
 const link={id:'link',status:'PASS'},native={id:'native',status:'PASS'}
 expect(reportGates('PASS',[],[],catalogue,native,link)).toMatchObject({mappingGate:'FAIL',executionGate:'FAIL',executionProblems:['MISSING_ORACLE_EXECUTION_RECEIPT']})
 const result={id:catalogue[0].id,verdict:'PASS'}
 expect(reportGates('PASS',[result,result],[],catalogue,native,link).executionGate).toBe('FAIL')
 expect(reportGates('PASS',[result],[],[{...catalogue[0],verdict:'PASS'}],native,link)).toMatchObject({mappingGate:'PASS',executionGate:'PASS_SCOPED',releaseGate:'FAIL',catalogue:{remaining:0}})
})
