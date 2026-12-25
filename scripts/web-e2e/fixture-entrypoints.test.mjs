import assert from 'node:assert/strict'
import { readFileSync,existsSync } from 'node:fs'
import { test } from 'node:test'
const root=new URL('../../',import.meta.url)
const read=name=>readFileSync(new URL(name,root),'utf8')
test('every declared central HTML fixture entry is actually invoked by a registered executable test',()=>{
 const {entry}=JSON.parse(read('knip.json')), {scenarios}=JSON.parse(read('scripts/web-e2e/acceptance.json'))
 const fixtureEntries=entry.filter(p=>p.startsWith('e2e-central/fixtures/')&&p.endsWith('.tsx'))
 for(const path of fixtureEntries){
  const html=path.replace(/\.tsx$/u,'.html')
  const script=path.split('/').at(-1)
  assert.ok(existsSync(new URL(html,root)),'fixture HTML missing: '+path)
  assert.ok(read(html).includes('./'+script),'fixture HTML does not load module: '+path)
  assert.ok(scenarios.some(s=>existsSync(new URL(s.spec,root))&&read(s.spec).includes('fixtures/'+html.split('/').at(-1))),'fixture not invoked by a registered spec: '+path)
 }
})
