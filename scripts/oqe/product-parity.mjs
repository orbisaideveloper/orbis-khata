import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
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
export function verifyParity(main,play) {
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
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(verifyParity(process.argv[2],process.argv[3])))
