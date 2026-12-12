import { lstatSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { compare, digest, json } from './objects.mjs'

export const targetId = '1-qbdfIiWw-UvPN47dV4-sLzKuz4C7mRvgtiSyLxx5vg'
const repository = 'orbisaideveloper/orbis-khata'
const sha = /^[a-f0-9]{40}$/u
const hash = /^[a-f0-9]{64}$/u
const pathPattern = /^[A-Za-z0-9._/-]{1,240}$/u
const safePath = path => typeof path === 'string' && pathPattern.test(path) &&
  path.split('/').every(part => part && !['.','..'].includes(part))
const draw = (value, pattern) => typeof value === 'string' && pattern.test(value)
const count = x => Number.isSafeInteger(x) && x >= 0

export function makeReport(index, mapping, { base, head, tree, verification, recovery = null }) {
  if (![base,head,tree].every(x=>draw(x,sha)) || base===head || !draw(verification,hash)) throw Error('Invalid expected provenance')
  if (recovery!==null && !draw(recovery,/^[A-Za-z0-9_-]{10,150}$/u)) throw Error('Invalid private recovery file ID')
  const { sha256, ...body } = index
  if (!draw(sha256,hash) || digest(json(body))!==sha256 || body.repository!==repository ||
      body.base!==base || body.head!==head || body.tree!==tree ||
      body.evidence!=='LOCAL_STRUCTURAL_ONLY' || body.status!=='MAPPING_COMPLETE_REVIEW_REQUIRED') {
    throw Error('Index integrity, expected commit, or verification status mismatch')
  }
  const { changed, mapped, tracked, views, modules, foundationRefs, findings } = body.counts ?? {}
  if (![changed,mapped,tracked,views,modules,foundationRefs,findings].every(count) || mapped!==changed ||
      findings!==0 || views!==10 || mapping.status!=='COMPLETE' || mapping.total!==changed ||
      mapping.mapped!==mapped || !Array.isArray(mapping.rows) || mapping.rows.length!==changed ||
      !Array.isArray(mapping.findings) || mapping.findings.length) throw Error('Incomplete or inconsistent mapping')
  const paths = mapping.rows.map(row=>{
    if (!safePath(row.path) || !draw(row.status,/^(?:[AMDT]|R\d{1,3})$/u) || !row.semantic ||
        !Array.isArray(row.symbols) || !Array.isArray(row.unresolved) ||
        row.status.startsWith('R') && !safePath(row.beforePath)) throw Error('Unsafe or incomplete mapping row')
    return {path:row.path,status:row.status,previous:row.status.startsWith('R')?row.beforePath:null,
      symbols:row.symbols.length,unknowns:row.unresolved.length}
  }).sort((a,b)=>compare(a.path,b.path))
  if (new Set(paths.map(row=>row.path)).size!==changed) throw Error('Duplicate path row')
  return { repository, type:'local-architecture-verification', base,head,tree,verification,
    status:body.status, hosts:'NOT_ATTESTED', counts:{changed,mapped,tracked,views,modules,foundationRefs,findings}, paths,recovery }
}

export function planReport(existing, report) {
  const key = digest(json([report.repository, report.head, report.type, report.verification]))
  const checksum = digest(json(report))
  const prefix = '[OLAB_REPORT:'+key+':'
  const marker = prefix+checksum+']'
  const lines = existing.split(/\r?\n/u)
  const markers = lines.filter(line=>line.includes('[OLAB_REPORT:'+key))
  const c=report.counts
  const hosted=report.hosted
  const origin=hosted ? [
    'Automatic architecture implementation receipt (not independent audit) • '+report.repository,
    'Selected source '+report.head+' / '+report.tree+' · compared with '+report.base
  ] : ['OLAB implementation evidence • '+report.repository,
    'Verified local source '+report.head+' / '+report.tree+' · compared with '+report.base]
  const details=hosted ? [
    'Architecture tooling tests, exact push verification and separate source export: successful for this report.',
    'Application and independent hosted acceptance are not certified here. Static unknowns remain explicit.',
    'Run: https://github.com/'+report.repository+'/actions/runs/'+hosted.run+'/attempts/'+hosted.attempt,
    'Architecture artifact '+hosted.artifact+'; source recovery artifact '+hosted.recovery+'.',
    'Blueprint index SHA256 '+hosted.blueprint+'; snapshot manifest SHA256 '+hosted.manifest+'.'
  ] : ['GitHub hosted status is not attested by this record. Symbol counts are static; unknown relationships remain explicit.']
  const rows=[marker, ...origin,
    'Mapping '+c.mapped+'/'+c.changed+'; '+c.views+' views; '+c.modules+' modules; '+c.foundationRefs+' source anchors; '+c.findings+' drift findings.',
    ...details,
    ...report.paths.map(row=>row.status+' '+(row.previous?row.previous+' → ':'')+row.path+
      ' ('+row.symbols+' symbols; '+row.unknowns+' unknown annotations)'),
    ...(report.recovery?['Private recovery: https://drive.google.com/file/d/'+report.recovery+'/view']:[])]
  const rendered = rows.join('\n')
  const start = lines.indexOf(marker)
  if (markers.length===1 && start>=0 && lines.slice(start,start+rows.length).join('\n')===rendered) {
    return {status:'ALREADY_PRESENT', key, marker}
  }
  if (markers.length) return {status:'CONFLICT', key, marker}
  return {status:'APPEND_ON_MATCHING_REVISION', key, marker, targetId, text:'\n'+rendered+'\n'}
}

function readArtifact(dir,name) {
  const path=join(dir,name), stat=lstatSync(path)
  if (!stat.isFile() || stat.size>32*1024*1024) throw Error('Invalid evidence file: '+name)
  return readFileSync(path)
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try {
    const [dir,base,head,tree,verification,recovery]=process.argv.slice(2)
    const raw=readArtifact(dir,'manifest.json')
    if (digest(raw)!==verification) throw Error('Expected manifest digest differs')
    const manifest=JSON.parse(raw)
    const get=name=>{
      const bytes=readArtifact(dir,name)
      if (digest(bytes)!==manifest.outputHashes[name]) throw Error('Snapshot digest differs: '+name)
      return JSON.parse(bytes)
    }
    const existing=readFileSync(0,'utf8')
    console.log(json(planReport(existing,makeReport(get('owner-index.json'),get('change-mapping.json'),
      {base,head,tree,verification,recovery:recovery??null}))))
  } catch (error) {console.error(error.message);process.exitCode=1}
}
