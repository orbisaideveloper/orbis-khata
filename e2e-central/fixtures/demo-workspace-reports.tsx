// Explicit legacy inner navigation, not the hidden navigation of the ordinary shell.
import {createRoot} from 'react-dom/client'
import {DemoWorkspace} from '../../src/demo/DemoWorkspace'
import {resetDemo,saveDemoParty,demoRequest} from '../../src/demo/store'
import {emptyPartyDetails} from '../../src/demo/master-model'
import '../../src/accounting/accounting.css'
import '../../src/demo/design.css'
if(!import.meta.env.DEV||import.meta.env.VITE_KHATA_DEMO!=='true')throw Error('DEMO_ONLY_HARNESS')
const company='11111111-1111-4111-8111-111111111111',party='33333333-3333-4333-8333-333333333333'
async function boot(){
 resetDemo();saveDemoParty({...emptyPartyDetails,id:party,company,name:'Fixture trader',kind:'both',receivable:'0',payable:'0'})
 for(const [id,reference,amount] of [['44444444-4444-4444-8444-444444444444','RPT-1','10000'],['55555555-5555-4555-8555-555555555555','BILL-2','25000']]){
  await demoRequest('post',{id,company,party,kind:'sale',date:'2026-11-12',amount,method:'cash',reference,note:'Synthetic demo bill',reverses:null})
 }
 Object.assign(window,{demoReportProof:()=>demoRequest('report',{company,from:'2026-11-01',to:'2026-11-30',offset:0,party:null})})
 createRoot(document.getElementById('root')!).render(<DemoWorkspace language="en"/>)
}
void boot()
