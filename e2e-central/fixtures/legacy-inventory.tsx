// DEV-only direct component fixture; not a production app route.
import {createRoot} from 'react-dom/client'
import {useState} from 'react'
import {Inventory} from '../../src/inventory/Inventory'
import '../../src/accounting/accounting.css'
if(!import.meta.env.DEV)throw Error('DEV_ONLY_HARNESS')
function Harness(){
 const [locked,setLocked]=useState(false),[revision,setRevision]=useState(0)
 return <main className="books"><Inventory userId="11111111-1111-7111-8111-111111111111" company="22222222-2222-4222-8222-222222222222" companyName="Inventory fixture" language="en" from="2026-10-01" to="2026-10-25" version={revision}
 parties={[{id:'44444444-4444-4444-8444-444444444444',name:'Party',kind:'both',receivable:'0',payable:'0'}]} onLock={setLocked} onChanged={()=>setRevision(n=>n+1)} blocked={false}/>
 <output data-testid="inventory-lock">{String(locked)}</output><output data-testid="inventory-revision">{revision}</output></main>
}
createRoot(document.getElementById('root')!).render(<Harness/>)
