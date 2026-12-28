import {it,expect} from 'vitest'
import {combinedCoverage} from './combined-coverage'
import {readExternalEvidence} from './external-evidence'
import browserRegistry from '../../scripts/web-e2e/acceptance.json'
import databaseRegistry from '../../scripts/web-e2e/database-cases.json'
import khataDatabaseRegistry from '../../scripts/web-e2e/khata-database-cases.json'
it('reports each of 228 cases once; isolated browser and database PASS do not turn Android controls PASS',()=>{
 const sha='1'.repeat(40),tree='2'.repeat(40)
 const localChecks=['registry-self-test','populated-host-upgrade','feature-map','changed-code-mapping','control-inventory','registered-browser-discovery','unit-and-security-regressions','typecheck','isolated-http-security','isolated-sql-security','isolated-durable-rpc']
 const browser=browserRegistry.scenarios.flatMap(row=>row.profiles.map(profile=>({id:row.id,profile,status:Object.hasOwn(row.notApplicable??{},profile)?'NOT_APPLICABLE':'PASS'})))
 const database=[...databaseRegistry,...khataDatabaseRegistry].map(row=>({id:row.id,status:'PASS',scope:'ISOLATED_DATABASE_OR_PROTOCOL'}))
 const external=readExternalEvidence(JSON.stringify({schema:1,scope:'PRE_SIGN_CI_EXACT_SOURCE',sha,tree,versionCode:13,packageId:'com.orbisaideveloper.khata.tablettest',localGate:'PASS',coverageScope:'FULL_REGISTERED_BROWSER_DATABASE',runId:'12345',localChecks,browser,database}),sha,13)
 const v15=() => readExternalEvidence(JSON.stringify({schema:1,scope:'PRE_SIGN_CI_EXACT_SOURCE',sha,tree,versionCode:15,packageId:'com.orbisaideveloper.khata.tablettest',localGate:'PASS',coverageScope:'FULL_REGISTERED_BROWSER_DATABASE',runId:'12345',localChecks,browser,database}),sha,15)
 expect(v15().status).toBe('FAIL')
 localChecks.unshift('quality-static-preflight')
 expect(v15().status).toBe('VERIFIED_SOURCE')
 const report=combinedCoverage(external,[{id:'KH-AND-OQE-NATIVE-01',verdict:'INCOMPLETE'},{id:'KH-AND-OQE-LINK-READ-01',verdict:'PASS'}])
 expect(report.counts).toEqual({total:228,pass:173,fail:0,blocked:0,incomplete:1,notRun:54})
 expect(report.byLevel.browser.pass).toBe(145);expect(report.byLevel.database.pass).toBe(27);expect(report.byLevel.android.pass).toBe(1)
 expect(report.cases.find(row=>row.id==='KH-BAK-001')?.verdict).toBe('NOT_RUN')
 expect(new Set(report.cases.map(row=>row.id)).size).toBe(228)
 const invalid=combinedCoverage(readExternalEvidence('',sha,13),[])
 expect(invalid.counts.notRun).toBe(228)
})

it('links seeded evidence without turning physical cases green',()=>{
 const external=readExternalEvidence('','1'.repeat(40),13)
 const sample={id:'KH-BAK-001',status:'PASS',physical:'NOT_RUN',checks:[{expected:'1',actual:'1'}]}
 const row=(cases:typeof sample[])=>combinedCoverage(external,[],cases).cases.find(x=>x.id===sample.id)
 expect(row([sample])).toMatchObject({verdict:'NOT_RUN',isolated:{status:'PASS',checks:1}})
 expect(row([{...sample,checks:[{expected:'1',actual:'2'}]}])).toMatchObject({verdict:'NOT_RUN',isolated:{status:'INCOMPLETE'}})
 expect(row([sample,sample])).toMatchObject({verdict:'NOT_RUN',isolated:{status:'INCOMPLETE'}})
})
