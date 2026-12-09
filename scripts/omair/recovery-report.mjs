import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const repository = 'tests/daily-ledger/repository.test.ts'
const form = 'src/daily-ledger/BusinessEntryForm.test.tsx'
const probe = 'tests/omair/financial-recovery-observation.test.ts'
export const observationTitle = 'recovers the original OP-01 intent after a committed receipt loses acknowledgement and the form remounts'
const pg = JSON.parse(readFileSync(new URL('../web-e2e/database-cases.json', import.meta.url), 'utf8'))
export const cases = [
  ['RESTART', repository, 'survives restart and lost acknowledgement without duplicates; enforces owner isolation'],
  ['ARCHIVE', repository, 'round-trips every financial lineage and durable outbox through encrypted SQLite recovery'],
  ['INTERRUPTED-RESTORE', repository, 'preserves a valid prefix after an interrupted restore and appends missing rows exactly once'],
  ['INVALID-ARCHIVE', repository, 'rejects malformed, forged, truncated and wrong-key snapshots before touching data'],
  ['BUSINESS-CORRECTION', repository, 'isolates business accounts, restores encrypted history and posts atomic corrections exactly once'],
  ['MOUNTED-RETRY', form, 'keeps ambiguous save retries on the same operation ID and retains the submitted reference'],
  ['OP-01-RECOVERY', probe, observationTitle],
]
export const databaseIds = ['DB-01','DB-11','DB-13']
function testResult(report, path, title) {
  if (report === undefined) return 'BLOCKED'
  if (!Array.isArray(report?.testResults)) return 'INVALID'
  const files = report.testResults.filter(f=> f.name === path || f.name?.endsWith('/'+path))
  if (!files.length) return 'BLOCKED'
  if (files.length !== 1 || !Array.isArray(files[0].assertionResults)) return 'INVALID'
  const checks = files[0].assertionResults.filter(t=>t.title===title)
  if (!checks.length || (checks.length===1 && ['pending','skipped','todo'].includes(checks[0].status))) return 'BLOCKED'
  if (checks.length !== 1) return 'INVALID'
  return checks[0].status==='passed' && files[0].status==='passed' ? 'PASS' : 'FAIL'
}
function postgresResult(report,id) {
  if (report === undefined) return 'BLOCKED'
  if (!Array.isArray(report?.cases) || !Array.isArray(report.reconciliation)) return 'INVALID'
  const rows=report.cases.filter(c=>c.id===id), titles=pg.filter(c=>c.id===id)
  if (!rows.length) return 'BLOCKED'
  if (rows.length!==1 || titles.length!==1 || rows[0].title!==titles[0].title) return 'INVALID'
  if (report.reconciliation.map(r=>r.kind).sort().join(',') !== 'browser-database,seed-started,seeded-accounting') return 'INVALID'
  return rows[0].status==='passed'?'PASS':'FAIL'
}
export function buildReport(vitest, observed, database) {
  const local = cases.map(([id,path,title])=>({id,path,title,result:testResult(vitest,path,title)}))
  const postgres=databaseIds.map(id=>({id,result:postgresResult(database,id)}))
  let state='CORRECTED_BEHAVIOR_NOT_VERIFIED_BY_THIS_JOB'
  if (observed !== undefined) {
    const same=observed?.sameIdAfterRemount
    const valid= testResult(vitest,probe,observationTitle)==='PASS' && observed?.fixture==='react-remount-sqlite' &&
      typeof same==='boolean' && observed.sameMountedId===true && observed.first==='250' &&
      observed.mountedRetry==='250' && observed.remount==='250' && observed.after===(same?'250':'500')
    state=!valid?'INVALID_OBSERVATION':same?'CORRECTED_IN_SYNTHETIC_FIXTURE':'REGRESSION_DETECTED'
  }
  const results=[...local,...postgres].map(x=>x.result)
  const regressionStatus=results.includes('FAIL')?'FAIL':results.includes('INVALID')?'INVALID':results.includes('BLOCKED')?'BLOCKED':'PASS'
  return {mode:'report-only',regressionStatus,local,postgres,findings:[{id:'OP-01',priority:'P0',state,remediation:state==='CORRECTED_IN_SYNTHETIC_FIXTURE'?'CANDIDATE_ONLY':'NOT_CERTIFIED',
    historicalDefect:{evidence:'OMAIR-005A Quality #365 artifact 16246277708',first:'250',afterExplicitReentry:'500'},
    ...(['REGRESSION_DETECTED','CORRECTED_IN_SYNTHETIC_FIXTURE'].includes(state)?{observation:{fixture:observed.fixture,first:observed.first,mountedRetry:observed.mountedRetry,remount:observed.remount,after:observed.after,sameMountedId:observed.sameMountedId,sameIdAfterRemount:observed.sameIdAfterRemount}}:{}),
    scope:'Synthetic React and isolated SQLite; no physical Android or production certification'}]}
}
function read(file) {
  if (!file || file==='-') return {}
  const bytes=readFileSync(file)
  return {json:JSON.parse(bytes.toString('utf8')),sha256:createHash('sha256').update(bytes).digest('hex')}
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const [vitest,observation,postgres]=process.argv.slice(2).map(read)
  if (!vitest) throw Error('Usage: recovery-report.mjs VITEST_JSON [OP01_JSON|-] [DB_EVIDENCE_JSON|-]')
  console.log(JSON.stringify({...buildReport(vitest.json,observation?.json,postgres?.json),
    origin:{sha:process.env.GITHUB_SHA,run:process.env.GITHUB_RUN_ID,attempt:process.env.GITHUB_RUN_ATTEMPT},
    provenance:{vitest:vitest.sha256,observation:observation?.sha256,postgres:postgres?.sha256}},null,2))
}
