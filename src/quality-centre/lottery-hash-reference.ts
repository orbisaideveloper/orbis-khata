import type { DeviceLocalSnapshot } from '../demo/store'
import { runLottery, type LotteryInput } from '../lottery/service'
import { sha256 } from '../daily-ledger/backup'
import { decodeSealed, requireJournal, type Lease } from '../native-local/lottery-journal'

const encoder=new TextEncoder(), stateKey='android-lottery:state'
// Same v2 chunk boundary and full-manifest digest as persistSerializedState.
// This is deliberately COMPUTATION ONLY: no old primary SQL, encryption,
// outbox, network or claims about full old Save wall time.
export async function legacyHashReference(base:DeviceLocalSnapshot,actor:string,commands:readonly LotteryInput[],guard:()=>void){
 const snapshot=structuredClone(base)
 let hashBytes=0,hashCalls=0,hashMs=0,serializeMs=0
 for(const input of commands){
  guard();const next=await runLottery(snapshot.workspaceEvents[stateKey].result,input,actor)
  snapshot.workspaceEvents[stateKey]={payload:'',result:next.state}
  snapshot.workspaceEvents['android-lottery:receipt:'+input.operationId]={payload:JSON.stringify(input),result:structuredClone(next.result)}
  const start=performance.now(),text=JSON.stringify(snapshot),parts:string[]=[]
  for(let i=0;i<text.length;){let end=Math.min(text.length,i+60000);if(end<text.length&&/[\uD800-\uDBFF]/u.test(text[end-1]))end--;parts.push(text.slice(i,end));i=end}
  const bytes=encoder.encode(text);serializeMs+=performance.now()-start
  const hashing=performance.now();await Promise.all(parts.map(part=>sha256(part)));await sha256(text)
  hashMs+=performance.now()-hashing;hashBytes+=bytes.byteLength*2;hashCalls+=parts.length+1
 }
 return {snapshot,metrics:{scope:'V2_JSON_AND_HASH_COMPUTATION_ONLY',hashBytes,hashCalls,hashMs:Math.round(hashMs),serializeMs:Math.round(serializeMs)}}
}

// Read the exact committed, authenticated private QA delta payloads after the
// durable Save timer. Measure hash input only; the separate Save elapsedMs
// already includes encryption and SQLCipher commit.
export async function committedDeltaHashReference(lease:Lease,count:number){
 const {actor,company,db,codec,guard}=lease
 const rows=await db.all<{object_id:string;server_version:string;sealed_hex:string}>('SELECT object_id,server_version,hex(sealed_record) AS sealed_hex FROM local_snapshots WHERE actor_id=? AND company_id=? AND object_type=? AND object_id<>\'head\' AND is_deleted=0 ORDER BY CAST(server_version AS INTEGER)',[actor,company,'lottery-delta-v1'])
 requireJournal(rows.length===count)
 let hashBytes=0,hashMs=0
 for(const [index,row] of rows.entries()){
  guard();requireJournal(row.server_version===String(index+1))
  const text=await codec.unseal(decodeSealed(row.sealed_hex),[actor,company,'lottery-delta-v1',row.object_id,index+1].join(':'))
  hashBytes+=encoder.encode(text).byteLength
  const start=performance.now();await sha256(text);hashMs+=performance.now()-start
 }
 return {scope:'COMMITTED_DELTA_HASH_COMPUTATION_ONLY',hashBytes,hashCalls:rows.length,hashMs:Math.round(hashMs)}
}
