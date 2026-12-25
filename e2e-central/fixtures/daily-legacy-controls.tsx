// Actual Daily Ledger with isolated sample journal plus explicit category/refresh/share boundaries.
import {createRoot} from 'react-dom/client'
import DailyLedger from '../../src/daily-ledger/DailyLedger'
import {createSampleStore} from '../../preview/daily-ledger/sample-store'
import {applyCategoryChange,type CategoryRecord,type CategoryAssignment} from '../../src/daily-ledger/category-master'
import type {LedgerStore} from '../../src/daily-ledger/ledger-store'
import type {Entry} from '../../src/daily-ledger/journal'
import '../../preview/daily-ledger/preview.css'
if(!import.meta.env.DEV)throw Error('DEV_ONLY_HARNESS')
const date='2026-11-12',base=createSampleStore(date)
const records:CategoryRecord[]=[{id:'11111111-1111-4111-8111-111111111111',parentId:null,name:'Fixture category',revision:1,retired:false}]
const links:CategoryAssignment[]=[]
let failNextRead=false,reads=0,shareCount=0
const shares:{date:string;count:number;ids:string[]}[]=[]
const store:LedgerStore={...base,categoryMaster:{list:async()=>structuredClone(records),save:async change=>{const row=applyCategoryChange(records,change);const i=records.findIndex(c=>c.id===row.id);if(i===-1)records.push(row);else records[i]=row;return row}},categoryAssignments:async()=>structuredClone(links),saveCategorized:async(command,categoryId)=>{
 if(!records.some(c=>c.id===categoryId&&!c.retired))throw Error('DAILY_CATEGORY_REFERENCE_INVALID')
 const saved=await base.save(command);links.push({operationId:saved.command.id,categoryId});failNextRead=true;return saved
},list:async()=>{reads++;if(failNextRead){failNextRead=false;throw Error('Fixture temporary read failure')}return base.list()}}
async function share(entries:readonly Entry[],asOf:string){shareCount++;if(shareCount===1)throw Error('Fixture share unavailable');shares.push({date:asOf,count:entries.length,ids:entries.map(row=>row.command.id)})}
Object.assign(window,{dailyLegacyProof:async()=>({entries:await base.list(),links:structuredClone(links),reads,shareCount,shares:structuredClone(shares)})})
createRoot(document.getElementById('root')!).render(<main className="ledger-preview"><DailyLedger store={store} language="en" preview shareMonthlyReport={share}/></main>)
