import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { expect, it, vi } from 'vitest'
import { lotteryCommitted } from '../../src/customer-view/relay/wake'
import { validateLotteryTransferState } from '../../src/lottery/domain-store'

const env=vi.hoisted(()=>({platform:'android',fail:false,chunkInventoryReads:0}))
vi.mock('@capacitor/core',()=>({
 Capacitor:{getPlatform:()=>env.platform},
 registerPlugin:()=>({deviceLockStatus:async()=>({secure:true}),status:async()=>({nativePlatform:'android',hardwareBacked:true,secretPresent:true})}),
}))
vi.mock('@capacitor-community/sqlite',()=>({CapacitorSQLite:{},SQLiteConnection:class{
 isInConfigEncryption(){return {result:true}}
 isSecretStored(){return {result:true}}
}}))
vi.mock('../../src/auth/client',()=>({authClient:{auth:{getSession:async()=>({data:{session:{user:{id:'web'}}}})}}}))
vi.mock('../../src/local-db/android-sqlcipher-runtime',()=>({createAndroidSqlcipherRuntime:()=>({})}))
vi.mock('../../src/offline-integration/android-hardware-codec',()=>({createAndroidHardwareRecordCodec:()=>({
 verifyDeviceCredential:async()=>true,
 seal:async(text:string)=>new TextEncoder().encode(text.padEnd(29)),
 unseal:async(bytes:Uint8Array)=>new TextDecoder().decode(bytes).trimEnd(),
})}))
vi.mock('../../src/local-db/sqlite-repository',()=>({ensureLocalSchema:async()=>{},createLocalSqliteRepository:()=>({registerScope:async()=>{}})}))
vi.mock('../../src/local-db/native-cipher-gate',()=>({openVerifiedAndroidSqlcipher:async()=>({
 get:async(sql:string,args:SQLInputValue[])=>db.prepare(sql).get(...args),
 all:async(sql:string,args:SQLInputValue[])=>{
  if(sql.includes("object_id LIKE 'state-part-%'"))env.chunkInventoryReads++
  return db.prepare(sql).all(...args)
 },
 run:async(sql:string,args:SQLInputValue[])=>{
  if(env.fail&&sql.includes('ON CONFLICT'))throw new Error('DISK_FULL')
  return db.prepare(sql).run(...args)
 },
 transaction:async(action:()=>Promise<void>)=>{
  db.exec('BEGIN')
  try{await action();db.exec('COMMIT')}catch(error){db.exec('ROLLBACK');throw error}
 },
})}))
const db=new DatabaseSync(':memory:')
db.exec('CREATE TABLE local_snapshots(actor_id TEXT, company_id TEXT, object_type TEXT, object_id TEXT, server_version TEXT, sealed_record BLOB, is_deleted INTEGER, PRIMARY KEY(actor_id,company_id,object_type,object_id))')
function snapshot(){
 const row=db.prepare("SELECT sealed_record FROM local_snapshots WHERE object_id='state-part-0'").get()
 return new TextDecoder().decode(row?.sealed_record as Uint8Array)
}
it('dispatches through the owner Android client, rolls back SQLite and wakes only on confirmed success',async()=>{
 const runtime=await import('../../src/native-local/runtime')
 const {lotteryAccountingClient:api}=await import('../../vendor/foundation-lottery/src/admin/models/lotteryAccountingClient')
 const actor='11111111-1111-7111-8111-111111111111'
 await runtime.enrollVerifiedCentralIdentity(actor,'ORB-U-ABCDEFGH')
 const organizationId=(await api.createOrganization({name:'Local'})).id
 const partyId=(await api.createParty({organizationId,partyType:'SELLER',ticketRatePaise:'1000',name:'Seller'})).id
 const scope={organizationId,partyId,occurredAt:'2026-12-20'}
 await api.recordPayment({...scope,direction:'RECEIPT',totalAmountPaise:'50000',methodSplit:{cashPaise:'50000'}})
 const w=await api.loadWorkspace(organizationId)
 expect(w.serviceCapabilities?.partyDayCorrectionV1).toBe(true)
 expect(env.chunkInventoryReads).toBeGreaterThan(0)
 const row=w.payments[0]
 const input={...scope,partyType:'SELLER' as const,nativeDayOperationId:crypto.randomUUID(),changes:[{
  entityType:'PAYMENT' as const,entityId:row.id,expectedVersion:0,expectedUpdatedAt:row.createdAt!,
  replacement:{totalAmountPaise:'0',methodSplit:{cashPaise:'0'}}}]}
 const save=()=>api.correctPartyDay!(input)
 const wake=vi.fn()
 window.addEventListener(lotteryCommitted,wake)
 try{
  const before=snapshot()
  env.platform='web'
  await expect(save()).rejects.toMatchObject({code:'DAY_CORRECTION_NOT_AVAILABLE'})
  env.platform='android'
  env.fail=true
  await expect(save()).rejects.toThrow()
  expect(snapshot()).toBe(before)
  expect(wake).not.toHaveBeenCalled()
  env.fail=false
  expect((await api.loadWorkspace(organizationId)).payments).toHaveLength(1)
  await expect(save()).resolves.toEqual({committed:true,operationId:input.nativeDayOperationId})
  expect(wake).toHaveBeenCalledOnce()
  const after=snapshot()
  expect(after).not.toBe(before)
  validateLotteryTransferState(JSON.parse(after).workspaceEvents['android-lottery:state'].result)
  env.fail=true
  await save()
  expect(snapshot()).toBe(after)
  expect((await api.loadWorkspace(organizationId)).payments).toEqual([])
 }finally{window.removeEventListener(lotteryCommitted,wake);db.close()}
},30000)
