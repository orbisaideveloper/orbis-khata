// Append-only encrypted deltas over a verified v2 baseline. The caller owns a
// dedicated SQLCipher QA database, one ordered writer and the actor lease.
import { createLocalSqliteRepository, type SqlitePort } from '../local-db/sqlite-repository'
import type { NativeRecordCodec } from '../offline-integration/native-transactional-sync-store'
import { sha256 } from '../daily-ledger/backup'
import type { LotteryChange } from '../lottery/domain-store'

export type Lease={
  actor:string; company:string; db:SqlitePort; codec:NativeRecordCodec
  guard:()=>void
}
export type Delta={id:string;request:string;result:unknown;changes:LotteryChange[]}
type Head={revision:number;digest:string}
type Row={object_id:string;server_version:string;sealed_hex:string;is_deleted:number}
const maxEvents=2048
const select='SELECT object_id,server_version,hex(sealed_record) AS sealed_hex,is_deleted FROM local_snapshots WHERE actor_id=? AND company_id=? AND object_type=?'
const encoder=new TextEncoder()
export function requireJournal(ok:unknown):asserts ok {
  if(!ok)throw Error('LOTTERY_JOURNAL_INVALID')
}
export function decodeSealed(hex:string){
  requireJournal(typeof hex==='string'&&hex.length>=34&&hex.length<=2097152&&hex.length%2===0&&/^[0-9A-F]+$/u.test(hex))
  return Uint8Array.from({length:hex.length/2},(_,i)=>Number.parseInt(hex.slice(i*2,i*2+2),16))
}
export async function openJournal(lease:Lease,baseline:string,initialize:boolean,apply:(delta:Delta)=>void){
  const {actor,company,db,codec,guard}=lease
  guard()
  await createLocalSqliteRepository(db).registerScope(actor,company,new Date().toISOString())
  const scope=[actor,company,'lottery-delta-v1']
  const aad=(id:string,v:number)=>[...scope,id,v].join(':')
  const seal=async(id:string,v:number,text:string)=>{
    requireJournal(encoder.encode(text).length<=900000)
    return codec.seal(text,aad(id,v))
  }
  async function read(row:Row,revision:number){
    requireJournal(!row.is_deleted && row.server_version===String(revision))
    return codec.unseal(decodeSealed(row.sealed_hex),aad(row.object_id,revision))
  }
  async function head(){
    const row=await db.get<Row>(select+' AND object_id=?',[...scope,'head'])
    if(!row)return
    const value:Head=JSON.parse(await read(row,Number(row.server_version)))
    requireJournal(Number.isSafeInteger(value.revision)&&value.revision>=0&&value.revision<=maxEvents&&String(value.revision)===row.server_version)
    return value
  }
  const insert='INSERT INTO local_snapshots(actor_id,company_id,object_type,object_id,server_version,sealed_record,is_deleted) VALUES(?,?,?,?,?,?,0)'
  let current:Head={revision:0,digest:await sha256(baseline)}
  await db.transaction(async()=>{
    guard()
    const expected=await head()
    const count=await db.get<{n:number}>('SELECT COUNT(*) n FROM local_snapshots WHERE actor_id=? AND company_id=? AND object_type=?',scope)
    requireJournal(count?.n===(expected?expected.revision+1:0))
    if(!expected){
      requireJournal(initialize)
      requireJournal((await db.run(insert,[...scope,'head','0',await seal('head',0,JSON.stringify(current))])).changes===1)
    }else{
      // Bound memory during recovery. One sequence number per operation.
      for(let offset=0;offset<expected.revision;offset+=16){
        const rows=await db.all<Row>(select+" AND object_id<>'head' ORDER BY CAST(server_version AS INTEGER) LIMIT 16 OFFSET ?",[...scope,offset])
        for(const row of rows){
          guard()
          const text=await read(row,current.revision+1)
          const {previous,delta}=JSON.parse(text) as {previous:string;delta:Delta}
          requireJournal(previous===current.digest && delta.id===row.object_id)
          apply(delta)
          current={revision:current.revision+1,digest:await sha256(text)}
        }
      }
      requireJournal(current.revision===expected.revision&&current.digest===expected.digest)
    }
    guard()
  })
  return async (deltas:Delta[])=>{
    if(!deltas.length){
      const latest=await head()
      requireJournal(latest?.revision===current.revision&&latest.digest===current.digest)
      return
    }
    if(current.revision+deltas.length>maxEvents)throw Error('LOTTERY_JOURNAL_CHECKPOINT_REQUIRED')
    let next=current
    const packets:{id:string;revision:number;bytes:Uint8Array}[]=[]
    for(const delta of deltas){
      guard()
      const revision=next.revision+1
      const text=JSON.stringify({previous:next.digest,delta})
      const bytes=await seal(delta.id,revision,text)
      packets.push({id:delta.id,revision,bytes})
      next={revision,digest:await sha256(text)}
    }
    const header=await seal('head',next.revision,JSON.stringify(next))
    await db.transaction(async()=>{
      guard()
      const before=await head()
      requireJournal(before?.revision===current.revision&&before.digest===current.digest)
      for(const packet of packets){
        guard()
        requireJournal((await db.run(insert,[...scope,packet.id,String(packet.revision),packet.bytes])).changes===1)
      }
      const updated=await db.run("UPDATE local_snapshots SET server_version=?, sealed_record=? WHERE actor_id=? AND company_id=? AND object_type=? AND object_id='head' AND server_version=?",
        [String(next.revision),header,...scope,String(current.revision)])
      requireJournal(updated.changes===1)
      guard()
    })
    current=next
  }
}
