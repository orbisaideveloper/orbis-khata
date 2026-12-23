// Read-only artifact identity gate, not an installation or database acceptance test.
import {execFileSync} from 'node:child_process'
import {readFileSync,statSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {pathToFileURL} from 'node:url'
import {join} from 'node:path'
const PACKAGE='com.orbisaideveloper.khata'
const fingerprint=/^[a-f0-9]{64}$/iu
const sha256=path=>createHash('sha256').update(readFileSync(path)).digest('hex')
export function parseArtifact(badging,certs) {
  const lines=badging.split(/\r?\n/u).filter(line=>line.startsWith('package: '))
  if(lines.length!==1)throw Error('APK_PACKAGE_METADATA_INVALID')
  const line=lines[0], name=line.match(/\bname='([^']+)'/u)?.[1], code=line.match(/\bversionCode='([0-9]+)'/u)?.[1]
  if(name!==PACKAGE||!code||!Number.isSafeInteger(Number(code))||Number(code)<=0||Number(code)>2100000000)throw Error('ORDINARY_APK_IDENTITY_INVALID')
  if(/\bsplit=/u.test(line))throw Error('APK_SPLIT_NOT_STANDALONE')
  const signers=certs.split(/\r?\n/u).filter(row=>/^Signer #[0-9]+ certificate SHA-256 digest:/iu.test(row))
  const match=signers.length===1&&signers[0].match(/^Signer #1 certificate SHA-256 digest:\s*([a-f0-9]{64})\s*$/iu)
  if(!match)throw Error('APK_SIGNER_METADATA_INVALID')
  return {package:name,versionCode:Number(code),signer:match[1].toLowerCase()}
}
export function assertOrdinaryUpgrade(baseline,candidate,installedSigner,expectedBaselineCode) {
  if(!fingerprint.test(installedSigner??'')||!Number.isSafeInteger(expectedBaselineCode)||expectedBaselineCode<=0)throw Error('INSTALLED_BASELINE_EVIDENCE_REQUIRED')
  if(baseline.package!==PACKAGE||candidate.package!==PACKAGE||baseline.versionCode!==expectedBaselineCode)throw Error('ORDINARY_BASELINE_MISMATCH')
  if(candidate.versionCode<=baseline.versionCode)throw Error('APK_VERSION_NOT_INCREASING')
  const installed=installedSigner.toLowerCase()
  if(baseline.signer!==installed||candidate.signer!==installed)throw Error('APK_SIGNER_CONTINUITY_FAILED')
  return {status:'PASS',scope:'ORDINARY_ARTIFACT_IDENTITY_ONLY',baseline,candidate,installedUpgrade:'NOT_RUN',populatedDatabase:'NOT_RUN'}
}
function run() {
  const [oldPath,newPath,expectedSigner,expectedCode,buildTools]=process.argv.slice(2)
  if(!oldPath||!newPath||!buildTools||!statSync(oldPath).isFile()||!statSync(newPath).isFile())throw Error('Usage: ordinary-upgrade-preflight BASE_APK NEW_APK INSTALLED_CERT_SHA256 BASE_VERSION_CODE ANDROID_BUILD_TOOLS_DIR')
  const runTool=(tool,args)=>execFileSync(join(buildTools,tool),args,{encoding:'utf8',timeout:120000,maxBuffer:1024*1024})
  const inspect=path=> {
    const result=parseArtifact(runTool('aapt',['dump','badging',path]),runTool('apksigner',['verify','--print-certs',path]))
    runTool('zipalign',['-c','-P','16','4',path])
    return {...result,sha256:sha256(path),bytes:statSync(path).size}
  }
  console.log(JSON.stringify(assertOrdinaryUpgrade(inspect(oldPath),inspect(newPath),expectedSigner,Number(expectedCode)),null,2))
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)run()
