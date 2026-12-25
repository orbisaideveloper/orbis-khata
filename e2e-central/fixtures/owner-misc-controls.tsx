// Actual DEV-only components with synthetic data, no real contacts or records.
import {createRoot} from 'react-dom/client'
import {useState} from 'react'
import {PartyPhone} from '../../src/demo/PartyPhone'
import {LotteryContact} from '../../src/lottery/PartyOpeningFields'
import {LotteryLanguage} from '../../src/lottery/language'
import {RecordLines,type RecordLine} from '../../src/accounting/RecordLines'
import {PartyLedger} from '../../src/accounting/PartyLedger'
import {PartyActivity} from '../../src/demo/PartyActivity'
import {BookServicesContext,liveBookServices} from '../../src/books-services'
import type {Report} from '../../src/accounting/model'
import '../../src/accounting/accounting.css'
if(!import.meta.env.DEV)throw Error('DEV_ONLY_HARNESS')
const company='22222222-2222-4222-8222-222222222222',party='33333333-3333-4333-8333-333333333333'
const report:Report={parties:[{id:party,name:'Fixture party',kind:'customer',receivable:'113000',payable:'0'}],entries:[{id:'44444444-4444-4444-8444-444444444444',party_id:party,party_name:'Fixture party',kind:'sale',effective_date:'2026-10-24',amount_minor:'113000',debit_account:'receivable',credit_account:'sales',reference:'FIX-1',note:'Exact fixture sale',reversed:false}],count:1,as_of:'2026-10-31',balances:{},ledger_balances:{receivable:{opening:'0',closing:'113000'}}}
function Harness(){
 const [number,setNumber]=useState(''),[lines,setLines]=useState<RecordLine[]>([{key:'a',item:'milk',warehouse:'warehouse',quantity:'37',rate:'30.54054054'}]),[writes,setWrites]=useState(0)
 return <main className="books"><section aria-label="Contact fixtures"><PartyPhone language="en" label="Fixture phone" initial=""/><LotteryLanguage.Provider value="en"><LotteryContact onNumber={setNumber}/></LotteryLanguage.Provider><output data-testid="lottery-number">{number}</output></section>
 <section aria-label="Rate fixture"><RecordLines language="en" names={{milk:'Milk'}} lines={lines} onChange={(i,f,v)=>setLines(old=>old.map((row,n)=>n===i?{...row,[f]:v}:row))}/><output data-testid="exact-rate">{lines[0].rate}</output></section>
 <BookServicesContext.Provider value={liveBookServices}><section aria-label="Ledger fixture"><PartyLedger data={report} language="en" company={company} from="2026-10-01" to="2026-10-31" name="Fixture party" onChanged={()=>setWrites(n=>n+1)}/><PartyActivity company={company} id={party} language="en"/><output data-testid="ledger-mutations">{writes}</output></section></BookServicesContext.Provider></main>
}
createRoot(document.getElementById('root')!).render(<Harness/>)
