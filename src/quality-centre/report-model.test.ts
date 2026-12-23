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
 const result={id:catalogue[0].id,verdict:'PASS',checks:[{field:'amount',expected:'1',actual:'1'}]}
 expect(reportGates('PASS',[result,result],[],catalogue,native,link).executionGate).toBe('FAIL')
 expect(reportGates('PASS',[result],[],[{...catalogue[0],verdict:'PASS'}],native,link)).toMatchObject({mappingGate:'PASS',executionGate:'PASS_SCOPED',releaseGate:'FAIL',catalogue:{remaining:0}})
})

it('rejects empty or contradictory PASS receipts and stale catalogue dispositions',()=>{
 const catalogue=[{id:'KH-AND-OQE-ORACLE-X',verdict:'PASS'}]
 const native={id:'native',status:'PASS'},link={id:'link',status:'PASS'}
 for(const checks of [[],[{field:'amount',expected:'1',actual:'2'}],[{field:'',expected:'1',actual:'1'}]]){
  expect(reportGates('PASS',[{id:catalogue[0].id,verdict:'PASS',checks}],[],catalogue,native,link).executionProblems).toContain('INVALID_ORACLE_PASS_EVIDENCE')
 }
 expect(reportGates('PASS',[{id:catalogue[0].id,verdict:'PASS',checks:[{field:'amount',expected:'1',actual:'1'}]}],[],[{...catalogue[0],verdict:'NOT_RUN'}],native,link).executionProblems).toContain('ORACLE_CATALOGUE_RECEIPT_MISMATCH')
})

it('does not permit stale positive catalogue evidence for a failed oracle',()=>{
 const catalogue=[{id:'KH-AND-OQE-ORACLE-X',verdict:'PASS'}]
 expect(reportGates('PASS',[{id:catalogue[0].id,verdict:'FAIL'}],[],catalogue,{id:'n',status:'PASS'},{id:'l',status:'PASS'}).executionProblems).toContain('ORACLE_CATALOGUE_RECEIPT_MISMATCH')
})

it.each(['BLOCKED','NOT_RUN','INCOMPLETE'])('preserves incomplete execution when a receipt is %s',status=>{
 const result=reportGates('PASS',[{id:'fixture',verdict:'PASS'}],[],[],{id:'native',status},{id:'link',status:'PASS'})
 expect(result).toMatchObject({mappingGate:'PASS',executionGate:'INCOMPLETE',releaseGate:'FAIL'})
})
