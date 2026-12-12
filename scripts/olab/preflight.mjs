import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, realpathSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createGit, json } from './objects.mjs'

const sha = /^[a-f0-9]{40}$/u
const main = 'refs/heads/main'
const oid = value => typeof value === 'string' && sha.test(value) && !/^0+$/u.test(value)
const noReplace = { ...process.env, GIT_NO_REPLACE_OBJECTS: '1', GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: '' }
export function reviewedRange(base, head, { ref, ancestor }) {
  if (!oid(base) || !oid(head) || base === head) throw Error('Distinct, nonzero full base/head SHAs required')
  if (ref(base) !== base || ref(head) !== head) throw Error('Exact committed history unavailable; fetch the base explicitly')
  if (!ancestor(base, head)) throw Error('Base is not an ancestor of pushed HEAD')
  return { base, head }
}

export function eventRange(event, expectedHead) {
  if (event?.ref!==main || event?.repository?.full_name!=='orbisaideveloper/orbis-khata' ||
      event.deleted || event.created || event.forced || !oid(event.before) || !oid(event.after) ||
      event.after!==expectedHead || event.before===event.after) throw Error('Invalid main push provenance')
  return {base:event.before,head:event.after}
}

export function draftObjects(g, base, head) {
  const after=new Map(g.tree(head).map(row=>[row.path,row]))
  const before=new Map(g.tree(base).map(row=>[row.path,row]))
  return g.diff(base,head).map(row=>{
    const old=before.get(row.beforePath), current=after.get(row.path)
    const bind=x=>x?x.mode+':'+x.oid:null
    if (!current && !old) throw Error('Cannot bind changed path')
    return {...row, beforeObject:bind(old), reviewedObjectCandidate:current?bind(current):'D:'+bind(old)}
  })
}

export function pushRange(url, records) {
  // Purpose-built optional hook: other repository URLs are outside its scope.
  const allowed = new Set(['https://github.com/orbisaideveloper/orbis-khata.git',
    'https://github.com/orbisaideveloper/orbis-khata', 'git@github.com:orbisaideveloper/orbis-khata.git'])
  if (!allowed.has(url)) return null
  const destinations = records.trim().split(/\r?\n/u).filter(Boolean).map(line => {
    const fields = line.trim().split(/\s+/u)
    if (fields.length !== 4) throw Error('Invalid Git pre-push protocol')
    return fields
  }).filter(fields => fields[2] === main)
  if (!destinations.length) return null
  if (destinations.length !== 1) throw Error('Ambiguous main destination')
  const [, head, , base] = destinations[0]
  if (!oid(base) || !oid(head)) throw Error('Main create/delete is outside the verified push range')
  return { base, head }
}

function git(...args) {
  return execFileSync('git', args, { env: noReplace, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}
function ancestor(a, b) {
  try { git('merge-base','--is-ancestor',a,b); return true }
  catch { return false }
}
function verify(base, head, directory) {
  reviewedRange(base, head, { ref: x => git('rev-parse','--verify',x+'^{commit}'), ancestor })
  if (git('rev-parse','HEAD') !== head || git('status','--porcelain','--untracked-files=no')) {
    throw Error('Use a clean checkout of the exact candidate HEAD')
  }
  const request = resolve(directory)
  const root = git('rev-parse','--show-toplevel')
  const gitDir = resolve(git('rev-parse','--absolute-git-dir'))
  const inRepo = path=>[root,gitDir].some(p=>path===p || path.startsWith(p+'/'))
  if (inRepo(request)) throw Error('Use an evidence directory outside repository')
  mkdirSync(request, { recursive: true, mode: 0o700 })
  const out=realpathSync(request)
  if (inRepo(out)) throw Error('Evidence directory resolves inside repository')
  const input = ['--base',base,'--head',head]
  const cli = fileURLToPath(new URL('cli.mjs',import.meta.url))
  const snapshot = join(out,'snapshot')
  mkdirSync(snapshot,{mode:0o700})
  for (const phase of ['--out','--verify']) {
    try { process.stdout.write(execFileSync(process.execPath,[cli,...input,phase,snapshot],{env:noReplace,encoding:'utf8'})) }
    catch (error) { if (error.stdout) process.stdout.write(error.stdout); throw error }
  }
}
if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try {
    const [first,second,third,extra]=process.argv.slice(2)
    if (extra || !third) throw Error('Usage: preflight BASE HEAD EVIDENCE_DIR; hook: preflight --hook REMOTE_URL EVIDENCE_DIR')
    if (first==='--draft') {
      reviewedRange(second, third, { ref: x => git('rev-parse','--verify',x+'^{commit}'), ancestor })
      console.log(json({ status:'UNREVIEWED_CANDIDATES_NOT_INTENT', rows:draftObjects(createGit(),second,third) }))
    } else {
      let range = {base:first,head:second}
      if (first==='--hook') range=pushRange(second,readFileSync(0,'utf8'))
      if (first==='--event') range=eventRange(JSON.parse(readFileSync(second,'utf8')), process.env.GITHUB_SHA)
      if (range) verify(range.base,range.head,third)
    }
  } catch (error) {
    console.error(error.stderr?.toString().trim() || error.message)
    process.exitCode=1
  }
}
