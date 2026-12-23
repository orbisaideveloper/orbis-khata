import {readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {collectCases,suites} from '../web-e2e/evidence.mjs'

const key = row=>JSON.stringify([row.file,row.title,row.project])
export function verifyDiscovery(registration,report) {
  const expected=registration.flatMap(row=>row.profiles.map(project=>key({...row,project})))
  if(!expected.length||new Set(expected).size!==expected.length)throw Error('INVALID_BROWSER_REGISTRATION')
  const actual=collectCases(report).map(key)
  const actualSet=new Set(actual), expectedSet=new Set(expected)
  return {expected:expected.length,discovered:actual.length,errors:[
    ...(report.errors.length?['DISCOVERY_RUNNER_ERROR']:[]),
    ...(actualSet.size!==actual.length?['DUPLICATE_DISCOVERED_TEST']:[]),
    ...expected.filter(id=>!actualSet.has(id)).map(id=>'MISSING '+id),
    ...actual.filter(id=>!expectedSet.has(id)).map(id=>'UNREGISTERED '+id),
  ]}
}
function run(){
  const {scenarios}=JSON.parse(readFileSync(new URL('../web-e2e/acceptance.json',import.meta.url),'utf8'))
  const selected=process.argv.slice(2)
  const names=selected.length?selected:Object.keys(suites)
  const result={}
  for(const name of names){
    if(!Object.hasOwn(suites,name))throw Error('INVALID_BROWSER_SUITE')
    const report=JSON.parse(execFileSync(process.execPath,['node_modules/playwright/cli.js','test','--config',suites[name],'--list','--reporter=json'],{encoding:'utf8',maxBuffer:8*1024*1024,timeout:120000}))
    result[name]=verifyDiscovery(scenarios.filter(row=>row.suite===name),report)
  }
  console.log(JSON.stringify({scope:'DISCOVERY_ONLY_NOT_EXECUTION',result},null,2))
  process.exitCode=Object.values(result).some(row=>row.errors.length)?1:0
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)run()
