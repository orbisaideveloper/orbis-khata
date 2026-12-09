import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { buildReport, cases } from './recovery-report.mjs'

function fixture() {
  const files=new Map()
  for (const [,path,title] of [...cases,['OP-01','tests/omair/financial-recovery-observation.test.ts',
    'observes OP-01 after a committed receipt loses acknowledgement and the form remounts']]) {
    if (!files.has(path)) files.set(path,{name:path,status:'passed',assertionResults:[]})
    files.get(path).assertionResults.push({title,status:'passed'})
  }
  return {testResults:[...files.values()]}
}
const observation={fixture:'react-remount-sqlite',first:'250',mountedRetry:'250',remount:'250',after:'500',
  sameMountedId:true,sameIdAfterRemount:false}
test('keeps scoped financial passes separate from the open P0 and absent PostgreSQL evidence',()=>{
  const out=buildReport(fixture(),observation)
  assert.ok(out.local.every(x=>x.result==='PASS'))
  assert.equal(out.regressionStatus,'BLOCKED')
  assert.equal(out.findings[0].state,'OBSERVED_OPEN')
  assert.equal(out.findings[0].remediation,'OPEN')
})
test('does not accept a skipped, duplicate or fabricated observation as a passing result',()=>{
  const vitest=fixture()
  const c=vitest.testResults[0].assertionResults
  c[0].status='skipped'
  c.push(c[1])
  const out=buildReport(vitest,{...observation,after:'250'})
  assert.deepEqual(out.local.slice(0,2).map(x=>x.result),['BLOCKED','INVALID'])
  assert.equal(out.findings[0].state,'INVALID_OBSERVATION')
})
