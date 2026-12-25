// DEV-only direct component fixture; normal expense route is separate.
import {createRoot} from 'react-dom/client'
import {InvoicePage} from '../../src/demo/InvoicePage'
import {BookServicesContext,liveBookServices} from '../../src/books-services'
import {emptyPartyDetails} from '../../src/demo/master-model'
import '../../src/accounting/accounting.css'
if(!import.meta.env.DEV)throw Error('DEV_ONLY_HARNESS')
const company='22222222-2222-4222-8222-222222222222'
createRoot(document.getElementById('root')!).render(<BookServicesContext.Provider value={liveBookServices}><InvoicePage kind="expense" language="en" userId="11111111-1111-7111-8111-111111111111" company={company} companyName="Expense fixture" items={[]} warehouses={[]} parties={[{...emptyPartyDetails,id:'33333333-3333-4333-8333-333333333333',company,name:'Expense supplier',kind:'expense',receivable:'0',payable:'0',opening_account:'expense_payable'}]} onSaved={()=>{}} onBack={()=>{}}/></BookServicesContext.Provider>)
