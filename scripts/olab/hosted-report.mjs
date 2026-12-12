import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { digest, json } from './objects.mjs'
import { makeReport } from './report.mjs'
import { planDelivery } from './delivery.mjs'

const repo = 'orbisaideveloper/orbis-khata'
const workflow = '.github/workflows/latest-source-recovery.yml'
const commit = /^[a-f0-9]{40}$/u
const hash = /^[a-f0-9]{64}$/u
const id = value => Number.isSafeInteger(value) && value > 0
const success = row => row?.status === 'completed' && row.conclusion === 'success'

function only(rows, predicate, label) {
  const found = rows.filter(predicate)
  if (found.length !== 1) throw Error('Missing or ambiguous '+label)
  return found[0]
}

export function selectHosted({ run, jobs, artifacts }, { head, trustedWorkflow }) {
  if (!commit.test(head) || !commit.test(trustedWorkflow) || run.repository?.full_name !== repo ||
      run.head_repository?.full_name !== repo || !id(run.repository.id) ||
      run.repository.id !== run.head_repository.id || run.head_branch !== 'main' || run.head_sha !== head ||
      run.workflow_id !== 443547506 || run.path !== workflow || run.event !== 'push' ||
      !id(run.id) || !id(run.run_attempt) || !success(run)) throw Error('Ineligible workflow run identity')
  const current = jobs.filter(job => job.run_id === run.id && job.run_attempt === run.run_attempt && job.head_sha === head)
  const verify = only(current, x => x.name === 'OLAB architecture snapshot (report-only pilot)', 'architecture job')
  const recovery = only(current, x => x.name === 'export', 'independent recovery job')
  if (!success(verify) || !success(recovery)) throw Error('Architecture or source recovery did not succeed')
  for (const name of ['Check scope and install locked tooling without lifecycle scripts',
    'Verify exact push range (report only)', 'Keep the exact report outcome', 'Keep pilot reports separate from the source archive']) {
    if (!success(only(verify.steps ?? [], x => x.name === name, name))) throw Error('Architecture step did not succeed: '+name)
  }
  const build = prefix => {
    const name = prefix+'-'+head+'-'+run.run_attempt
    const row = only(artifacts, x => x.name === name, name)
    if (row.expired !== false || row.workflow_run?.id !== run.id || row.workflow_run?.head_sha !== head || row.workflow_run?.head_branch !== 'main' ||
        row.workflow_run?.repository_id !== run.repository.id || row.workflow_run?.head_repository_id !== run.repository.id ||
        !id(row.id) || !/^sha256:[a-f0-9]{64}$/u.test(row.digest)) throw Error('Invalid artifact metadata: '+name)
    return { id:row.id, digest:row.digest.slice(7) }
  }
  return { run:run.id, attempt:run.run_attempt, architecture:build('olab-pilot'), recovery:build('lsre-source') }
}

export function makeHostedReport(metadata, expected, snapshot, source) {
  const evidence = selectHosted(metadata, expected)
  const { head, tree, trustedWorkflow } = expected
  if (!commit.test(tree) || source.tree(head) !== tree || source.workflow(head) !== trustedWorkflow) {
    throw Error('Exact Git tree or approved workflow blob differs')
  }
  const { provenance, status, rawManifest, files } = snapshot
  const manifest = JSON.parse(rawManifest)
  const base = manifest.base?.commit
  if (!commit.test(base) || base === head || !source.ancestor(base,head) || source.tree(base) !== manifest.base?.tree ||
      manifest.repository !== repo || manifest.head?.commit !== head || manifest.head?.tree !== tree || manifest.status !== 'MAPPING_COMPLETE_REVIEW_REQUIRED' ||
      !Array.isArray(manifest.blockingDrift) || manifest.blockingDrift.length) throw Error('Invalid manifest range or status')
  const entries = provenance.trimEnd().split('\n').map(line=>line.split(/=(.*)/u).slice(0,2))
  const expectedReceipt = {repository:repo,head,tree,workflow:repo+'/'+workflow+'@refs/heads/main',
    run_id:String(evidence.run),run_attempt:String(evidence.attempt),node:'v'+manifest.node,mode:'push-report-only'}
  if (entries.length !== Object.keys(expectedReceipt).length ||
      new Set(entries.map(([key])=>key)).size !== entries.length ||
      entries.some(([key,value])=>!Object.hasOwn(expectedReceipt,key) || expectedReceipt[key] !== value) ||
      status !== 'OLAB push verification (report only): success\n') throw Error('Incorrect push receipt')
  const load = name => {
    if (!hash.test(manifest.outputHashes?.[name]) || digest(files[name]) !== manifest.outputHashes[name]) {
      throw Error('Snapshot output integrity mismatch: '+name)
    }
    return JSON.parse(files[name])
  }
  const report = makeReport(load('owner-index.json'),load('change-mapping.json'),
    {base,head,tree,verification:digest(rawManifest)})
  if (manifest.coverage?.changed !== report.counts.changed || manifest.coverage?.mapped !== report.counts.mapped ||
      manifest.coverage?.tracked !== report.counts.tracked) throw Error('Manifest coverage mismatch')
  load('blueprint/blueprint-index.json')
  return {...report, type:'automatic-push-architecture-receipt',
    verification:digest(json([evidence.run,evidence.attempt,evidence.architecture.digest,report.verification])),
    hosted:{ run:evidence.run, attempt:evidence.attempt, artifact:evidence.architecture.id,
      recovery:evidence.recovery.id, blueprint:manifest.outputHashes['blueprint/blueprint-index.json'],
      manifest:report.verification }}
}

function git(args) {
  return execFileSync('git',args,{env:{...process.env,GIT_NO_REPLACE_OBJECTS:'1',GIT_NO_LAZY_FETCH:'1',
    GIT_ALLOW_PROTOCOL:''},encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim()
}
function ancestor(base,head) {
  try {git(['merge-base','--is-ancestor',base,head]); return true} catch {return false}
}
function readVerifiedReport(metadataPath,zip,expected) {
  const metadata = JSON.parse(readFileSync(metadataPath,'utf8'))
  const evidence = selectHosted(metadata,expected)
  const reader = fileURLToPath(new URL('read_hosted_archive.py',import.meta.url))
  const snapshot = JSON.parse(execFileSync('python3',[reader,zip,evidence.architecture.digest],
    {encoding:'utf8',maxBuffer:8*1024*1024,timeout:30_000}))
  return makeHostedReport(metadata,expected,snapshot,{
    tree:sha=>git(['rev-parse','--verify',sha+'^{tree}']),
    workflow:sha=>git(['rev-parse','--verify',sha+':'+workflow]),ancestor})
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try {
    const [metadataPath,zip,head,tree,trustedWorkflow,oldMetadata,oldZip,...extra] = process.argv.slice(2)
    if (extra.length || Boolean(oldMetadata)!==Boolean(oldZip)) throw Error('Supply both original metadata and original archive for legacy reconciliation')
    const expected = {head,tree,trustedWorkflow}
    const report = readVerifiedReport(metadataPath,zip,expected)
    const previous = oldMetadata ? readVerifiedReport(oldMetadata,oldZip,expected) : null
    console.log(json(planDelivery(readFileSync(0,'utf8'),report,previous)))
  } catch (error) {console.error(error.message);process.exitCode=1}
}
