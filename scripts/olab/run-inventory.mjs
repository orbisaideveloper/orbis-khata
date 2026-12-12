import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { json } from './objects.mjs'

const sha=/^[a-f0-9]{40}$/u
const repo='orbisaideveloper/orbis-khata'
const workflow=443547506
const validId=value=>Number.isSafeInteger(value)&&value>0

function samePush(run, repoId) {
  return run.repository?.full_name===repo && run.head_repository?.full_name===repo &&
    run.repository.id===repoId && run.head_repository.id===repoId &&
    run.workflow_id===workflow && run.event==='push' && run.head_branch==='main' &&
    sha.test(run.head_sha) && validId(run.id) && validId(run.run_attempt)
}

function outcome(run, receipt) {
  if (run.status!=='completed') return 'PENDING'
  if (run.conclusion==='cancelled') return 'CANCELLED'
  if (run.conclusion!=='success') return 'WORKFLOW_NOT_SUCCESSFUL'
  if (!receipt) return 'INSPECT_ATTEMPT'
  if (receipt.verification==='FAILED') return 'VERIFICATION_FAILED'
  if (receipt.verification!=='PASSED') return 'INSPECT_ATTEMPT'
  if (receipt.delivery==='VERIFIED') return 'DELIVERED'
  if (receipt.artifacts==='EXPIRED') return 'EVIDENCE_EXPIRED'
  if (receipt.artifacts==='MISSING') return 'EVIDENCE_MISSING'
  if (receipt.artifacts==='AVAILABLE') return 'VERIFY_AND_DELIVER'
  return 'INSPECT_ATTEMPT'
}

/** Advisory scheduler inventory; never turns a run status or a Git range into evidence. */
export function inventory({runs, receipts=[], knownPushes=[], truncated=false}, repositoryId) {
  if (!validId(repositoryId)) throw Error('Exact repository identity required')
  const selected = runs.filter(run=>samePush(run,repositoryId))
  const keys = selected.map(run=>run.id+':'+run.run_attempt)
  if (new Set(keys).size!==keys.length || new Set(selected.map(run=>run.id)).size!==selected.length) {
    throw Error('Ambiguous workflow discovery')
  }
  const rows = selected.map(run=>{
    const matches=receipts.filter(r=>r.run===run.id && r.attempt===run.run_attempt && r.head===run.head_sha)
    if (matches.length>1) throw Error('Ambiguous known receipt')
    return {head:run.head_sha,run:run.id,attempt:run.run_attempt,status:outcome(run,matches[0])}
  })
  for (const push of knownPushes) {
    if (!sha.test(push.head)||!sha.test(push.base)||push.head===push.base) throw Error('Invalid observed push range')
    if (!selected.some(run=>run.head_sha===push.head)) rows.push({
      head:push.head,base:push.base,status:truncated?'LOOKBACK_INCOMPLETE':'RUN_NOT_FOUND',
    })
  }
  return { lookback:truncated?'BOUNDED_INCOMPLETE':'RETURNED_WINDOW_ONLY', rows }
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try {
    const [path,repoId]=process.argv.slice(2)
    console.log(json(inventory(JSON.parse(readFileSync(path,'utf8')),Number(repoId))))
  } catch(error){console.error(error.message);process.exitCode=1}
}
