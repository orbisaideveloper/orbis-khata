import { expect, it } from 'vitest'
import { describeCoverage, fullAppCoverage } from './coverage-manifest'
import { advancedOracleCatalogue } from './advanced-oracle'

it('automatically includes a registered new feature and its checks without claiming an execution', () => {
  const cases = [{ id: 'DB-new', level: 'database' as const, expected: 'durable' }]
  const group = { id: 'new.feature', positive: ['DB-new'], negative: [], boundary: [] }
  const report = describeCoverage([group], cases)
  expect(report.mappingGate).toBe('PASS')
  expect(report.releaseGate).toBe('FAIL')
  expect(report.groups[0]).toEqual({ id: group.id, required: ['DB-new'], verdict: 'NOT_RUN' })
  expect(report.cases[0].verdict).toBe('NOT_RUN')
})

it('rejects missing, duplicate or unmapped requirements rather than silently omitting them', () => {
  const test = { id: 'DB-new', level: 'database' as const, expected: 'durable' }
  const group = { id: 'new.feature', positive: ['missing'], negative: [], boundary: [] }
  expect(describeCoverage([group], [test]).problems).toContain('UNMAPPED_FEATURE:new.feature')
  expect(describeCoverage([group], [test, test]).mappingGate).toBe('FAIL')
  expect(describeCoverage([group, group], [test]).mappingGate).toBe('FAIL')
  expect(describeCoverage([], []).mappingGate).toBe('FAIL')
})

it('uses current actual browser, database and Android catalogues, not a hand-selected subset', () => {
  const coverage = fullAppCoverage()
  expect(coverage.mappingGate).toBe('PASS')
  expect(coverage.releaseGate).toBe('FAIL')
  expect(coverage.groups.length).toBeGreaterThan(5)
  expect(new Set(coverage.cases.map(row => row.level))).toEqual(new Set(['browser', 'database', 'android']))
  expect(coverage.cases.every(row => row.verdict === 'NOT_RUN')).toBe(true)
})

it('registers each executable oracle automatically against its exact declared feature and Android mapping',()=>{
 const report=fullAppCoverage()
 expect(report.mappingGate).toBe('PASS')
 for(const row of advancedOracleCatalogue){
  expect(report.groups.find(group=>group.id===row.feature)?.required).toContain(row.id)
  expect(report.cases.filter(c=>c.id===row.id)).toHaveLength(1)
  expect(report.cases.find(c=>c.id===row.id)?.verdict).toBe('NOT_RUN')
 }
})
