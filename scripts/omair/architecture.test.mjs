import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { inspect } from './architecture.mjs'

const dimensions = ['routesAndControls','functionsAndCommands','financialInvariants','databaseAndApi',
  'webStorage','androidStorage','backupEncoder','restoreDecoder','contracts','dependencies',
  'security','sync','reports','tests']
const entries = {
  'src/fixture.ts': 'function postOnce()',
  'tests/fixture.test.ts': "test('synthetic posted-once assertion')",
}
const read = path => entries[path] ?? null
function fixture() {
  const domains = Object.fromEntries(dimensions.map(key => [key,{status:'partial', note:'Synthetic fixture', refs:[]}]))
  domains.tests = {status:'mapped', note:'Exact existing assertion', refs:[{path:'tests/fixture.test.ts',anchor:'synthetic posted-once assertion'}]}
  domains.functionsAndCommands.refs.push({path:'src/fixture.ts',anchor:'function postOnce()'})
  domains.sync.status = 'deferred'
  return {schema:1,features:[{id:'SYNTHETIC',scenarioCandidates:['fixture-browser'],domains}]}
}
test('valid exact references do not upgrade deferred or partial evidence', () => {
  const out = inspect(fixture(),read,['src/fixture.ts'],{scenarios:new Set(['fixture-browser']),
    changeEvidence:{'src/fixture.ts':{}}})
  assert.equal(out.status,'VALID_REGISTRY_FORMAT_AND_REFERENCES')
  assert.deepEqual(out.domainDispositions,{partial:12,deferred:1,mapped:1})
})
test('rejects stale anchors and fake test references', () => {
  const manifest = fixture()
  manifest.features[0].domains.tests.refs.push({path:'tests/fixture.test.ts',anchor:'invented'},
    {path:'src/fixture.ts',anchor:'function postOnce()'},{path:'../tests/fixture.test.ts',anchor:'x'})
  assert.deepEqual(inspect(manifest,read).findings.map(x=>x.code),
    ['STALE_REFERENCE','INVALID_TEST_PATH','INVALID_REFERENCE'])
})
test('reports new product changes unaccounted for and missing existing change evidence', () => {
  const out = inspect(fixture(),read,['src/new.ts','src/new.test.ts','docs/readme.md'],{scenarios:new Set(),changeEvidence:{}})
  assert.deepEqual(out.findings.map(x=>x.code),['UNKNOWN_SCENARIO','UNACCOUNTED_CHANGED_FILE','NO_TEST_WITH_CHANGE_LINK'])
})
test('detects removed dimensions and duplicate stable feature IDs', () => {
  const manifest = fixture()
  const [item] = manifest.features
  delete item.domains.restoreDecoder
  manifest.features.push(item)
  assert.deepEqual(inspect(manifest,read).findings.map(x=>x.code),['MISSING_DISPOSITION','INVALID_FEATURE_ID'])
})
