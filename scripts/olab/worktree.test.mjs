import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { reviewedRange } from './preflight.mjs'

const git=(dir,...args)=>execFileSync('git',['-C',dir,...args],{
  encoding:'utf8',stdio:['ignore','pipe','pipe'],
  env:{...process.env,GIT_CONFIG_COUNT:'0',GIT_AUTHOR_NAME:'Fixture',GIT_AUTHOR_EMAIL:'fixture@example.invalid',
    GIT_COMMITTER_NAME:'Fixture',GIT_COMMITTER_EMAIL:'fixture@example.invalid'},
}).trim()
const ref=(cwd,id)=>{try{return git(cwd,'rev-parse','--verify',id+'^{commit}')}catch{return null}}
const ancestor=(cwd,a,b)=>{try{git(cwd,'merge-base','--is-ancestor',a,b);return true}catch{return false}}
const rangeIn=cwd=>({ref:id=>ref(cwd,id),ancestor:(a,b)=>ancestor(cwd,a,b)})

test('persistent source checkout stays untouched; import exact bundle in a worktree; missing shallow ancestor fails closed',()=>{
  const temp=mkdtempSync(join(tmpdir(),'olab-worktree-'))
  try {
    git(temp,'init','-qb','main')
    const baseFile=join(temp,'base.txt')
    writeFileSync(baseFile,'base\n')
    git(temp,'add','base.txt');git(temp,'commit','-qm','base')
    const base=ref(temp,'HEAD')
    const candidateDir=join(temp,'candidate'), activeDir=join(temp,'active')
    git(temp,'worktree','add','-qd',candidateDir,base)
    writeFileSync(join(candidateDir,'candidate.txt'),'candidate\n')
    git(candidateDir,'add','candidate.txt');git(candidateDir,'commit','-qm','candidate')
    const head=ref(candidateDir,'HEAD')
    git(temp,'branch','fixture-candidate',head)
    const bundle=join(temp,'candidate.bundle')
    git(candidateDir,'bundle','create',bundle,'HEAD','^'+base)
    git(temp,'worktree','add','-qd',activeDir,base)
    git(activeDir,'bundle','verify',bundle)
    git(activeDir,'fetch',bundle,'HEAD')
    git(activeDir,'checkout','-qd','FETCH_HEAD')
    assert.equal(ref(activeDir,'HEAD'),head)
    assert.deepEqual(reviewedRange(base,head,rangeIn(activeDir)),{base,head})
    assert.equal(ref(temp,'HEAD'),base)
    const shallow=join(temp,'shallow')
    git(temp,'clone','-q','--depth','1','--branch','fixture-candidate',pathToFileURL(temp).href,shallow)
    assert.equal(ref(shallow,'HEAD'),head)
    assert.equal(ref(shallow,base),null)
    // An available candidate with missing history is not evidence of ancestry.
    assert.throws(()=>reviewedRange(base,head,rangeIn(shallow)),/history/u)
    assert.equal(git(temp,'show','HEAD:base.txt'),'base')
    assert.equal(git(activeDir,'status','--short'),'')
    writeFileSync(join(activeDir,'base.txt'),'dirty\n')
    assert.notEqual(git(activeDir,'status','--porcelain'),'')
    assert.equal(git(temp,'show','HEAD:base.txt'),'base')
  } finally {rmSync(temp,{recursive:true,force:true})}
})
