// Development-only actual standalone profile UI and isolated demo ledger.
import {createRoot} from 'react-dom/client'
import {useState} from 'react'
import ExpenseProfiles from '../../src/expense-profiles/ExpenseProfiles'
import {resetDemo} from '../../src/demo/store'
import '../../src/accounting/accounting.css'
if(!import.meta.env.DEV||import.meta.env.VITE_KHATA_DEMO!=='true')throw Error('DEMO_ONLY_HARNESS')
resetDemo()
function Harness(){
 const [back,setBack]=useState(false),[lock,setLock]=useState(false),[revision,setRevision]=useState(0)
 return <main className="books">{back?<h1>Returned to account list</h1>:<ExpenseProfiles userId="demo-owner" company="11111111-1111-4111-8111-111111111111" language="en" onBack={()=>setBack(true)} onLock={setLock} onChanged={()=>setRevision(n=>n+1)} blocked={false}/>}<output data-testid="profile-lock">{String(lock)}</output><output data-testid="profile-revision">{revision}</output></main>
}
createRoot(document.getElementById('root')!).render(<Harness/>)
