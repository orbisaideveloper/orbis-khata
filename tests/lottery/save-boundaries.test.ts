// @vitest-environment node
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { it, expect } from 'vitest'
const section='vendor/foundation-lottery/src/admin/dashboard/sections/'
const source=(path:string)=>readFileSync(path,'utf8')
function measure(text:string) {
  const tree=ts.createSourceFile('file.tsx',text,ts.ScriptTarget.Latest,true)
  let functions=0
  function visit(node:ts.Node){
    if(ts.isFunctionLike(node)&&'body' in node&&node.body)functions++
    ts.forEachChild(node,visit)
  }
  visit(tree)
  return {functions,lines:text.trimEnd().split(/\r?\n/u).length}
}
function budget(text:string,lines:number,functions:number){
  const size=measure(text)
  return size.lines<=lines && size.functions<=functions
}
function forbiddenCalls(text:string){
  const tree=ts.createSourceFile('file.ts',text,ts.ScriptTarget.Latest,true)
  const hits:string[]=[]
  const avoid=new Set(['readDeviceLocalSnapshot','restoreDeviceLocalSnapshot','persistState','persistSerializedState',
    'getWorkspace','loadWorkspace','refreshWorkspace','snapshot','runLottery','structuredClone'])
  function visit(node:ts.Node){
    if(ts.isCallExpression(node)){
      const call=node.expression
      const name=ts.isPropertyAccessExpression(call)?call.name.text:call.getText(tree)
      if(avoid.has(name))hits.push(name)
    }
    ts.forEachChild(node,visit)
  }
  visit(tree)
  return hits
}

it('detects growth by callback and physical lines independently',()=>{
  expect(budget('const A=()=>1',1,1)).toBe(true)
  expect(budget('const A=()=>1,B=()=>2',1,1)).toBe(false)
  expect(budget('const A=()=>1\nconst B=2',1,1)).toBe(false)
  const text=source(section+'LotteryAccountingWorkspace.tsx')
  expect(budget(text,4023,445)).toBe(true)
})
it('guards the keyed record writer and per-command table loop against aggregate reads and refresh',()=>{
  expect(forbiddenCalls('const text="refreshWorkspace()"; put(change)')).toEqual([])
  expect(forbiddenCalls('api.loadWorkspace(); persistState(); store.snapshot(); structuredClone(state)'))
    .toEqual(['loadWorkspace','persistState','snapshot','structuredClone'])
  expect(forbiddenCalls(source('src/native-local/lottery-shadow.ts'))).toEqual([])
  const table=source('src/native-local/lottery-shadow-table.ts')
  const start=table.indexOf('for (const input of commands)')
  const end=table.indexOf('if (next!==revision)')
  expect(start).toBeGreaterThan(0)
  expect(end).toBeGreaterThan(start)
  expect(forbiddenCalls(table.slice(start,end))).toEqual(['structuredClone','structuredClone'])
  expect(table.slice(start,end)).toContain('structuredClone(prior.result)')
  expect(table.slice(start,end)).toContain('structuredClone(result)')
  expect(table.match(/checkpoint\.write\(/gu)).toHaveLength(1)
  expect(source('src/native-local/runtime.ts')).not.toContain('lottery-shadow')
})

it('keeps native checkpoint access fixture-only and all v2 digests mandatory',()=>{
  const runtime=source('src/native-local/runtime.ts')
  const fixture=runtime.slice(runtime.indexOf('export function withFixtureCheckpoint'))
  expect(fixture).toContain("if (import.meta.env.MODE !== 'test') throw Error('FIXTURE_ONLY')")
  expect(fixture).toContain('current.db!==fixture')
  expect(fixture).toContain('current.generation!==expected.generation')
  expect(runtime).toContain('digest:await sha256(encoded)')
  expect(runtime).toContain('const hashes=await chunkHashes(parts)')
  expect(source('src/native-local/lottery-shadow-table.ts')).toContain('current.db.transaction(()=>execute(')
})

it('disallows v2 or workspace reload in the incremental lane and verifies the detector with a regression',()=>{
  const session=source('src/lottery/record-session.ts')
  const start=session.indexOf('async function execute(commands:')
  const end=session.indexOf('async materialize()')
  expect(start).toBeGreaterThan(0)
  expect(end).toBeGreaterThan(start)
  const lane=session.slice(start,end)+'}'
  const prohibited=(text:string)=>forbiddenCalls(text.replaceAll(/structuredClone\((prior\.result|result|input)\)/gu,'undefined'))
  expect(prohibited(lane)).toEqual([])
  expect(prohibited(lane+';store.snapshot();api.getWorkspace();structuredClone(base)')).toEqual(['snapshot','getWorkspace','structuredClone'])
  expect(lane.match(/await append\(deltas\)/gu)).toHaveLength(1)
  expect(source('src/native-local/lottery-journal.ts')).not.toContain('local_outbox')
})
