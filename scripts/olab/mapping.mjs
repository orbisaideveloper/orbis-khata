import { compare } from './objects.mjs'

const views = /^(?:B0[1-9]|B10)$/u
const requiredText = ['problem','intent','behavior','contract','persistence','verification','reviewNotes']
const hasText = value => typeof value==='string' && value.trim().length>0
const uniqueStrings = values => Array.isArray(values) && values.every(hasText) && new Set(values).size===values.length

function changedSymbols(before,after,path,beforePath,status) {
  const previous = new Map((before?.symbols??[]).map(symbol=>[symbol.id,symbol]))
  const current = new Map((after?.symbols??[]).map(symbol=>[symbol.id,symbol]))
  const ids = [...new Set([...previous.keys(),...current.keys()])].sort(compare)
  return ids.flatMap(id=>{
    const old=previous.get(id), next=current.get(id)
    const delta=!old?'added':!next?'removed':old.hash!==next.hash?'modified':status.startsWith('R')?'moved':null
    if (!delta) return []
    return [{ id, delta, before:old??null, after:next??null,
      identity: { previous:old?beforePath+'#'+id:null, current:next?path+'#'+id:null } }]
  })
}

function validateGroup(group,features,controls,knownTests) {
  const errors=[]
  if (!group || typeof group!=='object' || Array.isArray(group)) return ['Invalid group object']
  for (const key of requiredText) if(!hasText(group[key])) errors.push('Missing '+key)
  if(!uniqueStrings(group.features)||!group.features.length||group.features.some(id=>!features.has(id))) errors.push('features must be existing unique feature IDs')
  if(!uniqueStrings(group.controls)||group.controls.some(id=>!controls.has(id))) errors.push('controls must be known unique source#ID values')
  if(!uniqueStrings(group.views)||!group.views.length||group.views.some(id=>!views.test(id))) errors.push('views must be existing unique view IDs')
  if(!uniqueStrings(group.tests)||group.tests.some(id=>!knownTests.has(id))) errors.push('tests must be unique tracked test paths or existing registered IDs (or [] with reason)')
  if(!uniqueStrings(group.evidence)||!group.evidence.length) errors.push('evidence references required')
  if(!['NONE','COMPATIBLE','NEEDS-REVIEW','BLOCKED'].includes(group.syncV2)) errors.push('Invalid Sync v2 disposition')
  for (const key of ['scopeReason','testReason','syncReason']) if(!hasText(group[key])) errors.push('Missing '+key)
  return errors
}

function adjacency(edges) {
  const adjacent=new Map()
  for(const edge of edges){
    if(edge.certainty!=='static') continue
    if(!adjacent.has(edge.from)) adjacent.set(edge.from,{dependencies:new Set(),consumers:new Set()})
    if(!adjacent.has(edge.to)) adjacent.set(edge.to,{dependencies:new Set(),consumers:new Set()})
    adjacent.get(edge.from).dependencies.add(edge.to)
    adjacent.get(edge.to).consumers.add(edge.from)
  }
  return adjacent
}

