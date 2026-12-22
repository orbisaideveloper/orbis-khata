import { readFileSync } from 'node:fs'
import { verifyReport } from '../web-e2e/evidence.mjs'
const [suite,receipt,...specs]=process.argv.slice(2)
const {scenarios}=JSON.parse(readFileSync(new URL('../web-e2e/acceptance.json',import.meta.url),'utf8'))
if(!suite||!receipt||!specs.length)throw Error('SCOPED_BROWSER_RECEIPT_ARGS')
const required=scenarios.filter(row=>row.suite===suite&&specs.includes(row.spec))
if(specs.some(spec=>!required.some(row=>row.spec===spec)))throw Error('UNREGISTERED_BROWSER_SCOPE')
const result=verifyReport(suite,required,JSON.parse(readFileSync(receipt,'utf8')))
console.log(JSON.stringify(result,null,2))
process.exitCode=result.errors.length?1:0
