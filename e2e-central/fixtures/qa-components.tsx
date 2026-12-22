// Vite development-only component harness. Not an application route or production bundle.
import { createRoot } from 'react-dom/client'
import { useState } from 'react'
import QualityCentreEntry from '../../src/quality-centre/QualityCentreEntry'
import { SellerReceipt, blankReceiptDraft } from '../../src/lottery/SellerReceipt'
import { SellerRecoveryActions } from '../../src/lottery/SellerRecoveryActions'
import { LotteryLanguage } from '../../src/lottery/language'
import type { LotteryParty, LotteryWorkspace } from '../../vendor/foundation-lottery/src/admin/models/lotteryAccountingTypes'
import type { AccountingSellerWorkingRecord } from '../../vendor/foundation-lottery/src/admin/models/lotteryAccountingLocalStore'

const party = {id:'seller',name:'Seller',openingBalancePaise:'50000',openingBalanceDate:'2026-10-29'} as LotteryParty
const workspace = {organization:{id:'org'},sales:[],draftSales:[],payments:[]} as unknown as LotteryWorkspace
const record = {partyId:'synthetic',occurredAt:'2026-11-16',row:{dispatchQuantity:'10',morningReturnQuantity:'1',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionRupees:'2'}} as AccountingSellerWorkingRecord
const args = new URLSearchParams(location.search)
const mode = args.get('mode')

function ReceiptHarness() {
  const [calls,setCalls] = useState<Record<string,unknown>[]>([])
  const [draft,setDraft] = useState(blankReceiptDraft)
  const embedded = mode==='embedded' ? {draft,onChange:setDraft} : undefined
  return <LotteryLanguage.Provider value="en"><SellerReceipt workspace={workspace} party={party} day="2026-10-30" bill={100000n} disabled={false}
    embedded={embedded} onSave={async payload=>{
      setCalls(old=>[...old,payload])
      if(args.get('fail')==='true') throw Error('SELLER_ENTRY_NOT_SAVED')
    }}/><pre data-testid="receipt-calls">{JSON.stringify(calls)}</pre><pre data-testid="embedded-draft">{JSON.stringify(draft)}</pre></LotteryLanguage.Provider>
}
function RecoveryHarness() {
  const [calls,setCalls] = useState<string[]>([])
  const [complete,setComplete] = useState('')
  const localOnly = args.get('local')==='true'
  return <LotteryLanguage.Provider value="en"><SellerRecoveryActions record={record} localOnly={localOnly}
    inspect={async()=>{
      if(args.get('fail')==='true') throw Error('RECOVERY_SCOPE_INVALID')
      return {organization:{id:'org',userLedgerStorage:'CLOUD'},partyId:'synthetic',occurredAt:'2026-11-16',draftSales:[],sales:[]}
    }}
    recover={async(_record,operation)=>{setCalls(old=>[...old,operation]);return operation==='discard'?'discarded':'confirmed'}}
    onComplete={setComplete}/><pre data-testid="recovery-calls">{JSON.stringify(calls)}</pre><output data-testid="recovery-result">{complete}</output></LotteryLanguage.Provider>
}

if (!import.meta.env.DEV) throw Error('DEV_ONLY_HARNESS')
createRoot(document.getElementById('root')!).render(mode==='quality'
  ? <details open><summary>Test menu</summary><QualityCentreEntry language="en"/></details>
  : mode==='receipt'||mode==='embedded' ? <ReceiptHarness/> : <RecoveryHarness/>)
