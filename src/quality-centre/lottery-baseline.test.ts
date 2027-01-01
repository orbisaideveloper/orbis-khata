import { expect,it } from 'vitest'
import type { Link } from '../customer-view/relay/model'
import type { LotteryWorkspace } from '../../vendor/foundation-lottery/src/admin/models/lotteryAccountingTypes'
import { approvedBaselineLink,verifyLotteryBaseline } from './lottery-baseline'
const link:Link={module:'lottery',company:'11111111-1111-4111-8111-111111111111',party:'22222222-2222-4222-8222-222222222222',companyName:'Test Lottery Account',partyName:'Test Seller',id:'33333333-3333-4333-8333-333333333333',recipient:'ORB-U-ABCDEFGH',status:'accepted',outgoing:true,revision:1,acknowledged:0,resync:false}
const sale=(id:string,occurredAt:string,netPayablePaise:string,status='POSTED')=>({id,partyId:link.party,reference:id,occurredAt,netPayablePaise,status,grossSalesPaise:netPayablePaise,commissionPaise:'0',tdsPaise:'0'})
const workspace=()=>({organization:{id:link.company,name:link.companyName},parties:[{id:link.party,name:link.partyName,partyType:'SELLER',openingBalancePaise:'0',openingBalanceDate:'2026-12-01'},{id:'stock',name:'Stockist',partyType:'STOCKIST',openingBalancePaise:'571100',openingBalanceDate:'2026-12-01'}],archivedParties:[],sales:[sale('s1','2026-12-19','255100'),sale('s2','2026-12-21','250200')],draftSales:[sale('draft','2026-12-22','325000','DRAFT')],stockistEntries:[],customerBills:[],payments:[{id:'p1',reference:'P1',partyId:link.party,occurredAt:'2026-12-19',direction:'RECEIPT',totalAmountPaise:'50000',methodSplit:{cashPaise:'50000'}}],expenseProfiles:[],expenseCategories:[],expensePayments:[],expenseBills:[],voidedExpenseMonths:[]} as unknown as LotteryWorkspace)
it('compares exact recorded aggregate and posted closing amounts without mutating the workspace or exposing identifiers',()=>{
 const w=workspace(),before=structuredClone(w),r=verifyLotteryBaseline(w,link)
 expect(r.status).toBe('PASS');expect(r.checks).toHaveLength(7)
 expect(r.checks).toContainEqual({id:'postedClosing',expected:'455300',actual:'455300'})
 expect(w).toEqual(before);expect(JSON.stringify(r)).not.toContain(link.company);expect(JSON.stringify(r)).not.toContain(link.party)
 w.draftSales=[];expect(verifyLotteryBaseline(w,link).status).toBe('FAIL')
})
it('fails closed for recipient, other named account or wrong scoped workspace',()=>{
 expect(approvedBaselineLink({...link,outgoing:false})).toBe(false)
 expect(approvedBaselineLink({...link,companyName:'different'})).toBe(false)
 expect(verifyLotteryBaseline(workspace(),{...link,party:'44444444-4444-4444-8444-444444444444'}).status).toBe('BLOCKED')
})
