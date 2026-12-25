import '../../src/lottery/lottery.css'
import {createRoot} from 'react-dom/client'
import {useState} from 'react'
import {LotterySyncDetails} from '../../src/lottery/LotterySyncDetails'
import {LotteryLanguage} from '../../src/lottery/language'
import type {RecoveryMode} from '../../src/lottery/seller-recovery'
import type {RecoverySale} from '../../src/lottery/seller-recovery-contract'
import type {LotteryWorkspace} from '../../vendor/foundation-lottery/src/admin/models/lotteryAccountingTypes'
import type {AccountingSellerWorkingRecord} from '../../vendor/foundation-lottery/src/admin/models/lotteryAccountingLocalStore'
if(!import.meta.env.DEV)throw Error('DEV_ONLY_HARNESS')
const args=new URLSearchParams(location.search),local=args.get('local')==='true',posted=args.get('posted')==='true'
const record={key:'row-only',partyId:'seller',occurredAt:'2026-11-15',syncState:'ERROR',row:{reference:'D-1',dispatchQuantity:'10',morningReturnQuantity:'1',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionRupees:'2'}} as AccountingSellerWorkingRecord
const target:RecoverySale={id:'server-1',partyId:'seller',reference:'D-1',occurredAt:'2026-11-15',status:posted?'POSTED':'DRAFT',syncVersion:17,dispatchQuantity:8,morningReturnQuantity:0,dayReturnQuantity:0,eveningReturnQuantity:0,commissionPaise:'100'}
const workspace={parties:[{id:'seller',name:'Synthetic Seller'}],sales:posted?[target]:[]} as unknown as LotteryWorkspace
function Harness(){
 const [recoveries,setRecoveries]=useState<unknown[]>([]),[reviews,setReviews]=useState<string[]>([])
 return <LotteryLanguage.Provider value="en"><LotterySyncDetails label="Sync error" records={[record]} workspace={workspace} warning="private storage detail" deviceLocal={local}
 readFailure={async()=>args.get('unknown')?'private payload':'SELLER_DRAFT_CONFLICT'}
 onInspect={async()=>({organization:{id:'org',userLedgerStorage:'CLOUD'},partyId:record.partyId,occurredAt:record.occurredAt,draftSales:posted?[]:[target],sales:posted?[target]:[]})}
 onReview={async row=>{setReviews(old=>[...old,row.key]);return reviews.length>0}}
 onRecover={async(row,mode:RecoveryMode,reviewed)=>{setRecoveries(old=>[...old,{key:row.key,mode,reviewed}]);return 'confirmed'}}/>
 <pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}} data-testid="recoveries">{JSON.stringify(recoveries)}</pre><pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}} data-testid="reviews">{JSON.stringify(reviews)}</pre></LotteryLanguage.Provider>
}
createRoot(document.getElementById('root')!).render(<Harness/>)
