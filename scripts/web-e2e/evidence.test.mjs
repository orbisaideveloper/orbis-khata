import { deepEqual, equal, match, throws } from 'node:assert/strict'
import { test } from 'node:test'
import { collectCases, verifyReport } from './evidence.mjs'

const item = { id: 'WEB-1', title: 'persists', file: 'x.spec.ts', profiles: ['mobile'], expected: 'receipt reopens' }
const report = (results = [{ status: 'passed' }], status = 'expected', expectedStatus = 'passed') => ({
  errors: [], suites: [{ specs: [{ file: item.file, title: item.title, tests: [{ projectName: 'mobile', status, expectedStatus, results }] }] }],
})
const verify = (payload, registration = [item]) => verifyReport('fixture', registration, payload)

test('accepts an executed registered case', () => deepEqual(verify(report()).counts, {
  registered: 1, passed: 1, failed: 0, skipped: 0, flaky: 0, notExecuted: 0,
}))
test('requires reports', () => match(verify(undefined).errors[0], /missing/))
test('rejects invalid reports', () => throws(() => collectCases({ suites: [] }), /Invalid/))
test('rejects missing cases', () => equal(verify({ suites: [], errors: [] }).counts.notExecuted, 1))
test('rejects duplicate registration', () => match(verify(report(), [item, item]).errors[0], /Duplicate registered/))
test('rejects duplicate execution', () => {
  const result = report()
  result.suites.push(result.suites[0])
  match(verify(result).errors[0], /Duplicate executed/)
})
test('rejects unexpected discovery', () => {
  const result = report()
  result.suites[0].specs[0].title = 'extra'
  match(verify(result).errors[0], /Unregistered/)
})
test('rejects unexpected skips', () => equal(verify(report([], 'skipped')).counts.notExecuted, 1))
test('allows only explained profile-specific skips', () => {
  const registration = [{ ...item, notApplicable: { mobile: 'desktop fixture only' } }]
  equal(verify(report([{ status: 'skipped' }], 'skipped'), registration).counts.skipped, 1)
  match(verify(report([], 'skipped'), [{ ...item, notApplicable: { mobile: '' } }]).errors[0], /Invalid/)
})
test('rejects failed cases, even expected failures', () => {
  equal(verify(report([{ status: 'failed' }], 'expected', 'failed')).counts.failed, 1)
})
test('rejects flaky or retried cases', () => {
  equal(verify(report([{ status: 'failed' }, { status: 'passed' }], 'flaky')).counts.flaky, 1)
})
test('rejects top-level errors and empty registration', () => {
  const result = report()
  result.errors = [{ message: 'browser unavailable' }]
  match(verify(result).errors[0], /runner error/)
  match(verify(result, []).errors[0], /Empty/)
})
