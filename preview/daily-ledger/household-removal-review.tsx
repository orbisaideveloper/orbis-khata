import {createRoot} from 'react-dom/client'
import DailyLedger from '../../src/daily-ledger/DailyLedger'
import {DailyLedgerShell} from '../../src/daily-ledger/DailyLedgerShell'
import {post} from '../../src/daily-ledger/journal'
import {today} from '../../src/accounting/model'
import {createSampleHouseholdRemovalLedger} from './household-removal-sample'
import '../../src/index.css'

const date=today()
const base=(n:number)=>({version:1 as const,date,id:'01234567-1234-4567-8910-'+String(n).padStart(12,'0'),note:''})
const opening=post({...base(1),kind:'opening',wallet:'cash',amountMinor:'100000'})
const food=post({...base(2),kind:'expense',wallet:'cash',category:'food',amountMinor:'15000',note:'বাজার'})
const power=post({...base(3),kind:'bill',billType:'electricity',category:'monthlyBillBudget',dueDate:date,amountMinor:'80000',note:'বিদ্যুৎ বিল'})
const paid=post({...base(4),kind:'billPay',obligationId:power.command.id,wallet:'cash',amountMinor:'30000'},power)
const emi=post({...base(5),kind:'bill',billType:'emi',category:'monthlyBillBudget',dueDate:date,amountMinor:'20000',note:'ফোনের কিস্তি'})
const fee=post({...base(6),kind:'bill',billType:'school',category:'education',dueDate:date,amountMinor:'30000',note:'স্কুল ফি'})
const plan=post({...base(7),kind:'budget',category:'monthlyBillBudget',amountMinor:'90000'})
const sample=createSampleHouseholdRemovalLedger([plan,fee,emi,paid,power,food,opening])
const noOp=()=>{}
const fail=new URLSearchParams(location.search).has('reject')
createRoot(document.getElementById('root')!).render(<>
  <p lang="bn" style={{margin:0,padding:'5px 12px'}}>নমুনা প্রিভিউ · আসল হিসাব নয়</p>
  <DailyLedger preview language="bn" householdCardOwner="synthetic-household-review"
    shellView={DailyLedgerShell} shell={{onHome:noOp,onModule:noOp,onBackup:noOp,onHelp:noOp,settings:null,modules:[]}}
    store={{list:async()=>sample.list(),save:async()=>{throw Error('SAMPLE_READ_ONLY')}}}
    previewHouseholdRemoval={async (key,householdId)=>sample.apply({key,householdId},()=>{
      if(fail) throw Error('SYNTHETIC_ATOMIC_FAILURE')
    }).remaining}/>
</>)
