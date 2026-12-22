import features from '../../scripts/web-e2e/features.json'
import browser from '../../scripts/web-e2e/acceptance.json'
import database from '../../scripts/web-e2e/database-cases.json'
import khataDatabase from '../../scripts/web-e2e/khata-database-cases.json'
import android from '../../tests/registry/android-acceptance.json'

type Case = { id: string; level: 'browser' | 'database' | 'android'; expected: string }
type Feature = { id: string; positive: string[]; negative: string[]; boundary: string[] }

export function describeCoverage(groups: readonly Feature[], cases: readonly Case[]) {
  const known = new Set(cases.map(test => test.id))
  const problems: string[] = []
  if (known.size !== cases.length || !cases.length) problems.push('INVALID_OR_DUPLICATE_CASE_IDS')
  if (new Set(groups.map(group => group.id)).size !== groups.length || !groups.length) problems.push('INVALID_OR_DUPLICATE_FEATURE_IDS')
  for (const group of groups) {
    if (!group.id || !group.positive.length ||
      [...group.positive, ...group.negative, ...group.boundary].some(id => !known.has(id))) {
      problems.push('UNMAPPED_FEATURE:' + group.id)
    }
  }
  return {
    schema: 1,
    // A catalogue is never a test execution receipt.
    mappingGate: problems.length ? 'FAIL' : 'PASS',
    releaseGate: 'FAIL',
    problems,
    groups: groups.map(group => ({
      id: group.id, required: [...new Set([...group.positive, ...group.negative, ...group.boundary])],
      verdict: 'NOT_RUN',
    })),
    cases: cases.map(item => ({ ...item, actual: 'Not executed by the in-app fixture runner', verdict: 'NOT_RUN' })),
  }
}

export function fullAppCoverage() {
  return describeCoverage(features.features, [
    ...browser.scenarios.map(row => ({ id: row.id, expected: row.expected, level: 'browser' as const })),
    ...[...database, ...khataDatabase].map(row => ({ id: row.id, expected: row.title, level: 'database' as const })),
    ...android.cases.map(row => ({ id: row.id, expected: row.flow, level: 'android' as const })),
  ])
}
