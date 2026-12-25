import {useEffect,useRef,useState} from 'react'
import {androidLocalFirst} from '../native-local/route'
import type {SellerReceiptDraft} from './SellerReceipt'
import {readLegacyReceiptCandidates,type ReceiptWorkingEntry} from './receipt-working'

export type ReceiptWorkingPort={
 read(actor:string,organization:string,day:string):Promise<ReceiptWorkingEntry[]>
 write(actor:string,organization:string,day:string,entry:ReceiptWorkingEntry,previous?:string):Promise<void>
 acknowledge?(actor:string,organization:string,day:string,entry:ReceiptWorkingEntry):Promise<void>
}
const nativePort:ReceiptWorkingPort={
 read:async (...args)=>(await import('../native-local/runtime')).readNativeSellerReceiptWorking(...args),
 write:async (...args)=>(await import('../native-local/runtime')).writeNativeSellerReceiptWorking(...args),
 acknowledge:async (...args)=>(await import('../native-local/runtime')).acknowledgeNativeSellerReceiptWorking(...args),
}
type WorkingView={actor:string;organization:string;day:string;partyIds:readonly string[]}
async function restoreLegacyReceipts(port:ReceiptWorkingPort,view:WorkingView,rows:ReceiptWorkingEntry[],active:()=>boolean,onAmbiguous:(parties:string[])=>void) {
 const {actor,organization,day,partyIds}=view
 const legacy=await readLegacyReceiptCandidates(sessionStorage,actor,organization,day,partyIds,onAmbiguous)
 for(const entry of legacy){
  if(!active()||rows.some(row=>row.partyId===entry.partyId))continue
  try{await port.write(actor,organization,day,entry);rows.push(entry)}catch{/* Keep original untouched. */}
 }
}
function mergeWorkingEntries(latest:Record<string,ReceiptWorkingEntry>,writes:Map<string,Promise<void>>,viewKey:string,rows:ReceiptWorkingEntry[]) {
 const next={...latest},prefix=viewKey.slice(0,-1)+','
 for(const key of Object.keys(next))if(key.startsWith(prefix)&&!writes.has(key))delete next[key]
 for(const row of rows){const key=prefix+JSON.stringify(row.partyId)+']';if(!writes.has(key))next[key]=row}
 return next
}
/** Restore inputs, not transactions. A stable operation ID survives process death. */
export function useNativeReceiptWorking(actor:string,organization:string,day:string,enabled:boolean,partyIds:readonly string[],portOverride?:ReceiptWorkingPort) {
 const port=enabled&&(portOverride||androidLocalFirst())?(portOverride??nativePort):null
 const viewKey=JSON.stringify([actor,organization,day])
 const partyKey=JSON.stringify(partyIds)
 const [loaded,setLoaded]=useState<string|null>(null)
 const [loadRevision,setLoadRevision]=useState(0)
 const [loadError,setLoadError]=useState(false)
 const [ambiguous,setAmbiguous]=useState<string[]>([])
 const [drafts,setDrafts]=useState<Record<string,ReceiptWorkingEntry>>({})
 const latest=useRef<Record<string,ReceiptWorkingEntry>>({})
 const writes=useRef(new Map<string,Promise<void>>())
 const previousIds=useRef(new Map<string,string|undefined>())
 const [storageError,setStorageError]=useState(false)
 const failedKeys=useRef(new Set<string>())
 const keyFor=(party:string)=>JSON.stringify([actor,organization,day,party])
 useEffect(()=>{
  if(!port)return
  let cancelled=false
  setLoadError(false);setLoaded(null);setAmbiguous([])
  const matchingWrites=[...writes.current.entries()].filter(([key])=>key.startsWith(viewKey.slice(0,-1)+',')).map(([,promise])=>promise)
  void Promise.allSettled(matchingWrites).then(()=>port.read(actor,organization,day)).then(async rows=>{
   if(cancelled)return
   // A previous release may still have an exact submitted command in its session storage.
   // Restore only uniquely identifiable, unconfirmed receipts, never a guessed amount.
   if(!portOverride)await restoreLegacyReceipts(port,{actor,organization,day,partyIds:JSON.parse(partyKey)},rows,()=>!cancelled,parties=>{if(!cancelled)setAmbiguous(parties)})
   if(cancelled)return
   const next=mergeWorkingEntries(latest.current,writes.current,viewKey,rows)
   latest.current=next;setDrafts(next);setLoaded(viewKey)
  }).catch(()=>{if(!cancelled)setLoadError(true)})
  return()=>{cancelled=true}
 },[actor,organization,day,port,portOverride,viewKey,partyKey,loadRevision])
 function change(partyId:string,draft:SellerReceiptDraft) {
  if(!port||loaded!==viewKey)return
  const key=keyFor(partyId),entry={partyId,draft,operationId:crypto.randomUUID()}
  const previous=latest.current[key]?.operationId
  previousIds.current.set(key,previous)
  const next={...latest.current,[key]:entry}
  latest.current=next;setDrafts(next)
  const run=(writes.current.get(key)??Promise.resolve()).catch(()=>undefined).then(()=>port.write(actor,organization,day,entry,previous))
  writes.current.set(key,run)
  void run.then(()=>{if(writes.current.get(key)===run){writes.current.delete(key);failedKeys.current.delete(key);setStorageError(failedKeys.current.size>0)}},()=>{failedKeys.current.add(key);setStorageError(true)})
 }
 async function prepare(partyId:string):Promise<string|undefined> {
  if(!port)return
  if(loaded!==viewKey)throw new Error('SELLER_RECEIPT_WORKING_NOT_READY')
  const key=keyFor(partyId),entry=latest.current[key]
  if(!entry)throw new Error('SELLER_RECEIPT_WORKING_MISSING')
  try { await writes.current.get(key) }
  catch { await port.write(actor,organization,day,entry,previousIds.current.get(key));writes.current.delete(key);failedKeys.current.delete(key);setStorageError(failedKeys.current.size>0) }
  const rows=await port.read(actor,organization,day)
  if(!rows.some(row=>row.partyId===partyId&&row.operationId===entry.operationId))
   throw new Error('SELLER_RECEIPT_ALREADY_SAVED_REVIEW')
  return entry.operationId
 }
 function clear(partyId:string) {
  const key=keyFor(partyId),next={...latest.current},confirmed=next[key]
  if(confirmed&&port?.acknowledge)void port.acknowledge(actor,organization,day,confirmed).catch(()=>undefined)
  delete next[key];previousIds.current.delete(key);writes.current.delete(key);failedKeys.current.delete(key);setStorageError(failedKeys.current.size>0);latest.current=next;setDrafts(next)
 }
 async function flush(){
  if(!port)return true
  const results=await Promise.allSettled(writes.current.values())
  return results.every(result=>result.status==='fulfilled')
 }
 return {flush,reload:()=>setLoadRevision(value=>value+1),enabled:Boolean(port),ready:!port||loaded===viewKey,loadError,storageError,ambiguous,
  get:(partyId:string)=>drafts[keyFor(partyId)]?.draft,change,prepare,clear}
}
