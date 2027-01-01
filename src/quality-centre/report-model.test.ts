import {expect,it,vi} from 'vitest'
import {acquireQualityRun,countCases,createQualityRunBudget,reportGates} from './report-model'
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


it('allows healthy twelve-history replay and all phases beyond 120s without skipping any phase',()=>{
 vi.useFakeTimers();try{
  const timedOut=vi.fn(),budget=createQualityRunBudget(timedOut,()=>Date.now())
  for(let i=0;i<12;i++){budget.enter('history');vi.advanceTimersByTime(5000)}
  budget.enter('fixtures');vi.advanceTimersByTime(20000)
  budget.enter('advanced');vi.advanceTimersByTime(15000)
  budget.enter('native');vi.advanceTimersByTime(30000)
  budget.enter('controls');vi.advanceTimersByTime(20000)
  budget.enter('links');vi.advanceTimersByTime(15000)
  budget.enter('report');vi.advanceTimersByTime(1000)
  budget.stop();expect(timedOut).not.toHaveBeenCalled()
  expect(budget.snapshot()).toMatchObject({elapsedMs:161000,timeout:null})
  expect(budget.snapshot().phases.filter(p=>p.phase==='history')).toHaveLength(12)
  expect(budget.snapshot().phases.at(-1)).toMatchObject({phase:'report',elapsedMs:1000})
 }finally{vi.useRealTimers()}
})
it('times out a stuck phase and refuses to rearm or launch another budget phase',()=>{
 vi.useFakeTimers();try{
  const timedOut=vi.fn(),budget=createQualityRunBudget(timedOut,()=>Date.now())
  budget.enter('controls');vi.advanceTimersByTime(120000);expect(timedOut).toHaveBeenCalledExactlyOnceWith('controls','PHASE_LIMIT')
  budget.enter('links');vi.advanceTimersByTime(100000);budget.stop()
  expect(budget.snapshot().timeout).toEqual({phase:'controls',reason:'PHASE_LIMIT'})
  expect(budget.snapshot().phases.map(p=>p.phase)).toEqual(['controls']);expect(timedOut).toHaveBeenCalledTimes(1)
 }finally{vi.useRealTimers()}
})
it('enforces the hard overall bound and stops timers after cancellation or cleanup',()=>{
 vi.useFakeTimers();try{
  const timedOut=vi.fn(),budget=createQualityRunBudget(timedOut,()=>Date.now())
  for(let i=0;i<15;i++){budget.enter('history');vi.advanceTimersByTime(40000)}
  expect(timedOut).toHaveBeenCalledExactlyOnceWith('history','OVERALL_LIMIT');budget.stop()
  const stopped=vi.fn(),other=createQualityRunBudget(stopped,()=>Date.now());other.enter('native');other.stop();vi.advanceTimersByTime(600000)
  expect(stopped).not.toHaveBeenCalled();expect(other.snapshot().phases.map(p=>p.phase)).toEqual(['native'])
 }finally{vi.useRealTimers()}
})
