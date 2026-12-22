import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
const path='scripts/oqe/critical-regression.json'
const pattern=/^(?:src|tests|vendor)\/[\w./-]+\.test\.[cm]?[jt]sx?$/u
export function validateRegistry(doc,previous=[],required=[],exists=existsSync){
 if(doc?.schema!==1||!Array.isArray(doc.tests)||!doc.tests.length||new Set(doc.tests).size!==doc.tests.length||
   doc.tests.some(p=>!pattern.test(p)||p.split('/').includes('..')||!exists(p)))throw Error('OQE_REGRESSION_REGISTRY_INVALID')
 if([...previous,...required].some(p=>!doc.tests.includes(p)))throw Error('OQE_REGRESSION_REGISTRY_MISSING_REQUIRED_TEST')
 return [...doc.tests].sort()
}
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim()
export function priorRegistry(base){
 try{return JSON.parse(git('show',base+':'+path)).tests}
 catch(error){
  // First rollout predates this file. Once it exists, malformed content is never an empty baseline.
  const files=git('ls-tree','--name-only',base,'--',path)
  if(files)throw error
  return []
 }
}
export function registeredTests(base,required=[]){
 return validateRegistry(JSON.parse(readFileSync(path,'utf8')),priorRegistry(base),required)
}
function record(base){
 if(!/^[a-f0-9]{40}$/u.test(base??''))throw Error('OQE_REGRESSION_BASE_REQUIRED')
 git('merge-base','--is-ancestor',base,'HEAD')
 const changed=git('diff','--name-only',base,'--').split('\n')
 const mappings=JSON.parse(readFileSync('scripts/web-e2e/change-evidence.json','utf8')).files
 const current=JSON.parse(readFileSync(path,'utf8'))
 const required=[...changed.filter(p=>pattern.test(p)&&existsSync(p)),...changed.flatMap(p=>mappings[p]?.tests??[])]
 const tests=[...new Set([...current.tests,...priorRegistry(base),...required])].sort()
 validateRegistry({schema:1,tests},priorRegistry(base),required)
 writeFileSync(path,JSON.stringify({schema:1,tests},null,2)+'\n')
 console.log('Permanent regression tests '+tests.length)
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.argv[2]!=='--record')throw Error('Usage: node scripts/oqe/regression-registry.mjs --record BASE_SHA')
 record(process.argv[3])
}
