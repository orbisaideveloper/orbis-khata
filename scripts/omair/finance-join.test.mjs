import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mergeFinance } from './finance-join.mjs'
import { cases,databaseIds } from './recovery-report.mjs'
const expected={sha:'a'.repeat(40),qualityRun:'1',qualityAttempt:'1',webRun:'2',webAttempt:'1'}
const quality={mode:'report-only',origin:{sha:expected.sha,run:'1',attempt:'1'},
  local:cases.map(([id])=>({id,result:'PASS'})),findings:[{id:'OP-01',state:'CORRECTED_IN_SYNTHETIC_FIXTURE'}]}
const database={mode:'report-only',origin:{sha:expected.sha,run:'2',attempt:'1'},
  postgres:databaseIds.map(id=>({id,result:'PASS'}))}
test('combines only same-SHA exact workflow provenance and preserves the limits of each job',()=>{
  assert.equal(mergeFinance(expected,quality,database).executedRegressions,'PASS')
  for (const bad of [undefined,{...quality,origin:{...quality.origin,sha:'b'.repeat(40)}},
    {...quality,origin:{...quality.origin,run:'22'}},{...quality,origin:{...quality.origin,attempt:'2'}}]) {
    const result=mergeFinance(expected,bad,database)
    assert.equal(result.executedRegressions,'PARTIAL_OR_BLOCKED')
    assert.equal(result.op01,'BLOCKED')
    assert.deepEqual(result.postgres,database.postgres)
  }
})
test('cannot turn report-only step success or duplicated results into verified financial recovery',()=>{
  const result=mergeFinance(expected,{...quality,local:[...quality.local,quality.local[0]]},database)
  assert.equal(result.executedRegressions,'INVALID')
  assert.match(result.certification,/Not product/u)
})
