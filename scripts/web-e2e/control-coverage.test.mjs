import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkControlCoverage } from './control-coverage.mjs'

const source = 'src/App.tsx'
const key = source + '#button'
const control = { id: 'button', occurrences: 1, classification: 'functional candidate' }
const scenarioIds = new Set(['keyboard'])
const check = (controls, register) => checkControlCoverage({ files: [{ source, controls }] }, register, scenarioIds)

test('requires explicit disposition even when recording a fresh inventory', () => {
  const register = { knownGaps: { [key]: { occurrences: 1, kind: 'unmapped' } }, mapped: {} }
  assert.deepEqual(check([control], register), [])
  assert.match(check([control, { ...control, id: 'new' }], register)[0], /Unregistered candidate/)
  assert.match(check([{ ...control, occurrences: 2 }], register)[0], /changed occurrence/)
  assert.match(check([], register)[0], /Stale disposition/)
})

test('rejects missing, duplicate and conflicting executable associations', () => {
  const register = { knownGaps: {}, mapped: { [key]: ['keyboard'] } }
  assert.deepEqual(check([control], register), [])
  for (const mapping of [[], ['missing'], ['keyboard', 'keyboard']]) {
    assert.match(check([control], { ...register, mapped: { [key]: mapping } })[0], /Invalid scenario/)
  }
  assert.match(check([control], { ...register, knownGaps: { [key]: { occurrences: 1, kind: 'unmapped' } } })[0], /Conflicting dispositions/)
})

test('rejects repeated control identities even when each disposition is valid', () => {
  const register = { knownGaps: {}, mapped: { [key]: ['keyboard'] } }
  const inputs = [{ source, controls: [control] }, { source, controls: [control] }]
  assert.deepEqual(checkControlCoverage({ files: inputs }, register, scenarioIds),
    ['Duplicate control identity: ' + key])
})
