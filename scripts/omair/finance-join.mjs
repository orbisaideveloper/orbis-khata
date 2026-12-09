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
// The artifact is uploaded before the Quality job finishes. A still-running
// Quality job can supply completed financial assertions, not certify itself.
export function selectQualityRun(runs, sha, workflowId) {
  if (!shaPattern.test(sha ?? '') || !runPattern.test(workflowId ?? '') || !Array.isArray(runs)) return
  const exact = runs.filter(run => run?.head_sha === sha && run.head_branch === 'main' &&
    run.event === 'push' && String(run.workflow_id) === workflowId && Number.isSafeInteger(run.id) &&
    Number.isSafeInteger(run.run_attempt) && run.id > 0 && run.run_attempt > 0)
  exact.sort((a,b) => b.id - a.id || b.run_attempt - a.run_attempt)
  const candidate = exact[0]
  if (candidate?.status !== 'in_progress' &&
      !(candidate?.status === 'completed' && candidate.conclusion === 'success')) return
  return {run:String(candidate.id),attempt:String(candidate.run_attempt)}
}
export function mergeFinance(expected, quality, database) {
  const accepted = (source, run, attempt) => source?.mode === 'report-only' && source.origin?.sha === expected.sha &&
    runPattern.test(source.origin.run) && runPattern.test(source.origin.attempt) && source.origin.run === run && source.origin.attempt === attempt
  const q = accepted(quality, expected.qualityRun, expected.qualityAttempt) &&
    digestPattern.test(quality.provenance?.vitest ?? '') ? quality : undefined
  const d = accepted(database, expected.webRun, expected.webAttempt) &&
    digestPattern.test(database.provenance?.postgres ?? '') ? database : undefined
  const resultsOf = (ids, rows) => ids.map(id=>{
    const matches = Array.isArray(rows) ? rows.filter(row=>row?.id===id) : []
    const state = matches[0]?.result
    return {id,result: matches.length > 1 ? 'INVALID' : statuses.has(state) ? state : 'BLOCKED'}
  })
  const local = resultsOf(cases.map(([id])=>id),q?.local)
  const postgres = resultsOf(databaseIds,d?.postgres)
  const checks = [...local,...postgres].map(row=>row.result)
  const findings = Array.isArray(q?.findings) ? q.findings.filter(row=>row?.id==='OP-01') : []
  const state = findings.length > 1 ? 'INVALID_OBSERVATION' :
    digestPattern.test(q?.provenance?.observation ?? '') &&
    ['CORRECTED_IN_SYNTHETIC_FIXTURE','REGRESSION_DETECTED','INVALID_OBSERVATION'].includes(findings[0]?.state) ?
      findings[0].state : 'BLOCKED'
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
  if (qualityFile === '--select-quality-run') {
    const input = bounded(databaseFile)
    const selected = selectQualityRun(input?.doc?.workflow_runs,process.env.GITHUB_SHA,output)
    if (selected) console.log(selected.run + '\t' + selected.attempt)
    return
  }
  const github = sourceMeta(process.env)
  if (!github || !output) throw new Error('Exact run metadata and output required')
  const q=bounded(qualityFile), d=bounded(databaseFile)
  const report=mergeFinance({sha:github.sha,qualityRun:process.env.OMAIR_QUALITY_RUN_ID,qualityAttempt:process.env.OMAIR_QUALITY_RUN_ATTEMPT,webRun:github.run,webAttempt:github.attempt},q?.doc,d?.doc)
  writeFileSync(output, JSON.stringify({...report, inputs:{
    quality:report.provenance.quality && q?.digest, postgres:report.provenance.postgres && d?.digest,
  }},null,2)+'\n')
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) run()
