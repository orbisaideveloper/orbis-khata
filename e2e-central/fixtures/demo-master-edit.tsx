// Actual demo-only controls, seeded in memory; never exposed by a compiled product.
import {createRoot} from 'react-dom/client'
import {useState} from 'react'
import {Accounting} from '../../src/accounting/Accounting'
import {Inventory} from '../../src/inventory/Inventory'
import {saveDemoParty,saveDemoItem,resetDemo} from '../../src/demo/store'
import {emptyPartyDetails} from '../../src/demo/master-model'
if(!import.meta.env.DEV||import.meta.env.VITE_KHATA_DEMO!=='true')throw Error('DEMO_ONLY_HARNESS')
const company='11111111-1111-4111-8111-111111111111',party='44444444-4444-4444-8444-444444444444',item='33333333-3333-4333-8333-333333333333'
resetDemo()
saveDemoParty({...emptyPartyDetails,id:party,company,name:'Demo party',kind:'customer',receivable:'0',payable:'0',opening_amount:'90000',opening_side:'due',opening_date:'2026-10-01'})
saveDemoItem({id:item,company,name:'Demo milk',code:'M-1',unit:'litre',default_rate:'5000'})
function Harness(){
 const [locked,setLocked]=useState(false),[version,setVersion]=useState(0)
 return <><Accounting userId="demo-owner" language="en" initialCompany={company}/><main className="books" data-testid="stock-harness"><Inventory userId="demo-owner" company={company} companyName="Demo" language="en" from="2026-10-01" to="2026-10-25" version={version} parties={[]} onLock={setLocked} onChanged={()=>setVersion(n=>n+1)} blocked={false}/><output>{String(locked)}</output></main></>
}
createRoot(document.getElementById('root')!).render(<Harness/>)
