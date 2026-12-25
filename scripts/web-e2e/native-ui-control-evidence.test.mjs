import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
import {test} from 'node:test'
const read=path=>JSON.parse(readFileSync(new URL('../../'+path,import.meta.url),'utf8'))
test('every still-native UI gap has distinct host evidence without claiming physical acceptance',()=>{
 const register=read('scripts/web-e2e/control-register.json')
 const inventory=read('scripts/web-e2e/controls.json')
 const cases=new Set(read('tests/registry/android-acceptance.json').cases.map(row=>row.id))
 const {rows}=read('tests/registry/native-ui-control-evidence.json')
 const gaps=Object.entries(register.knownGaps).filter(([,gap])=>gap.kind==='native')
 const keys=new Set(rows.map(row=>row.control))
 assert.equal(keys.size,rows.length,'no duplicate control mapping')
 for(const [id,gap] of gaps){
   const row=rows.find(r=>r.control===id)
   assert.ok(row,'missing host evidence for '+id)
   assert.equal(row.occurrences,gap.occurrences)
   assert.equal(row.nativeDisposition,'PHYSICAL_PENDING','native gap cannot be declared physically complete')
 }
 for(const row of rows){
   const [path,signature]=row.control.split('#')
   const source=inventory.files.find(f=>f.source===path)?.controls.find(c=>c.id===signature)
   assert.ok(source,'stale signature '+row.control)
   assert.equal(source.classification,'native acceptance required')
   assert.equal(source.occurrences,row.occurrences)
   assert.equal(row.hostDisposition,'HOST_VERIFIED')
   assert.ok(row.assertion?.trim())
   assert.ok(cases.has(row.androidAcceptance),'unknown physical acceptance ID')
   assert.ok(existsSync(new URL('../../'+row.hostTest,import.meta.url)))
   assert.ok(readFileSync(new URL('../../'+row.hostTest,import.meta.url),'utf8').includes(row.anchor),'stale executable host test anchor')
 }
})