export function buildMapping({changes,before,after,intent,intentPath,base,registries,graph,priorEdges=[]}) {
  const oldFiles=new Map(before.map(x=>[x.path,x])), newFiles=new Map(after.map(x=>[x.path,x]))
  const features=new Set((registries['scripts/omair/registry.json']?.features??[]).map(x=>x.id))
  const controls=new Set((registries['scripts/web-e2e/controls.json']?.files??[])
    .flatMap(f=>f.controls.map(c=>f.source+'#'+c.id)))
  const knownTests=new Set([...before,...after].map(f=>f.path)
    .filter(path=>/(?:\.(?:test|spec)\.[cm]?[jt]sx?$|(?:^|\/)test_[^/]+\.py$|(?:^|\/)verify-[^/]+\.mjs$|\/(?:androidTest|test)\/)/u.test(path)))
  for(const scenario of graph.scenarios??[]) if(typeof scenario.id==='string') knownTests.add(scenario.id)
  const found=new Map(), errors=[]
  if (!intent || intent.schema!==1 || intent.base!==base || !Array.isArray(intent.groups)) {
    errors.push({code:'INTENT_MISSING_OR_WRONG_BASE',path:null})
  } else {
    for(const [i,group] of intent.groups.entries()){
      const problems=validateGroup(group,features,controls,knownTests)
      if (!uniqueStrings(group?.paths) || !group.paths.length) problems.push('paths must be a nonempty list of unique tracked paths')
      for(const detail of problems) errors.push({code:'INVALID_INTENT',group:i,detail})
      for(const path of (Array.isArray(group?.paths)?group.paths:[])){
        if(typeof path!=='string') continue
        if(found.has(path)) errors.push({code:'DUPLICATE_INTENT_PATH',path})
        found.set(path,found.has(path)||problems.length?null:{...group,paths:undefined})
      }
    }
  }
  const listed=new Set(changes.map(change=>change.path))
  const objects=intent?.reviewedObjects
  if(!objects || typeof objects!=='object' || Array.isArray(objects)) {
    errors.push({code:'INTENT_OBJECTS_REQUIRED',path:null})
  } else for(const path of Object.keys(objects)) {
    if(!listed.has(path)) errors.push({code:'EXTRANEOUS_REVIEWED_OBJECT',path})
  }
  for(const path of found.keys()) if(!listed.has(path)) errors.push({code:'EXTRANEOUS_INTENT_PATH',path})
  const currentLinks=adjacency(graph.edges??[]), priorLinks=adjacency(priorEdges)
  const rows=changes.map(change=>{
    const old=oldFiles.get(change.beforePath), next=newFiles.get(change.path)
    const bound=next?next.mode+':'+next.oid:old?'D:'+old.mode+':'+old.oid:null
    // The declaration cannot embed its own Git blob without self-reference.
    // Its actual blob is still pinned by the enclosing immutable manifest.
    const objectMatches=objects&&Object.hasOwn(objects,change.path)&&
      (change.path===intentPath ? objects[change.path]==='SELF-DECLARATION' : objects[change.path]===bound)
    const declared=found.get(change.path)??null
    const semantic=objectMatches?declared:null
    if(declared&&!objectMatches) errors.push({code:'STALE_OR_MISSING_REVIEWED_OBJECT',path:change.path})
    if(!semantic) errors.push({code:'UNMAPPED_PATH',path:change.path})
    const shape = file => file ? { object:file.oid, mode:file.mode, language:file.language, evidence:file.level } : null
    const links=currentLinks.get(change.path), earlier=priorLinks.get(change.beforePath)
    return {...change, prior:shape(old), current:shape(next),
      symbols:changedSymbols(old,next,change.path,change.beforePath,change.status),
      dependencies:[...(links?.dependencies??[])].sort(compare),
      consumers:[...(links?.consumers??[])].sort(compare),
      previousDependencies:[...(earlier?.dependencies??[])].sort(compare),
      previousConsumers:[...(earlier?.consumers??[])].sort(compare),
      tombstone:change.status==='D' ? { path:change.path, object:old?.oid??null } : null,
      rename:change.status.startsWith('R') ? {from:change.beforePath,to:change.path,
        likeness:Number(change.status.slice(1)),basis:'Git similarity; review ambiguous subject identity'} : null,
      unresolved:[...new Set([...(old?.unknowns??[]),...(next?.unknowns??[])])].sort(compare),
      semantic:semantic ? {...semantic, status:'DECLARED_NOT_EXECUTED'} : null}
  })
  const mapped=rows.filter(row=>row.semantic).length
  return { schema:1, status:errors.length?'PARTIAL':'COMPLETE', total:rows.length, mapped,
    percentage:rows.length?100*mapped/rows.length:100, rows,
    findings:errors, note:'Tracked-path accounting; this is not runtime certification or test execution. Non-runtime and unresolved effects require an owner-supplied rationale.' }
}
