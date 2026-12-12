import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { cacheKey, createGit, json, scan } from './objects.mjs'
import { buildMapping } from './mapping.mjs'

const write=(top,name,value)=>{
  mkdirSync(join(top,name,'..'),{recursive:true})
  writeFileSync(join(top,name),value)
}
function fixture(t) {
  const root=mkdtempSync(join(tmpdir(),'olab-git-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const git=(...args)=>execFileSync('git',['-C',root,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim()
  git('init','-q')
  git('config','user.email','fixture@example.test')
  git('config','user.name','OLAB fixture')
  const commit=message=>{git('add','-A');git('commit','-qm',message);return git('rev-parse','HEAD')}
  write(root,'feature.ts','export function fixed(){ return 1 }\nexport function obsolete(){ return 3 }\n')
  write(root,'copy of docs.md','stable docs contents that move without edits\n')
  write(root,'deleted\.json','{}')
  write(root,'fixed.ts','export function keep(){return true}\n')
  const base=commit('fixture base')
  write(root,'feature.ts','export function fixed(){ return 2 }\n')
  renameSync(join(root,'copy of docs.md'),join(root,'moved\tdocs.md'))
  rmSync(join(root,'deleted.json'))
  write(root,'generated.bin',Buffer.from([0,1,10,2]))
  write(root,'work.sh','#!/bin/sh\nperform() { echo fixture; }\n')
  return {root,base,head:commit('fixture changes')}
}
test('immutable Git basis covers one-line changes, rename with unusual names, additions and deletions', t=>{
  const f=fixture(t),g=createGit(f.root), rows=g.diff(f.base,f.head)
  let by=new Map(rows.map(x=>[x.path,x]))
  assert.deepEqual(by.get('moved\tdocs.md'),{path:'moved\tdocs.md',beforePath:'copy of docs.md',status:'R100',lines:{added:0,deleted:0}})
  assert.equal(by.get('deleted.json').status,'D')
  assert.equal(by.get('generated.bin').lines.added,null)
  assert.deepEqual(by.get('feature.ts').lines,{added:1,deleted:2})
  write(f.root,'feature.ts','uncommitted mutation')
  assert.deepEqual(g.diff(f.base,f.head),rows)
  assert.equal(g.tree(f.head).length,5)
  assert.throws(()=>g.resolveRef('--bad','commit'))
})
test('warm scan ignores uncommitted state, invalidates only changed syntax and matches clean after tampering', t=>{
  const f=fixture(t),g=createGit(f.root), base=g.tree(f.base), next=g.tree(f.head)
  const cache=join(f.root,'local-cache')
  scan(g,base,{cache,fingerprint:'fixture-tool-and-config'})
  const warm=scan(g,next,{cache,fingerprint:'fixture-tool-and-config'}), fresh=scan(g,next,{fingerprint:'fixture-tool-and-config'})
  assert.deepEqual(warm.files,fresh.files)
  assert.ok(warm.stats.hits>0 && warm.stats.parsed>0)
  const repeat=scan(g,next,{cache,fingerprint:'fixture-tool-and-config'})
  assert.equal(repeat.stats.parsed,0)
  const entry=next.find(x=>x.path==='feature.ts')
  const victim=join(cache,cacheKey(entry,'fixture-tool-and-config')+'.json')
  const record=JSON.parse(readFileSync(victim,'utf8'))
  writeFileSync(victim,json({...record,facts:{...record.facts, symbols:[]}}))
  assert.deepEqual(scan(g,next,{cache,fingerprint:'fixture-tool-and-config'}).files,fresh.files)
  const newConfig=scan(g,next,{cache,fingerprint:'fixture-new-parser'})
  assert.equal(newConfig.stats.hits,0)
  assert.ok(readdirSync(cache).length>next.length)
})
test('reports exact symbol deltas and tombstones; counts all files, while missing or duplicate intent fails closed',t=>{
  const f=fixture(t), g=createGit(f.root)
  const before=scan(g,g.tree(f.base)).files,after=scan(g,g.tree(f.head)).files,changes=g.diff(f.base,f.head)
  const paths=changes.map(x=>x.path)
  const group={paths,problem:'OLAB-002 fixture',intent:'review',behavior:'fixture behavioral difference',
    contract:'none',persistence:'none',verification:'design only',reviewNotes:'unsupported recorded',
    features:['SYNTHETIC'],controls:[],views:['B03'], tests:[],evidence:['fixture-ref'],
    syncV2:'NONE',scopeReason:'fixture only',testReason:'this fixture',syncReason:'fixture unchanged'}
  const registries={'scripts/omair/registry.json':{features:[{id:'SYNTHETIC'}]}}
  const args={changes,before,after,base:f.base,registries,graph:{edges:[]},
    priorEdges:[{from:'fixed.ts',to:'deleted.json',certainty:'static'},
      {from:'feature.ts',to:'deleted.json',certainty:'inferred'}]}
  const reviewedObjects=Object.fromEntries(changes.map(x=>{
    const next=after.find(y=>y.path===x.path), old=before.find(y=>y.path===x.beforePath)
    return [x.path,next?next.mode+':'+next.oid:'D:'+old.mode+':'+old.oid]
  }))
  const map=(groups,objects=reviewedObjects)=>buildMapping({...args,intent:{schema:1,base:f.base,groups,reviewedObjects:objects}})
  const complete=map([group])
  assert.equal(complete.status,'COMPLETE')
  assert.equal(complete.percentage,100)
  assert.equal(complete.mapped,paths.length)
  const removed=complete.rows.find(x=>x.path==='deleted.json')
  assert.ok(removed.tombstone.object)
  assert.deepEqual(removed.consumers,[])
  assert.deepEqual(removed.previousConsumers,['fixed.ts'])
  assert.ok(complete.rows.find(x=>x.path==='generated.bin').unresolved.length)
  assert.deepEqual(complete.rows.find(x=>x.path==='feature.ts').symbols.map(s=>[s.before.name,s.delta]),[['fixed','modified'],['obsolete','removed']])
  assert.equal(map([{...group,paths:paths.slice(1)}]).status,'PARTIAL')
  assert.equal(map([group,{...group,paths:[paths[0]]}]).status,'PARTIAL')
  assert.ok(map([group],{...reviewedObjects,'feature.ts':'stale'}).findings.some(e=>e.code==='STALE_OR_MISSING_REVIEWED_OBJECT'))
  assert.ok(map([{...group,paths:[...paths,'fabricated.ts']}]).findings.some(e=>e.code==='EXTRANEOUS_INTENT_PATH'))
  assert.equal(buildMapping({...args,intent:{schema:1,base:f.head,groups:[group]}}).status,'PARTIAL')
})
