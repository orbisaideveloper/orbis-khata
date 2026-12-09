import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { sha256, auditProfiles } from './visual-contract.mjs'
import { lockedPreview } from './visual-pins.mjs'

const secretKey = 'ORBIS_VDCG_APPROVED_HTML_B64'
const ownerSize = 26188
const encodedSize = Math.ceil(ownerSize / 3) * 4
const states = ['business', 'business-details']

export function trustedVisualContext(env) {
  return env.GITHUB_REPOSITORY === 'orbisaideveloper/orbis-khata' &&
    env.GITHUB_EVENT_NAME === 'workflow_dispatch' && env.GITHUB_REF === 'refs/heads/main' &&
    /^[a-f0-9]{40}$/u.test(env.GITHUB_SHA ?? '') && env.REVIEWED_SHA === env.GITHUB_SHA &&
    env.PRIVATE_VISUAL_OPT_IN === 'true'
}
export function decodeReference(value, pin = lockedPreview.sha256) {
  if (!value) return { status: 'BLOCKED_MISSING_REFERENCE' }
  if (value.length !== encodedSize || !/^[A-Za-z0-9+/]+={0,2}$/u.test(value)) {
    return { status: 'BLOCKED_INVALID_REFERENCE' }
  }
  const bytes = Buffer.from(value, 'base64')
  if (bytes.length !== ownerSize || bytes.toString('base64') !== value || sha256(bytes) !== pin) {
    return { status: 'BLOCKED_INVALID_REFERENCE' }
  }
  return { status: 'VERIFIED_REFERENCE', bytes }
}
export function sanitizeVisual(report) {
  return auditProfiles.flatMap(({id,width,height}) => states.map(state => {
    const rows = report?.checks?.filter(row => row.context?.profile === id &&
      row.context.language === 'en' && row.context.state === state)
    const pixels = rows?.length === 1 ? rows[0].pixels : undefined
    const blocked = { profile:id,state,status:'BLOCKED' }
    if (!pixels || pixels.referenceHtmlSha256 !== lockedPreview.sha256 ||
        !Number.isSafeInteger(pixels.comparedPixels) || !Number.isSafeInteger(pixels.changedPixels) ||
        pixels.comparedPixels !== width * height ||
        pixels.changedPixels < 0 || pixels.changedPixels > pixels.comparedPixels) return blocked
    return {profile:id,state,status:pixels.changedPixels ? 'DIAGNOSTIC DIFFERENCE' : 'DIAGNOSTIC MATCH',
      changedPixels:pixels.changedPixels,comparedPixels:pixels.comparedPixels}
  }))
}
function run() {
  const output = process.argv[2]
  if (!output) throw new Error('Sanitized output path required')
  const envelope = {mode:'report-only', sha:process.env.GITHUB_SHA, referenceSha256:lockedPreview.sha256}
  function report(result) {
    mkdirSync(dirname(output), {recursive:true})
    writeFileSync(output, JSON.stringify({...envelope, ...result}, null, 2)+'\n')
  }
  if (!trustedVisualContext(process.env)) { report({status:'BLOCKED_UNTRUSTED_CONTEXT'}); return }
  const reference = decodeReference(process.env[secretKey])
  delete process.env[secretKey]
  if (!reference.bytes) { report({status:reference.status}); return }
  const work = mkdtempSync(join(process.env.RUNNER_TEMP, 'omair-vdcg-private-'))
  try {
    const path = join(work,lockedPreview.path)
    mkdirSync(dirname(path), {recursive:true,mode:0o700})
    writeFileSync(path, reference.bytes, {flag:'wx',mode:0o600})
    reference.bytes.fill(0)
    const out = join(work,'images')
    const run = spawnSync(process.execPath, ['scripts/omair/visual.mjs', out], {
      env:{...process.env,ORBIS_APPROVED_VISUAL_DIR:work},stdio:'ignore',timeout:210_000,
    })
    if (run.status !== 0) { report({status:'BLOCKED_PROBE_EXECUTION'}); return }
    const rows = sanitizeVisual(JSON.parse(readFileSync(join(out,'report.json'),'utf8')))
    report({status: rows.every(row=>row.status !== 'BLOCKED')?'DIAGNOSTIC_ONLY':'PARTIAL', rows})
  } catch {
    report({status:'BLOCKED_PROBE_EXECUTION'})
  } finally { rmSync(work, { recursive:true, force:true }) }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) run()
