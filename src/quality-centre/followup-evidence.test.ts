import {expect,it} from 'vitest'
import {followupAcceptance} from './followup-evidence'
import {combinedCoverage} from './combined-coverage'
import {readExternalEvidence} from './external-evidence'

it('routes all 43 prior unresolved cases, distinguishes 8 scoped receipts from 35 unresolved and never promotes them to current PASS',()=>{
 const report=followupAcceptance()
 expect(report).toMatchObject({mappingValid:true,priorScoped:8,remainingBeforeCurrentRun:35,baseline:{pass:183,total:226}})
 expect(report.rows).toHaveLength(43)
 expect(new Set(report.rows.map(r=>r.id)).size).toBe(43)
 expect(report.rows.every(r=>r.currentDeviceVerdict==='NOT_RUN'&&r.requiredFlow&&r.nextRequired)).toBe(true)
 expect(report.rows.find(r=>r.id==='KH-BAK-001')?.priorEvidence?.verdict).toBe('PARTIAL')
 expect(report.rows.find(r=>r.id==='KH-SYNC-001')?.nextRequired).toContain('BLOCKED')
})
it('reports only actual current verdicts and preserves physical NOT_RUN when isolated evidence passed',()=>{
 const current=combinedCoverage(readExternalEvidence('','1'.repeat(40),14),[{id:'KH-AND-OQE-LINK-READ-01',verdict:'PASS'}],[{id:'KH-BILL-001',status:'PASS',physical:'NOT_RUN',checks:[{expected:'1',actual:'1'}]}])
 const report=followupAcceptance(current)
 expect(report.rows.find(r=>r.id==='KH-AND-OQE-LINK-READ-01')?.currentDeviceVerdict).toBe('PASS')
 expect(report.rows.find(r=>r.id==='KH-BILL-001')).toMatchObject({currentDeviceVerdict:'NOT_RUN',isolated:{status:'PASS'}})
 expect(report.rows.find(r=>r.id==='KH-AND-PLAY-UPDATE-LIVE-01')).toMatchObject({currentDeviceVerdict:'NOT_RUN',priorEvidence:{countsAsCurrentPass:false}})
})

it('requires exact native scope, cleanup, ownership and expected result before showing a repository subcase',()=>{
 const digest='a'.repeat(64)
 const receipt={scope:'NATIVE_SQLCIPHER_ISOLATED_DAILY_LEDGER',cleanup:'PASS',currentRun:'PASS',ownership:{qaHandlesRemaining:0,primaryOwnershipUnchanged:true},
  repositoryFixtures:{schema:1,scope:'SYNTHETIC_REPOSITORY_ONLY',authenticatedUi:'NOT_VERIFIED',status:'PASS',results:{
    khata:{status:'PASS',checks:{billed:'20000',received:'8000',closing:'12000',digests:[digest,digest]}},
    lottery:{status:'PASS',checks:{cashPaise:'2000',bankPaise:'3000',sales:1,payments:1,digests:[digest]}},
    business:{status:'PASS',checks:{masters:3,restored:12,cash:'0',digest}}
  }}}
 const get=(native:unknown)=>followupAcceptance(undefined,undefined,native).rows.find(r=>r.id==='KH-BILL-001')
 expect(get(receipt)).toMatchObject({currentDeviceVerdict:'NOT_RUN',nativeRepository:{status:'PASS_SCOPED',physical:'NOT_RUN'}})
 expect(get({...receipt,cleanup:'FAILED'})?.nativeRepository?.status).toBe('NOT_RUN')
 expect(get({...receipt,ownership:{qaHandlesRemaining:1,primaryOwnershipUnchanged:true}})?.nativeRepository?.status).toBe('NOT_RUN')
 receipt.repositoryFixtures.results.khata.checks.closing='999'
 expect(get(receipt)?.nativeRepository?.status).toBe('INCOMPLETE')
})
