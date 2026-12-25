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
