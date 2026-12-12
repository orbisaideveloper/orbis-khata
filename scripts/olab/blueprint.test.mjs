import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { renderBlueprint } from './blueprint.mjs'

const auth = 'src/auth/useAccount.ts'
const journal = 'src/daily-ledger/journal.ts'
const f = (path, symbols = []) => ({path, oid:'a'.repeat(40), language:'ts', level:'ast', symbols, unknowns:[]})
const s = (id, start = 2) => ({id, name:id, kind:'function', start, end:start+1, hash:'d'.repeat(64)})
const feature = (id) => ({id, technicalStatus:'PARTIAL', domains:{ui:{refs:[{path:auth}]}}})
const e = (from,to,certainty='static') => ({from,to,certainty,kind:'import'})
const base = {
  files:[f(auth,[s('first'),s('second')]),f(journal,[s('total')])],
  graph:{edges:[e(auth,journal),e(journal,auth,'inferred')]},
  registries:{
    'scripts/omair/registry.json':{features:[feature('AUTH'),feature('LEDGER')]},
    'scripts/web-e2e/controls.json':{files:[{source:auth,controls:[{id:'open'},{id:'open'}]}]},
    'scripts/web-e2e/acceptance.json':{scenarios:[{id:'web'},{id:'local'}]},
  },
  reviewed:{views:{B05:[
    {id:'B05-A',title:'Observed branch',status:'source-observed',statement:'Observed in source',refs:[journal,auth],sequence:['Authenticate','Read']},
    {id:'B05-Z',title:'Planned sync',status:'planned',statement:'Not active',refs:[auth]},
  ]}},
}
const idx = x => JSON.parse(x['blueprint-index.json'])

test('produces ten deterministic views and separate source hierarchy', () => {
  const a = renderBlueprint(base)
  const b = renderBlueprint({
    ...base, files:base.files.slice().reverse().map(x => ({...x,symbols:x.symbols.slice().reverse()})),
    graph:{edges:base.graph.edges.slice().reverse()},
    registries:{...base.registries,'scripts/omair/registry.json':{features:base.registries['scripts/omair/registry.json'].features.slice().reverse()}},
    reviewed:{views:{B05:base.reviewed.views.B05.slice().reverse().map(x => ({...x,refs:x.refs.slice().reverse()}))}},
  })
  assert.deepEqual(a,b)
  const index = idx(a)
  assert.deepEqual(index.views.map(x => x.id),Array.from({length:10},(_,i) => 'B'+String(i+1).padStart(2,'0')))
  for (const view of index.views) assert.match(a['README.md'],new RegExp(view.page,'u'))
  assert.match(a['B01.md'],/flowchart TD/u)
  assert.equal(index.modules.length,2)
  for (const mod of index.modules) {
    assert.ok(a[mod.page])
    for (const file of mod.files) {
      assert.ok(a[mod.page].includes('id="'+file.anchor+'"'))
      for (const symbol of file.symbols) assert.ok(a[mod.page].includes('id="'+symbol.anchor+'"'))
    }
  }
  assert.match(a['B08.md'],/Stable source\/control identities: 1/u)
  assert.match(a['B08.md'],/Registered browser scenario rows: 2/u)
  assert.deepEqual(index.crossModule.map(row => row.certainty),['static','inferred'])
})

test('symbol links survive line changes and detect duplicate source identity', () => {
  const before = idx(renderBlueprint(base))
  const after = idx(renderBlueprint({...base,files:[f(auth,[s('first',18),s('second',20)]),f(journal,[s('total')])]}))
  assert.deepEqual(before.modules,after.modules)
  assert.throws(()=>renderBlueprint({...base,files:[f(auth),f(auth)]}),/Duplicate source path/u)
  assert.throws(()=>renderBlueprint({...base,files:[f(auth,[s('twice'),s('twice')])]}),/Duplicate source symbol/u)
})

test('keeps planned and unknown distinct, with explicit stale or malformed entries', () => {
  const r=renderBlueprint({...base,reviewed:{views:{B07:[
    null,
    {id:'B07-X',title:'Raw <script>',status:'unknown',statement:'pending <script>',refs:['unavailable.ts']},
    {id:'B07-Y',title:'Bad proof',status:'source-observed',statement:'no proof',refs:[]},
  ]}}})
  assert.match(r['B07.md'],/unknown\. pending &lt;script&gt;/u)
  assert.doesNotMatch(r['B07.md'],/<script>/u)
  assert.match(r['B07.md'],/not present in source/u)
  assert.deepEqual(idx(r).warnings,[
    'B07-X: stale source reference unavailable.ts',
    'B07-Y: missing source evidence',
    'B07: invalid or duplicate reviewed entry',
  ])
  assert.match(renderBlueprint(base)['B05.md'],/planned\. Not active/u)
})

test('reviewed views cover all ten approved sections without treating future Sync as active', () => {
  const reviewed=JSON.parse(readFileSync(new URL('../../docs/architecture/reviewed-blueprint.json',import.meta.url),'utf8'))
  assert.equal(Object.keys(reviewed.views).length,10)
  assert.equal(reviewed.views.B05.find(x=>x.id==='B05-SYNC').status,'planned')
  for (const entries of Object.values(reviewed.views)) {
    for (const entry of entries) {
      assert.ok(entry.refs.length)
      for (const ref of entry.refs) assert.doesNotThrow(()=>readFileSync(new URL('../../'+ref,import.meta.url)))
    }
  }
})

test('diagram distinguishes observed from planned and omits ungrounded edges', () => {
  const nodes=[{id:'WEB',label:'Web'},{id:'DB',label:'Database'},{id:'FUTURE',label:'Planned'}]
  const edges=[
    {id:'E1',from:'WEB',to:'DB',status:'source-observed',refs:[auth]},
    {id:'E2',from:'WEB',to:'FUTURE',status:'planned',refs:[journal]},
    {id:'E3',from:'DB',to:'FUTURE',status:'source-observed',refs:['deleted.ts']},
  ]
  const r=renderBlueprint({...base,reviewed:{diagrams:{B02:{nodes,edges}}}})
  assert.match(r['B02.md'],/WEB --> DB/u)
  assert.match(r['B02.md'],/WEB -\.-> FUTURE/u)
  assert.doesNotMatch(r['B02.md'],/DB --> FUTURE/u)
  assert.deepEqual(idx(r).warnings,['B02: missing or stale diagram evidence for E3'])
})
