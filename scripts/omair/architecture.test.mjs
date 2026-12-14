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

test('reconciles exact canonical control-to-feature associations without asserting execution', () => {
  const control = 'src/fixture.ts#button'
  const options = {controlIds: new Set([control]), controlFeatures: {schema:1,mode:'report-only',
    baseline:'1'.repeat(40),associations:[{control,features:['SYNTHETIC'],sourceLine:1}]}}
  const out = inspect(fixture(),read,[],options)
  assert.equal(out.status,'VALID_REGISTRY_FORMAT_AND_REFERENCES')
  assert.equal(out.controlAssociations,1)
  assert.deepEqual(out.domainDispositions,{partial:12,deferred:1,mapped:1})
})

test('reports orphaned and duplicate control-to-feature edges and malformed input', () => {
  const control = 'src/fixture.ts#button'
  const valid = {control,features:['SYNTHETIC'],sourceLine:1}
  const options = {controlIds: new Set([control]),controlFeatures: {schema:1,mode:'report-only',
    baseline:'1'.repeat(40),associations:[valid,valid,
      {control:'src/fixture.ts#stale',features:['SYNTHETIC'],sourceLine:1},
      {control,features:['UNKNOWN','UNKNOWN'],sourceLine:1},null,
    ]}}
  assert.deepEqual(inspect(fixture(),read,[],options).findings.map(x=>x.code),
    ['DUPLICATE_CONTROL_ASSOCIATION','ORPHANED_CONTROL_ASSOCIATION','DUPLICATE_CONTROL_ASSOCIATION',
      'INVALID_FEATURE_ASSOCIATION','INVALID_CONTROL_ASSOCIATION'])
  options.controlFeatures = null
  assert.equal(inspect(fixture(),read,[],options).findings[0].code,'INVALID_CONTROL_FEATURE_SCHEMA')
})

test('a reviewed binary dependency must match its exact Git blob, not a decoded header or missing object',()=>{
  const m=fixture()
  const path='src/ledger-texture.png', blob='a'.repeat(40)
  m.features[0].domains.dependencies.refs.push({path,blob})
  const options={changeEvidence:{[path]:{}},readTrackedBlob:key=>key===path?blob:null}
  assert.equal(inspect(m,read,[path],options).findings.length,0)
  assert.ok(inspect(m,read,[path],{...options,readTrackedBlob:()=> 'b'.repeat(40)}).findings.some(x=>x.code==='STALE_REFERENCE'))
  assert.ok(inspect(m,read,[path],{}).findings.some(x=>x.code==='STALE_REFERENCE'))
  m.features[0].domains.dependencies.refs[0].anchor='PNG'
  assert.ok(inspect(m,read,[path],options).findings.some(x=>x.code==='INVALID_REFERENCE'))
})
