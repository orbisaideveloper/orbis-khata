import {execFileSync} from 'node:child_process'
import {readFileSync,readdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const scopeOnly=new Set([
 'src/WorkspaceMenu.tsx','src/native-local/runtime.ts','src/accounting/api.ts',
 'src/customer-view/CustomerView.tsx','src/customer-view/relay/RelayPanel.tsx',
 'src/customer-view/relay/storage.ts','src/customer-view/useMasterPartyLink.ts',
])
export function inspectQaFlags(files){
 return files.flatMap(({path,contents})=>{
  if(path.startsWith('src/quality-centre/')||/\.test\.[jt]sx?$/u.test(path))return []
  if(/VITE_KHATA_QA_(?:CENTRE|STATEMENT_URL|CI_EVIDENCE)/u.test(contents)&&!scopeOnly.has(path))return [path]
  return []
 })
}
function verifyParity(main,play) {
 const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim()
 for(const sha of [main,play]){
  if(!/^[a-f0-9]{40}$/u.test(sha))throw Error('PARITY_INVALID_BASE')
  git('merge-base','--is-ancestor',sha,'HEAD')
 }
 const paths=git('ls-files','src').split('\n').filter(x=>/\.[jt]sx?$/u.test(x))
 const violations=inspectQaFlags(paths.map(path=>({path,contents:readFileSync(path,'utf8')})))
 if(violations.length)throw Error('QA_PRODUCT_FLAG_REVIEW_REQUIRED: '+violations.join(','))
 if(/VITE_KHATA_QA_CENTRE/u.test(readFileSync('src/lottery/seller-recovery.ts','utf8')))throw Error('SELLER_RECOVERY_PRODUCT_DIVERGENCE')
 return {main,play,scope:'ANCESTRY_AND_REVIEWED_QA_FLAG_BOUNDARY',verified:true,limitations:'Not proof of full product or physical device parity'}
}
// A source flag inventory cannot prove tree-shaking. Verify actual ordinary web assets.
const forbiddenOrdinaryMarkers=['orbis-khata-test-relay','qualityCentreBuildInfo','qualityCentreMetrics',
 'orbis.khata.test-only.fixture-history.v1','Run all tests','QA_PACKAGE_REQUIRED','DETACHED_REACT_SYNTHETIC_PORTS','QA_CONTROL_ASSERTION','short input rejected','V13_FOLLOWUP_PLAN_DISTINCT_FROM_CURRENT_EXECUTION','ISOLATED_PRODUCT_RELAY_NO_EXTERNAL_WRITES','READ_ONLY_SINGLE_ACTOR_CACHE_AND_SERVER_REVISION','APPROVED_TEST_ACCOUNT_READ_ONLY','V2_JSON_AND_HASH_COMPUTATION_ONLY','COMMITTED_DELTA_HASH_COMPUTATION_ONLY']
export function inspectOrdinaryBundle(files) {
 if(!files.length || files.some(f=>typeof f.contents!=='string'||!f.contents.length))throw Error('ORDINARY_BUNDLE_MISSING')
 return files.flatMap(({path,contents})=>forbiddenOrdinaryMarkers.filter(marker=>contents.includes(marker)).map(marker=>({path,marker})))
}
function verifyOrdinaryBundle(dir) {
 const root=resolve(dir)
 const files=readdirSync(root,{recursive:true,withFileTypes:true}).filter(entry=>entry.isFile()&&/\.js$/u.test(entry.name))
   .map(entry=>{const path=resolve(entry.parentPath,entry.name);return {path,contents:readFileSync(path,'utf8')}})
 const violations=inspectOrdinaryBundle(files)
 if(violations.length)throw Error('ORDINARY_QA_BUNDLE_EXPOSURE: '+JSON.stringify(violations))
 return {scope:'ORDINARY_BUILT_JS_ASSETS_ONLY',files:files.length,verified:true,limitations:'No signed Android, native bridge or physical acceptance proof'}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.argv[2]==='--ordinary-bundle')console.log(JSON.stringify(verifyOrdinaryBundle(process.argv[3])))
 else console.log(JSON.stringify(verifyParity(process.argv[2],process.argv[3])))
}
