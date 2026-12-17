import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkAndroidRegister } from './android-register.mjs'

const mobileId = 'KH-AND-004'
const browserId = 'central-account-07'
const file = 'android/app/src/androidTest/Fixture.java'
const row = { id: mobileId, status: 'implemented_unverified', source: file, browserEvidence: [browserId] }
const check = (...cases) => checkAndroidRegister({ cases, statusLegend: { implemented_unverified: 'Fixture not verified' } },
  new Set([browserId]), path => path === file)

test('accepts distinct Android entries and registered browser evidence without marking native PASS', () => {
  assert.deepEqual(check(row, { ...row, id: 'KH-AND-LIVE-001' }), [])
})

test('rejects duplicate IDs and stale or repeated Android browser references', () => {
  assert.deepEqual(check(row, { ...row, browserEvidence: ['central-retired-01'] }), [
    'Duplicate Android acceptance ID: KH-AND-004',
    'Invalid Android browser evidence references: KH-AND-004',
  ])
  assert.deepEqual(check({ ...row, browserEvidence: [browserId, browserId] }), ['Invalid Android browser evidence references: KH-AND-004'])
})

test('rejects missing sources and unsupported Android states', () => {
  assert.deepEqual(check({ ...row, source: 'absent.java', status: 'passed' }), [
    'Invalid Android acceptance status: KH-AND-004',
    'Missing Android acceptance evidence source: KH-AND-004 (absent.java)',
  ])
})
