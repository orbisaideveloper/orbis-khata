import {execFileSync} from 'node:child_process'
import test from 'node:test'
import assert from 'node:assert/strict'
import {parseArtifact,assertOrdinaryUpgrade} from './ordinary-upgrade-preflight.mjs'
const signer='a'.repeat(64), other='b'.repeat(64)
const cert=s=>`Signer #1 certificate SHA-256 digest: ${s}`
const apk=(code,name='com.orbisaideveloper.khata',fingerprint=signer)=>parseArtifact(`package: name='${name}' versionCode='${code}' versionName='1.0.31'`,cert(fingerprint))
test('ordinary same installed signer and increasing version: identity only',()=>{
 const evidence=assertOrdinaryUpgrade(apk(32),apk(33),signer,32)
 assert.equal(evidence.status,'PASS');assert.equal(evidence.installedUpgrade,'NOT_RUN');assert.equal(evidence.populatedDatabase,'NOT_RUN')
})
test('refuses QA, split, malformed and multi-signer artifact metadata',()=>{
 assert.throws(()=>apk(33,'com.orbisaideveloper.khata.tablettest'),/IDENTITY_INVALID/)
 assert.throws(()=>parseArtifact("package: name='com.orbisaideveloper.khata' versionCode='33' split='config.arm64_v8a'",cert(signer)),/SPLIT/)
 assert.throws(()=>parseArtifact('',cert(signer)),/METADATA_INVALID/)
 assert.throws(()=>parseArtifact("package: name='com.orbisaideveloper.khata' versionCode='33'",cert(signer)+'\nSigner #2 certificate SHA-256 digest: '+other),/SIGNER_METADATA_INVALID/)
})
test('no false upgrade PASS on different certificate, downgraded version, or unverified baseline',()=>{
 assert.throws(()=>assertOrdinaryUpgrade(apk(32),apk(33,undefined,other),signer,32),/SIGNER_CONTINUITY/)
 assert.throws(()=>assertOrdinaryUpgrade(apk(32),apk(32),signer,32),/VERSION_NOT_INCREASING/)
 assert.throws(()=>assertOrdinaryUpgrade(apk(32),apk(33),other,32),/SIGNER_CONTINUITY/)
 assert.throws(()=>assertOrdinaryUpgrade(apk(32),apk(33),undefined,32),/BASELINE_EVIDENCE_REQUIRED/)
 assert.throws(()=>assertOrdinaryUpgrade(apk(31),apk(33),signer,32),/BASELINE_MISMATCH/)
})

test('offline Play upgrade runner refuses unsafe inputs and unevidenced readback',()=>{
 execFileSync('python3',['-B','scripts/oqe/test_play_upgrade.py'],{stdio:'inherit'})
})
