import test from 'node:test'
import assert from 'node:assert/strict'
import {createCoveragePlan,auditBrowser,auditDatabase} from './full-coverage-receipt.mjs'
import {readFileSync} from 'node:fs'
const read=p=>JSON.parse(readFileSync(new URL(p,import.meta.url),'utf8'))
const register=read('../web-e2e/acceptance.json').scenarios
const fakeBrowser=()=>Object.fromEntries(['central','ledger','smoke','google'].map(s=>[s,{errors:[],suites:[{specs:register.filter(r=>r.suite===s).map(r=>({file:r.file,title:r.title,tests:r.profiles.map(project=>{const skip=!!r.notApplicable?.[project];return {projectName:project,expectedStatus:skip?'skipped':'passed',status:skip?'skipped':'expected',results:[{status:skip?'skipped':'passed'}]}})}))}]}]))
test('covers the complete unique catalogue, not only Run All fixtures',()=>{
 const p=createCoveragePlan()
 const a=[...p.browser,...p.database,...p.android]
 assert.equal(a.length,226); assert.equal(new Set(a.map(x=>x.id)).size,226)
 assert.equal(p.nativeControls.length,30);assert.equal(new Set(p.nativeControls.map(x=>x.id)).size,30)
 assert.deepEqual([p.browser.length,p.database.length,p.android.length],[143,27,56])
})
test('browser profile missing, wrong or flaky does not count as a passed case',()=>{
 const raw=fakeBrowser();let r=auditBrowser(raw);assert.equal(r.errors.length,0);assert.equal(r.rows.filter(x=>x.status==='PASS').length,143)
 raw.central.suites[0].specs[0].tests.pop();r=auditBrowser(raw);assert.ok(r.errors.length);assert.equal(r.rows[0].status,'INCOMPLETE')
 const bad=fakeBrowser();bad.central.suites[0].specs[0].tests[0].results.push({status:'passed'});assert.ok(auditBrowser(bad).errors.length)
})
test('database absent evidence cannot silently become PASS',()=>{
 const result=auditDatabase({})
 assert.equal(result.rows.length,27);assert.equal(result.errors.length,27)
 assert.ok(result.rows.every(r=>r.status==='INCOMPLETE'))
})
test('stale local or failed native receipt does not certify QA database case',()=>{
 const sourceSha='a'.repeat(40),tree='b'.repeat(40)
 const local={sha:sourceSha,tree,localGate:'PASS',exactTreeUnchanged:true,results:[{id:'isolated-http-security',verdict:'PASS',exitCode:0},{id:'isolated-durable-rpc',verdict:'PASS',exitCode:0}]}
 const durable={id:'DB-OQE-DURABLE-01',status:'PASS',level:'ISOLATED_FILE_BACKED_PGLITE_RPC',expected:{entries:['1','2'],balances:{cash:'100'}},actual:{entries:['1','2'],balances:{cash:'100'}},reopen:true,retry:true,conflictRejected:true,foreignActorRejected:true}
 const get=(r,id)=>r.rows.find(x=>x.id===id).status
 let r=auditDatabase({local,durable,sourceSha,tree})
 assert.equal(get(r,'DB-RELAY-QA-HTTP-01'),'PASS');assert.equal(get(r,'DB-OQE-DURABLE-01'),'PASS')
 r=auditDatabase({local,durable,sourceSha:'c'.repeat(40),tree});assert.equal(get(r,'DB-OQE-DURABLE-01'),'INCOMPLETE')
 durable.actual.balances.cash='99';r=auditDatabase({local,durable,sourceSha,tree});assert.equal(get(r,'DB-OQE-DURABLE-01'),'INCOMPLETE')
})
