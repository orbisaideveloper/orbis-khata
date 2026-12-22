import test from 'node:test'
import assert from 'node:assert/strict'
import { validKhataDatabaseRegistration as valid } from './database-register.mjs'
const row = {id:'DB-RELAY-QA-HTTP-01',spec:'scripts/verify-qa-private-http.mjs',title:'private HTTP contract',evidence:'qa-private-http.log'}
test('only the exact named HTTP probe may use the QA log receipt', () => {
  assert.equal(valid(row, () => true), true)
  for (const change of [{id:'other'}, {spec:'other.mjs'}, {evidence:'relay-policy.json'}, {title:''}]) {
    assert.equal(valid({...row,...change}, () => true), false)
  }
  assert.equal(valid(row, () => false), false)
})
