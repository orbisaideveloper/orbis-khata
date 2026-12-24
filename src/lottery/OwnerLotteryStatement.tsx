import { useMemo } from 'react'
import { LotteryRelayLedger } from '../customer-view/relay/LotteryRelayLedger'
import { lotteryProjection } from '../customer-view/relay/source'
import { inLanguage } from '../localize'
import type { LotteryWorkspace } from '../../vendor/foundation-lottery/src/admin/models/lotteryAccountingTypes'
import { useLotteryLanguage } from './language'

type Props = Readonly<{ workspace:LotteryWorkspace; partyId:string; from:string; to:string; onOpenDate?:(date:string)=>void; onRecovery?:()=>void }>

/** Read the same posted Seller ledger as Customer View, from this owner's local workspace.
 * Actual timestamps remain owner-only and never enter the statement relay. */
export function OwnerLotteryStatement({workspace,partyId,from,to,onOpenDate,onRecovery}:Props) {
  const language=useLotteryLanguage()
  const projection=useMemo(()=>{
    const party=workspace.parties.find(row=>row.id===partyId&&row.partyType==='SELLER')
    if(!party)return null
    try {
      const dataset=lotteryProjection(workspace,{
        module:'lottery',company:workspace.organization.id,companyName:workspace.organization.name,
        party:party.id,partyName:party.name,
      },true)
      const times:Record<string,string>={}
      for(const sale of workspace.sales) if(sale.partyId===partyId&&sale.status==='POSTED') times['sale-'+sale.id]=sale.occurredAt
      for(const payment of workspace.payments) if(payment.partyId===partyId&&payment.direction==='RECEIPT') times['payment-'+payment.id]=payment.occurredAt
      return {dataset,times}
    } catch {
      // If the shared preview cannot be formed, the original transaction view stays available.
      return null
    }
  },[workspace,partyId])
  if(!projection)return <div><p><output>{inLanguage(language,'স্টেটমেন্ট প্রিভিউ পাওয়া যায়নি। নিচে লেনদেনের বিস্তারিত খুলুন।','विवरण का पूर्वावलोकन नहीं मिला। नीचे लेन-देन खोलें।','Statement preview unavailable. Open transaction details below.')}</output></p>{onRecovery&&<button type="button" onClick={onRecovery}>{inLanguage(language,"লেনদেন দেখুন","लेन-देन देखें","Open transaction details")}</button>}</div>
  const hasDraft=workspace.draftSales.some(row=>row.partyId===partyId)
  return <>
    {hasDraft&&<p><output>{inLanguage(language,'চূড়ান্ত স্টেটমেন্ট। সেভ করা খসড়া নিচের কাজের হিসাবে আছে, গ্রাহককে পাঠানো হয় না।','अंतिम विवरण। सहेजे गए ड्राफ्ट नीचे कार्य बही में हैं और ग्राहक को नहीं भेजे जाते।','Posted statement. Saved drafts remain in Working entries below and are not shared.')}</output></p>}
    <LotteryRelayLedger key={partyId+':'+from+':'+to} dataset={projection.dataset} through={to} language={language} owner={{from,times:projection.times,onOpenDate}}/>
  </>
}
