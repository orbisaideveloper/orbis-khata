import { mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { performance } from 'node:perf_hooks'
import ts from 'typescript'
import { buildGraph, drift, impact } from './graph.mjs'
import { contractInventory } from './contracts.mjs'
import { renderBlueprint } from './blueprint.mjs'
import { buildMapping } from './mapping.mjs'
import { foundationPath, ownerIndex, verifyFoundation } from './foundation.mjs'
import { VERSION, compare, createGit, digest, json, readText, prefetchText, scan } from './objects.mjs'

const configPaths=[
  'docs/architecture/reviewed-blueprint.json',
  foundationPath,
  'scripts/olab/rules.json',
  'scripts/omair/registry.json',
  'scripts/omair/control-features.json',
  'scripts/web-e2e/acceptance.json',
  'scripts/web-e2e/change-evidence.json',
  'scripts/web-e2e/control-register.json',
  'scripts/web-e2e/controls.json',
  'scripts/web-e2e/database-cases.json',
  'scripts/web-e2e/features.json',
  'scripts/web-e2e/khata-database-cases.json',
  'tests/registry/android-acceptance.json',
]
const parseOptional = value => value===null ? undefined : JSON.parse(value)
const require=createRequire(import.meta.url)
const toolDir=fileURLToPath(new URL('.',import.meta.url))
const toolPaths=['cli.mjs','objects.mjs','parser.mjs','graph.mjs','mapping.mjs','blueprint.mjs','foundation.mjs','contracts.mjs','../omair/architecture.mjs']
const trackedToolPath=path=>path.startsWith('../')?'scripts/'+path.slice(3):'scripts/olab/'+path
const validArtifact = name=>/^[a-zA-Z0-9._/-]+$/u.test(name)&&name.split('/').every(p=>p&&p!=='.'&&p!=='..')
const sha=/^[a-f\d]{40}(?:[a-f\d]{24})?$/u
const safeRoot = root=>resolve(root)
function checkPath(path){ if(!validArtifact(path))throw Error('Unsafe artifact path: '+path) }
function verificationFiles(top,leaf='') {
  return readdirSync(join(top,leaf),{withFileTypes:true}).flatMap(e=>{
    const p=leaf?leaf+'/'+e.name:e.name
    checkPath(p)
    if(e.isDirectory()) return verificationFiles(top,p)
    if(e.isFile()) return [p]
    throw Error('Unexpected non-regular artifact: '+p)
  })
}
function compareContent(directory, outputs) {
  const keys=Object.keys(outputs).sort(compare)
  if(json(verificationFiles(directory).sort(compare))!==json(keys)) throw Error('Artifact file set differs from rebuilt contents')
  for(const name of keys) {
    if(!readFileSync(join(directory,name)).equals(Buffer.from(outputs[name]))) throw Error('Artifact bytes differ: '+name)
  }
}
function writeOutputs(out,outputs) {
  mkdirSync(out,{recursive:true,mode:0o700})
  // Do not silently leave stale views in a reused output directory.
  const existing=verificationFiles(out)
  if(existing.some(name=>!Object.hasOwn(outputs,name))) throw Error('Output directory contains stale or unrelated files; use an empty directory')
  for(const [name,body] of Object.entries(outputs)){
    checkPath(name)
    const file=join(out,name)
    mkdirSync(join(file,'..'),{recursive:true,mode:0o700})
    const temp=file+'.'+process.pid+'.tmp'
    writeFileSync(temp,body,{mode:0o600,flag:'wx'})
    renameSync(temp,file)
  }
}

export function generate({root=process.cwd(),base,head,intentPath='docs/architecture/change-intent.json',cache,query}) {
  const git=createGit(root), t0=performance.now()
  if(!sha.test(base)||!sha.test(head)) throw Error('Exact full base and head commit IDs are required')
  if(git.resolveRef(base,'commit')!==base || git.resolveRef(head,'commit')!==head) throw Error('Base/head is not an exact commit')
  const allHead=git.tree(head),allBase=git.tree(base)
  const latest=new Map(allHead.map(f=>[f.path,f]))
  let sourceTexts=new Map()
  const read=path=>{
    if(!sourceTexts.has(path)) sourceTexts.set(path,readText(git,latest.get(path)))
    return sourceTexts.get(path)
  }
  const registries=Object.fromEntries(configPaths.flatMap(path=>{
    const parsed=parseOptional(read(path)); return parsed===undefined?[]:[[path,parsed]]
  }))
  const declarations=parseOptional(read(intentPath))
  const changes=git.diff(base,head), oldPaths=new Set(changes.map(x=>x.beforePath))
  const tools=Object.fromEntries(toolPaths.map(path=>[path,digest(readFileSync(join(toolDir,path)))]))
  const trackedTools=toolPaths.filter(path=>latest.has(trackedToolPath(path)))
  const trackedCore=trackedTools.filter(path=>!path.startsWith('../'))
  if((trackedCore.length && trackedTools.length!==toolPaths.length)||
      trackedTools.some(path=>digest(read(trackedToolPath(path))??'')!==tools[path])) {
    throw Error('Executing OLAB tooling does not match requested head source; use the exact checked-out generator')
  }
  const parserVersions={typescript:ts.version,yaml:require('yaml/package.json').version,saxes:require('saxes/package.json').version}
  const lock=parseOptional(read('package-lock.json'))
  if(lock && Object.entries(parserVersions).some(([name,version])=>lock.packages?.['node_modules/'+name]?.version!==version)) {
    throw Error('Installed parsers do not match requested head lockfile; install its locked tooling')
  }
  const inputs=Object.fromEntries([
    ...configPaths,intentPath,'package-lock.json','tsconfig.json','tsconfig.app.json',
  ].filter(path=>latest.has(path)).sort(compare).map(path=>[path,latest.get(path).oid]))
  // Cache only syntactic per-file facts, not expanded dependency or architecture outputs.
  const fingerprint=digest(json({tool:VERSION, objects:tools['objects.mjs'], parserSource:tools['parser.mjs'],
    parsers:parserVersions,node:process.versions.node, lock:inputs['package-lock.json'],
    tsconfigs:[inputs['tsconfig.json'],inputs['tsconfig.app.json']],
    registrySchema:registries['scripts/omair/registry.json']?.schema??null}))
  const refPaths=new Set((registries['scripts/omair/registry.json']?.features??[]).flatMap(feature=>
    Object.values(feature.domains??{}).flatMap(domain=>(domain.refs??[]).map(ref=>ref.path))))
  // Exact legacy anchor validation needs source text; prefetch referenced blobs in groups.
  sourceTexts=new Map([...sourceTexts,...prefetchText(git,allHead.filter(f=>refPaths.has(f.path)))])
  const current=scan(git,allHead,{cache,fingerprint})
  const old=scan(git,allBase.filter(file=>oldPaths.has(file.path)),{cache,fingerprint})
  const graph=buildGraph(current.files,registries)
  const allFacts=new Map(current.files.map(file=>[file.path,file]))
  for(const file of old.files)allFacts.set(file.path,file)
  // Resolve former imports against the old path set; a deleted target cannot resolve in HEAD.
  const priorEdges=buildGraph(allBase.map(({path})=>{
    const fact=allFacts.get(path)
    return {path,language:fact?.language,imports:fact?.imports??[]}
  })).edges
  const mapping=buildMapping({changes,before:old.files,after:current.files,intent:declarations,intentPath,
    base,registries,graph,priorEdges})
  const review=drift(graph,current.files,registries,changes,read)
  const foundation=verifyFoundation(registries[foundationPath],read)
  const views=renderBlueprint({files:current.files,graph,registries,reviewed:registries['docs/architecture/reviewed-blueprint.json'],foundation:foundation.rows})
  const contracts=contractInventory(current.files,read)
  const outputs={
    'foundation.json':json(foundation),
    'contract-inventory.json':json(contracts),
    'facts.json':json({schema:1,files:current.files.map(({references,...file})=>({...file,referenceCount:references?.length??0}))}),
    'dependencies.json':json(graph), 'change-mapping.json':json(mapping), 'drift.json':json(review),
    ...Object.fromEntries(Object.entries(views).map(([path,body])=>['blueprint/'+path,typeof body==='string'?body:json(body)])),
  }
  if(query) {
    const symbolAt=query.lastIndexOf('#')
    const path=latest.has(query)?query:symbolAt>0?query.slice(0,symbolAt):query
    const file=current.files.find(f=>f.path===path)
    if(!file || (query!==path&&!file.symbols.some(s=>s.id===query.slice(symbolAt+1)))) {
      throw Error('Impact target is not an exact tracked path or parsed path#symbol ID')
    }
    outputs['impact.json']=json(impact(graph,query))
  }
  const actionable=new Set(['EXPLICIT_STATIC_BOUNDARY_VIOLATION','APPROVED_SOURCE_ASSERTION_CHANGED',
    'INVALID_BOUNDARY_RULE_SCHEMA','INVALID_BOUNDARY_RULE','INVALID_PROTECTED_ASSERTION',
    'DUPLICATE_CONTROL_ID','DUPLICATE_SCENARIO_ID','DUPLICATE_FEATURE_ID','CHANGED_SOURCE_EVIDENCE_STALE'])
  const blocking=[...review.findings.filter(f=>actionable.has(f.code)),...foundation.findings,
    ...contracts.tsContracts.flatMap(row=>row.missing.filter(()=>trackedCore.length>0).map(symbol=>({code:'STALE_CONTRACT_DECLARATION',path:row.path,symbol})))]
  const status=blocking.length?'EXPLICIT_DRIFT':mapping.status==='COMPLETE'?'MAPPING_COMPLETE_REVIEW_REQUIRED':'PARTIAL_MAPPING'
  const headTree=git.resolveRef(head,'tree')
  const blueprint=JSON.parse(views['blueprint-index.json'])
  outputs['owner-index.json']=json(ownerIndex({base,head,tree:headTree,status,tracked:allHead.length,changed:mapping.total,
    mapped:mapping.mapped,views:blueprint.views.length,modules:blueprint.modules.length,
    foundationRefs:foundation.rows.flatMap(row=>row.refs).length,findings:blocking.length+mapping.findings.length}))
  outputs['manifest.json']=json({
    schema:1,version:VERSION, repository:'orbisaideveloper/orbis-khata',
    base:{commit:base,tree:git.resolveRef(base,'tree')},head:{commit:head,tree:headTree},
    parserVersions,node:process.versions.node,syntaxCacheFingerprint:fingerprint,inputHashes:inputs,toolHashes:tools,
    toolBasis:trackedCore.length?'EXACT_HEAD_TOOL_BLOBS':'HISTORICAL_HEAD_SCANNED_WITH_LOCAL_TOOL',
    inputsRootDigest:digest(json(allHead)), outputHashes:Object.fromEntries(Object.entries(outputs).map(([name,body])=>[name,digest(body)])),
    status, blockingDrift:blocking, coverage:{tracked:allHead.length,changed:mapping.total,mapped:mapping.mapped},
    knownLimitations:['Static evidence only. No tests, grants, deployments or runtime graph inferred.',
      'Per-language parser levels and unknowns are in facts.json; missing semantic declarations are explicit.',
      'Cache is local, not a trust root; verification rebuilds from immutable objects without cache.',
      'Git rename similarity is evidence, not a semantic identity decision.'],
  })
  return {outputs,status, stats:{durationMs:Number((performance.now()-t0).toFixed(1)),current:current.stats,before:old.stats}}
}

function main(args) {
  const values=new Map();const options=new Set(['--base','--head','--intent','--out','--cache','--verify','--impact','--root'])
  const flags=new Set(['--allow-unmapped'])
  while(args.length){
    const key=args.shift()
    if(values.has(key))throw Error('Duplicate option: '+key)
    if(flags.has(key)){values.set(key,true);continue}
    if(!options.has(key)||!args.length||args[0].startsWith('--'))throw Error('Unknown or missing-value argument: '+key)
    values.set(key,args.shift())
  }
  if(!values.has('--out')&&!values.has('--verify'))throw Error('Provide --out DIR or --verify DIR')
  const out=values.has('--out')?safeRoot(values.get('--out')):null
  const verify=values.has('--verify')?safeRoot(values.get('--verify')):null
  const cache=values.has('--cache')?safeRoot(values.get('--cache')):null
  if(verify&&out===verify)throw Error('Cannot overwrite directory being independently verified')
  if(verify&&!statSync(verify).isDirectory())throw Error('Verification target must be a directory')
  if(cache&&(cache===out||cache===verify))throw Error('Cache and artifact directories must be separate')
  const result=generate({root:values.get('--root'),base:values.get('--base'),head:values.get('--head'),
    intentPath:values.get('--intent'),cache:verify?undefined:cache,query:values.get('--impact')})
  if(verify)compareContent(verify,result.outputs)
  if(out)writeOutputs(out,result.outputs)
  console.log(JSON.stringify({status:result.status,verified:Boolean(verify),...result.stats}))
  if(result.status==='EXPLICIT_DRIFT'||(result.status==='PARTIAL_MAPPING'&&!values.has('--allow-unmapped')))process.exitCode=2
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))try{main(process.argv.slice(2))}
catch(error){console.error('OLAB:',error.message);process.exitCode=1}
