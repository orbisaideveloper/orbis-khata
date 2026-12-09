import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { decodeReference, sanitizeVisual, trustedVisualContext } from './visual-private.mjs'
import { sha256 } from './visual-contract.mjs'
import { lockedPreview } from './visual-pins.mjs'

const trusted = { GITHUB_REPOSITORY:'orbisaideveloper/orbis-khata',GITHUB_EVENT_NAME:'workflow_dispatch',
  GITHUB_REF:'refs/heads/main',GITHUB_SHA:'a'.repeat(40),REVIEWED_SHA:'a'.repeat(40),PRIVATE_VISUAL_OPT_IN:'true' }
test('never admits a pull request, fork, unreviewed hash, branch, or opt-out', () => {
  assert.equal(trustedVisualContext(trusted),true)
  for (const delta of [{GITHUB_EVENT_NAME:'pull_request_target'},{GITHUB_EVENT_NAME:'pull_request'},
    {GITHUB_REPOSITORY:'fork/orbis-khata'},{GITHUB_REF:'refs/tags/main'},{REVIEWED_SHA:'b'.repeat(40)},
    {PRIVATE_VISUAL_OPT_IN:'false'}]) assert.equal(trustedVisualContext({...trusted,...delta}),false)
})
test('restricts exact byte count, canonical encoding and independently pinned digest', () => {
  const sample=Buffer.alloc(26188, 65), encoded=sample.toString('base64')
  assert.equal(decodeReference('',sha256(sample)).status,'BLOCKED_MISSING_REFERENCE')
  assert.equal(decodeReference(encoded).status,'BLOCKED_INVALID_REFERENCE')
  assert.equal(decodeReference(encoded+'\n',sha256(sample)).status,'BLOCKED_INVALID_REFERENCE')
  assert.deepEqual(decodeReference(encoded,sha256(sample)).bytes,sample)
})
test('reports only numeric differences and fixed labels; never returns filenames, pixels or arbitrary private text', () => {
  const input={checks:[{context:{profile:'mobile',language:'en',state:'business',private:'private-html'},
    pixels:{referenceHtmlSha256:lockedPreview.sha256,changedPixels:5,comparedPixels:329160,artifact:'private-image'}}]}
  const rows=sanitizeVisual(input)
  assert.deepEqual(rows[0],{profile:'mobile',state:'business',status:'DIAGNOSTIC DIFFERENCE',changedPixels:5,comparedPixels:329160})
  assert.equal(rows.filter(row=>row.status==='BLOCKED').length,5)
  assert.doesNotMatch(JSON.stringify(rows),/private/u)
})
