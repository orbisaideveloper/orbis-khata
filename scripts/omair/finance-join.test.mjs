import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mergeFinance, selectQualityRun } from './finance-join.mjs'
import { cases,databaseIds } from './recovery-report.mjs'
const expected={sha:'a'.repeat(40),qualityRun:'1',qualityAttempt:'1',webRun:'2',webAttempt:'1'}
const quality={mode:'report-only',origin:{sha:expected.sha,run:'1',attempt:'1'},
  provenance:{vitest:'a'.repeat(64),observation:'b'.repeat(64)},
  local:cases.map(([id])=>({id,result:'PASS'})),findings:[{id:'OP-01',state:'CORRECTED_IN_SYNTHETIC_FIXTURE'}]}
const database={mode:'report-only',origin:{sha:expected.sha,run:'2',attempt:'1'},
  provenance:{postgres:'c'.repeat(64)},postgres:databaseIds.map(id=>({id,result:'PASS'}))}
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

test('reads the exact running Quality attempt once assertions have been archived, without treating the run as certified',()=>{
  const archived={id:123,workflow_id:45,status:'in_progress',run_attempt:2,
    event:'push',head_branch:'main',head_sha:expected.sha}
  assert.deepEqual(selectQualityRun([archived],expected.sha,'45'),{run:'123',attempt:'2'})
  assert.deepEqual(selectQualityRun([{...archived,status:'completed',conclusion:'success'}],expected.sha,'45'),
    {run:'123',attempt:'2'})
  for (const input of [{...archived,head_sha:'b'.repeat(40)},{...archived,workflow_id:99},
    {...archived,event:'workflow_dispatch'},{...archived,head_branch:'feature'},
    {...archived,status:'completed',conclusion:'failure'},{...archived,status:'queued'}]) {
    assert.equal(selectQualityRun([input],expected.sha,'45'),undefined)
  }
  assert.equal(selectQualityRun([archived,{...archived,run_attempt:3,status:'queued'}],expected.sha,'45'),undefined)
})

test('missing input digests and ambiguous observation do not inherit PASS labels',()=>{
  const noUnit=mergeFinance(expected,{...quality,provenance:{}},database)
  assert.equal(noUnit.executedRegressions,'PARTIAL_OR_BLOCKED')
  assert.equal(noUnit.op01,'BLOCKED')
  assert.equal(mergeFinance(expected,quality,{...database,provenance:{postgres:'wrong'}}).executedRegressions,
    'PARTIAL_OR_BLOCKED')
  const noObservation=mergeFinance(expected,{...quality,provenance:{vitest:'a'.repeat(64)}},database)
  assert.equal(noObservation.executedRegressions,'PASS')
  assert.equal(noObservation.op01,'BLOCKED')
  assert.equal(mergeFinance(expected,{...quality,findings:[...quality.findings,...quality.findings]},database).op01,
    'INVALID_OBSERVATION')
})
