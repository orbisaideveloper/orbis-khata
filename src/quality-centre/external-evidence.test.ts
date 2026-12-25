import {expect,it} from 'vitest'
import {readExternalEvidence} from './external-evidence'
const sha='1'.repeat(40),tree='2'.repeat(40),raw={schema:1,scope:'PRE_SIGN_CI_EXACT_SOURCE',sha,tree,versionCode:9,packageId:'com.orbisaideveloper.khata.tablettest',localGate:'PASS',localChecks:Array.from({length:10},(_,i)=>'check-'+i),browser:[{id:'central-x',profile:'central-mobile',status:'PASS'}]}
it('rejects absent, stale, malformed or duplicate evidence and never asserts post-sign proof',()=>{
 expect(readExternalEvidence('',sha,9).status).toBe('NOT_RUN')
 expect(readExternalEvidence(JSON.stringify(raw),sha,9)).toMatchObject({status:'VERIFIED_SOURCE',postSign:'NOT_EMBEDDED'})
 for(const v of [{...raw,sha:tree},{...raw,versionCode:8},{...raw,localGate:'FAIL'},{...raw,browser:[raw.browser[0],raw.browser[0]]},{...raw,browser:[]}])expect(readExternalEvidence(JSON.stringify(v),sha,9).status).toBe('FAIL')
 expect(readExternalEvidence('bad',sha,9).status).toBe('FAIL')
})

it('requires exact additional populated upgrade evidence for V12',()=>{
 const localChecks=['registry-self-test','populated-host-upgrade','feature-map','changed-code-mapping','control-inventory','registered-browser-discovery','unit-and-security-regressions','typecheck','isolated-http-security','isolated-sql-security','isolated-durable-rpc']
 const read=(checks:string[])=>readExternalEvidence(JSON.stringify({...raw,versionCode:12,localChecks:checks}),sha,12).status
 expect(read(localChecks)).toBe('VERIFIED_SOURCE')
 expect(read(localChecks.slice(1))).toBe('FAIL')
 expect(read(localChecks.map(id=>id==='populated-host-upgrade'?'other':id))).toBe('FAIL')
})

import browserRegister from '../../scripts/web-e2e/acceptance.json'
import databaseRegister from '../../scripts/web-e2e/database-cases.json'
import khataDatabaseRegister from '../../scripts/web-e2e/khata-database-cases.json'
it('V13 requires every exact browser profile and all 27 database receipts; cannot substitute stale partial V12 evidence',()=>{
 const localChecks=['registry-self-test','populated-host-upgrade','feature-map','changed-code-mapping','control-inventory','registered-browser-discovery','unit-and-security-regressions','typecheck','isolated-http-security','isolated-sql-security','isolated-durable-rpc']
 const browser=browserRegister.scenarios.flatMap(row=>row.profiles.map(profile=>({id:row.id,profile,status:Object.hasOwn(row.notApplicable??{},profile)?'NOT_APPLICABLE':'PASS'})))
 const database=[...databaseRegister,...khataDatabaseRegister].map(row=>({id:row.id,status:'PASS',scope:'ISOLATED_DATABASE_OR_PROTOCOL'}))
 const full={...raw,versionCode:13,coverageScope:'FULL_REGISTERED_BROWSER_DATABASE',runId:'12345',localChecks,browser,database}
 const verify=(x:unknown)=>readExternalEvidence(JSON.stringify(x),sha,13)
 expect(verify(full)).toMatchObject({status:'VERIFIED_SOURCE',receipt:{coverageScope:'FULL_REGISTERED_BROWSER_DATABASE',database}})
 for(const x of [{...full,browser:browser.slice(1)},{...full,database:database.slice(1)},{...full,database:[...database.slice(1),database[1]]},{...full,browser:browser.map((r,i)=>i===0?{...r,status:'NOT_APPLICABLE'}:r)},{...full,runId:'none'}]) expect(verify(x).status).toBe('FAIL')
})
