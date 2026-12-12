import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { inspectSource } from './parser.mjs'

export const VERSION = 'olab-002/1'
export const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0
export const digest = value => createHash('sha256').update(value).digest('hex')
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort(compare).map(key => [key, canonical(value[key])]))
  }
  return value
}
export const json = value => JSON.stringify(canonical(value), null, 2) + '\n'

const decode = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const maxOutput = 32 * 1024 * 1024
const sourceLimit = 1024 * 1024
const oid = /^[a-f\d]{40}(?:[a-f\d]{24})?$/u

export function createGit(root = process.cwd()) {
  const run = (args, input) => execFileSync('git', ['-C', root, ...args], {
    input, maxBuffer: maxOutput, stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, LC_ALL: 'C', GIT_NO_REPLACE_OBJECTS: '1', GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: '', GIT_TERMINAL_PROMPT: '0' },
  })
  const resolveRef = (ref, type) => {
    if (typeof ref !== 'string' || !ref || /[\x00-\x20]/u.test(ref)) throw Error('Invalid Git reference')
    const value = decode.decode(run(['rev-parse','--verify','--end-of-options',ref+'^{'+type+'}'])).trim()
    if (!oid.test(value)) throw Error('Git reference did not resolve to a full object ID')
    return value
  }
  function tree(commit) {
    return decode.decode(run(['ls-tree','-rlz','--full-tree',commit])).split('\0').filter(Boolean).map(row => {
      const tab = row.indexOf('\t'), [mode,type,object,bytes] = row.slice(0,tab).trim().split(/ +/u)
      return { path: row.slice(tab+1), mode, type, oid: object, bytes: bytes === '-' ? null : Number(bytes) }
    }).sort((a,b)=>compare(a.path,b.path))
  }
  function diff(base,head) {
    const input = decode.decode(run(['diff','--name-status','-z','--find-renames=50%','--no-ext-diff','--no-textconv',base,head,'--'])).split('\0')
    const out=[]
    for (let i=0; input[i];) {
      const status=input[i++], from=input[i++]
      if (!from || !/^(?:[AMDT]|R\d{1,3})$/u.test(status)) throw Error('Unhandled committed Git diff status: '+status)
      if (status[0]==='R') {
        const to=input[i++]
        if (!to) throw Error('Rename destination missing')
        out.push({ status, path:to, beforePath:from })
      } else out.push({ status, path:from, beforePath:status==='A'?null:from })
    }
    const n=decode.decode(run(['diff','--numstat','-z','--find-renames=50%','--no-ext-diff','--no-textconv',base,head,'--'])).split('\0')
    const counts=new Map()
    for(let i=0;n[i];){
      const row=n[i++]; const t=row.indexOf('\t'), u=row.indexOf('\t',t+1)
      const a=row.slice(0,t), d=row.slice(t+1,u)
      let path=row.slice(u+1)
      if(!path){ i++; path=n[i++] }
      counts.set(path,{added:a==='-'?null:Number(a),deleted:d==='-'?null:Number(d)})
    }
    return out.map(row=>({...row, lines:counts.get(row.path)??null})).sort((a,b)=>compare(a.path,b.path))
  }
  function readBatch(ids) {
    if (ids.some(id=>!oid.test(id))) throw Error('Object list contains an invalid ID')
    if (!ids.length) return []
    const output=run(['cat-file','--batch'],ids.join('\n')+'\n')
    let cursor=0
    return ids.map(id=>{
      const eol=output.indexOf(10,cursor)
      const [actual,type,size]=output.subarray(cursor,eol).toString('ascii').split(' ')
      const length=Number(size)
      if (actual!==id || type!=='blob' || !Number.isSafeInteger(length) || length<0 ||
          output[eol+length+1]!==10) throw Error('Unexpected Git blob reply: '+id)
      const content=output.subarray(eol+1,eol+1+length)
      cursor=eol+length+2
      return content
    })
  }
  return { resolveRef, tree, diff, readBatch }
}

const skipped = (kind,reason) => ({language:kind,level:'inventory-only',symbols:[],imports:[],references:[],unknowns:[reason]})
function inspect(entry, bytes) {
  if (bytes.includes(0)) return skipped('binary','binary bytes not parsed; Git identity retained')
  let content
  try { content=decode.decode(bytes) }
  catch { return skipped('non-utf8','unsupported text encoding; Git identity retained') }
  return inspectSource(entry.path,content)
}

export function cacheKey(entry,fingerprint) {
  return digest(json([VERSION,fingerprint,entry.path,entry.mode,entry.oid]))
}
function readCache(directory,key) {
  if (!directory) return undefined
  try {
    const saved=JSON.parse(readFileSync(resolve(directory,key+'.json'),'utf8'))
    if(saved.key===key && saved.checksum===digest(json(saved.facts)) && Array.isArray(saved.facts.symbols)) return saved.facts
  } catch { /* missing, malformed or corrupt cache: recompute */ }
}
function writeCache(directory,key,facts) {
  if (!directory) return
  const path=resolve(directory,key+'.json'), temp=path+'.'+process.pid+'.tmp'
  writeFileSync(temp,json({key,facts,checksum:digest(json(facts))}),{mode:0o600})
  renameSync(temp,path)
}
const readable = entry => entry?.type==='blob' && ['100644','100755'].includes(entry.mode) && entry.bytes<=sourceLimit
function textOf(blob) {
  try {return blob.includes(0)?null:decode.decode(blob)}
  catch {return null}
}
export function readText(git,entry) {
  return readable(entry)?textOf(git.readBatch([entry.oid])[0]):null
}
function batchFor(git,list,consume) {
  for(let i=0;i<list.length;){
    let stop=i, size=0
    do { size+=list[stop++].bytes } while(stop<list.length && size+list[stop].bytes < maxOutput/2)
    const group=list.slice(i,stop), blobs=git.readBatch(group.map(entry=>entry.oid))
    group.forEach((entry,index)=>consume(entry,blobs[index]))
    i=stop
  }
}
export function prefetchText(git, entries) {
  const out=new Map()
  batchFor(git,entries.filter(readable),(entry,blob)=>out.set(entry.path,textOf(blob)))
  return out
}

export function scan(git, entries, { cache, fingerprint }={}) {
  const stats={hits:0,parsed:0,inventoryOnly:0}
  const facts=new Map(), missing=[]
  if (cache) mkdirSync(cache,{recursive:true,mode:0o700})
  for (const entry of entries) {
    if (entry.type!=='blob' || !['100644','100755'].includes(entry.mode)||entry.bytes>sourceLimit) {
      facts.set(entry.path,skipped(entry.type,'non-regular or oversized entry; Git identity retained'))
      stats.inventoryOnly++
      continue
    }
    const key=cacheKey(entry,fingerprint), cached=readCache(cache,key)
    if (cached) { facts.set(entry.path,cached);stats.hits++;continue }
    missing.push({entry,key})
  }
  // Group immutable object reads instead of spawning Git once per parsed file.
  const keys=new Map(missing.map(({entry,key})=>[entry.path,key]))
  batchFor(git,missing.map(({entry})=>entry),(entry,blob)=>{
    const parsed=inspect(entry,blob)
    facts.set(entry.path,parsed)
    writeCache(cache,keys.get(entry.path),parsed)
    stats.parsed++
  })
  return { files:entries.map(entry=>({...entry,...facts.get(entry.path)})), stats }
}
