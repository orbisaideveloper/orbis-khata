import { openSync, closeSync, fstatSync, readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import { cases, databaseIds } from './recovery-report.mjs'

const statuses = new Set(['PASS','FAIL','INVALID','BLOCKED'])
const digestPattern = /^[a-f0-9]{64}$/u
const shaPattern = /^[a-f0-9]{40}$/u
const runPattern = /^\d{1,22}$/u
export function sourceMeta({GITHUB_SHA:sha,GITHUB_RUN_ID:run,GITHUB_RUN_ATTEMPT:attempt} = {}) {
  return shaPattern.test(sha ?? '') && runPattern.test(run ?? '') && runPattern.test(attempt ?? '') ?
    {sha,run,attempt} : undefined
}
export function mergeFinance(expected, quality, database) {
  const accepted = (source, run, attempt) => source?.mode === 'report-only' && source.origin?.sha === expected.sha &&
    runPattern.test(source.origin.run) && runPattern.test(source.origin.attempt) && source.origin.run === run && source.origin.attempt === attempt
  const q = accepted(quality, expected.qualityRun, expected.qualityAttempt) ? quality : undefined
  const d = accepted(database, expected.webRun, expected.webAttempt) ? database : undefined
  const resultsOf = (ids, rows) => ids.map(id=>{
    const matches = Array.isArray(rows) ? rows.filter(row=>row.id===id) : []
    const state = matches[0]?.result
    return {id,result: matches.length > 1 ? 'INVALID' : statuses.has(state) ? state : 'BLOCKED'}
  })
  const local = resultsOf(cases.map(([id])=>id),q?.local)
  const postgres = resultsOf(databaseIds,d?.postgres)
  const checks = [...local,...postgres].map(row=>row.result)
  const observation = q?.findings?.find(row=>row.id==='OP-01')
  const state = ['CORRECTED_IN_SYNTHETIC_FIXTURE','REGRESSION_DETECTED','INVALID_OBSERVATION'].includes(observation?.state) ?
    observation.state : 'BLOCKED'
  function provenance(report, keys) {
    if (!report) return null
    return {run:report.origin.run,attempt:report.origin.attempt,
      ...Object.fromEntries(keys.filter(key=>digestPattern.test(report.provenance?.[key] ?? '')).map(key=>[key,report.provenance[key]]))}
  }
  return {mode:'report-only', sha:expected.sha, local, postgres, op01:state,
    executedRegressions:checks.includes('FAIL')?'FAIL':checks.includes('INVALID')?'INVALID':
      checks.every(result=>result==='PASS')?'PASS':'PARTIAL_OR_BLOCKED',
    certification:'Not product, hosted release or physical certification',
    provenance:{quality:provenance(q,['vitest','observation']),postgres:provenance(d,['postgres'])}}
}
function bounded(file) {
  if (!file || file==='-') return
  try {
    const fd=openSync(file,'r')
    try {
      const stat=fstatSync(fd)
      if (!stat.isFile() || stat.size>128*1024) return
      const bytes=readFileSync(fd)
      if (bytes.length>128*1024) return
      return {doc:JSON.parse(bytes.toString('utf8')), digest:createHash('sha256').update(bytes).digest('hex')}
    } finally { closeSync(fd) }
  } catch { return undefined }
}
function run() {
  const [qualityFile,databaseFile,output] = process.argv.slice(2)
  const github = sourceMeta(process.env)
  if (!github || !output) throw new Error('Exact run metadata and output required')
  const q=bounded(qualityFile), d=bounded(databaseFile)
  const report=mergeFinance({sha:github.sha,qualityRun:process.env.OMAIR_QUALITY_RUN_ID,qualityAttempt:process.env.OMAIR_QUALITY_RUN_ATTEMPT,webRun:github.run,webAttempt:github.attempt},q?.doc,d?.doc)
  writeFileSync(output, JSON.stringify({...report, inputs:{
    quality:report.provenance.quality && q?.digest, postgres:report.provenance.postgres && d?.digest,
  }},null,2)+'\n')
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) run()
