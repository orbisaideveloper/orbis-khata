import { isAcceptedQaLink } from '../customer-view/relay/qa-binding'
import type { Link } from '../customer-view/relay/model'
import { partyStatement } from '../customer-view/statement'
import { lotteryPriorityBalances } from '../lottery/priority-balances'
import { lotteryBusinessMetrics } from '../../vendor/foundation-lottery/src/admin/models/lotteryAccountingBusinessMetrics'
import type { LotteryWorkspace } from '../../vendor/foundation-lottery/src/admin/models/lotteryAccountingTypes'
import { moneyMethodBalances } from '../../vendor/foundation-lottery/src/admin/dashboard/sections/ledgerMoney'

// Only a matching accepted outgoing link from the private QA relay authorizes
// this specific test-account read. No live party IDs or raw ledger in the report.
export function approvedBaselineLink(link:unknown):link is Link {
 return isAcceptedQaLink(link) && link.outgoing && link.companyName==='Test Lottery Account' && link.partyName==='Test Seller'
}
const date='2026-12-28'
const expected={receivable:'780300',payable:'571100',cash:'50000',profit:'0',expenses:'0',commissionDifference:'0',postedClosing:'455300'}
export function verifyLotteryBaseline(workspace:LotteryWorkspace,link:Link){
 if(!approvedBaselineLink(link)||workspace.organization.id!==link.company||workspace.organization.name!==link.companyName||!workspace.parties.some(p=>p.id===link.party&&p.name===link.partyName&&p.partyType==='SELLER'))
  return {scope:'APPROVED_TEST_ACCOUNT_READ_ONLY',status:'BLOCKED',reason:'BASELINE_SCOPE_MISMATCH'}
 const {receivables,payables}=lotteryPriorityBalances(workspace,date)
 const {profit,expenses,commissionDifference}=lotteryBusinessMetrics(workspace,date,date)
 const methods=moneyMethodBalances(workspace,date)
 const sum=(rows:typeof receivables)=>rows.reduce((total,row)=>total+row.amountPaise,0n)
 const cash=Object.values(methods).reduce((total,value)=>total+value,0n)
 const statement=partyStatement({...workspace,draftSales:[]},link.party,'2026-12-01','2027-01-01')
 const actual={receivable:String(sum(receivables)),payable:String(sum(payables)),cash:String(cash),profit:String(profit),expenses:String(expenses),commissionDifference:String(commissionDifference<0n?-commissionDifference:commissionDifference),postedClosing:statement.balance}
 const checks=Object.entries(expected).map(([id,value])=>({id,expected:value,actual:actual[id as keyof typeof actual]}))
 return {scope:'APPROVED_TEST_ACCOUNT_READ_ONLY',status:checks.every(c=>c.actual===c.expected)?'PASS':'FAIL',date,postedPeriod:'2026-12-01/2027-01-01',currency:'INR_MINOR_UNITS',checks,limitation:'Seven observed historical aggregates only; not full ledger equality or delivery acceptance.'}
}
