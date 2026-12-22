import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { validateChange } from './test-with-change.mjs'

const path = 'src/demo/InvoicePage.tsx'
const spec = 'e2e-central/bill.spec.ts'
const empty = { files: [] }
const link = { blob: 'new', behavior: 'Pay the displayed bill', scenarios: ['bill'],
  syncImpact: 'NONE', syncReason: 'Display only' }
const validate = options => validateChange({
  files: [], baseline: empty, current: empty, declarations: { files: {}, controls: {} },
  browser: new Map([['bill', spec]]), database: new Map(),
  exists: file => file === spec, ...options,
})

test('docs-only changes pass and absence of a valid git base fails closed', () => {
  assert.deepEqual(validate({ files: [{ path: 'docs/readme.md', blob: 'new' }] }).errors, [])
  const command = ['scripts/web-e2e/test-with-change.mjs']
  assert.equal(spawnSync(process.execPath, command).status, 1)
  assert.equal(spawnSync(process.execPath, [...command, '0'.repeat(40)]).status, 1)
})

test('changed non-JSX business logic requires exact declarations and persisted evidence', () => {
  const path = 'src/accounting/amount.ts'
  const files = [{ path, blob: 'new' }]
  assert.match(validate({ files }).errors[0], /Missing exact-source/)
  const result = validate({ files, declarations: { files: { [path]: { ...link, reuse: 'Existing bill test verifies zero cash on an unpaid sale' } }, controls: {} } })
  assert.match(result.errors[0], /Persisted evidence required/)
})

test('new and changed controls require valid evidence even with a recorded inventory', () => {
  const file = { source: path, controls: [{ id: 'new-id', occurrences: 1 }] }
  const current = { files: [file] }
  const files = [{ path, blob: 'new' }, { path: spec, blob: 'new' }]
  const declarations = { files: { [path]: link }, controls: {} }
  assert.match(validate({ current, files, declarations }).errors[0], /New control needs/)
  declarations.controls[path + '#new-id'] = ['bill']
  assert.deepEqual(validate({ current, files, declarations }).errors, [])
  declarations.files[path] = { ...link, scenarios: ['bill', 'bill'] }
  assert.match(validate({ current, files, declarations }).errors[0], /invalid executable evidence/)
  declarations.files[path] = { ...link, scenarios: ['fake'] }
  assert.match(validate({ current, files, declarations }).errors[0], /invalid executable evidence/)
})

test('removing a control needs current source evidence and does not bless stale mappings', () => {
  const baseline = { files: [{ source: path, controls: [{ id: 'removed', occurrences: 1 }] }] }
  const files = [{ path, blob: 'deleted' }, { path: spec, blob: 'new' }]
  assert.match(validate({ files, baseline }).errors[0], /Missing exact-source/)
  const declarations = { files: { [path]: { ...link, blob: 'deleted' } }, controls: {} }
  assert.deepEqual(validate({ files, baseline, declarations }).errors, [])
})

test('hosted Test-with-Change runs mapped PostgreSQL tests against a disposable service', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/full-web-e2e.yml', import.meta.url), 'utf8')
  const browser = workflow.split('  isolated-browser:\n')[1].split('  isolated-database:\n')[0]
  const gate = browser.split('      - name: Enforce Test-with-Change and run mapped component tests\n')[1].split('      - name:')[0]
  assert.match(browser, /services:\n      postgres:\n        image: postgres:16-alpine/u)
  assert.match(browser, /POSTGRES_DB: khata_daily_ledger_test/u)
  assert.match(gate, /KHATA_DAILY_LEDGER_TEST_URL: postgres:\/\/khata_test:disposable-fixture-only@127\.0\.0\.1:5432\/khata_daily_ledger_test/u)
  assert.match(gate, /test-with-change\.mjs "\$base" --run-tests/u)
  assert.doesNotMatch(gate, /continue-on-error|\|\| true/u)
})

test('inherited inventory repair requires unchanged exact source and a newly added executable browser case', () => {
  const current = { files: [{ source: path, controls: [{ id: 'previously-unlisted', occurrences: 1 }] }] }
  const declarations = { files: { [path]: link }, controls: { [path+'#previously-unlisted']: ['bill'] } }
  const patch = [{ path: spec, blob:'new' }]
  const options = { current, declarations, files:patch, inherited:(actual,blob)=>actual===path&&blob==='new', priorBrowser:new Set() }
  assert.deepEqual(validate(options).errors, [])
  assert.deepEqual(validate(options).inheritedRepairs,[path+'#previously-unlisted'])
  for (const bad of [{inherited:()=>false},{priorBrowser:new Set(['bill'])},{files:[]},{files:[{path:spec,blob:'deleted'}]}]) {
    assert.match(validate({...options,...bad}).errors[0],/New control needs/)
  }
})
