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
it('detects growth by callback and physical lines independently',()=>{
  expect(budget('const A=()=>1',1,1)).toBe(true)
  expect(budget('const A=()=>1,B=()=>2',1,1)).toBe(false)
  expect(budget('const A=()=>1\nconst B=2',1,1)).toBe(false)
  const text=source(section+'LotteryAccountingWorkspace.tsx')
  expect(budget(text,4023,445)).toBe(true)
})
