import {DatabaseSync} from 'node:sqlite'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {expect,it,vi} from 'vitest'
import type {SqlParams,SqlitePort} from '../../src/local-db/sqlite-repository'
import type {LotteryWorkspace} from '../../vendor/foundation-lottery/src/admin/models/lotteryAccountingTypes'

const host=vi.hoisted(()=>({port:null as SqlitePort|null,failWrite:false}))
vi.mock('@capacitor-community/sqlite',()=>({
 CapacitorSQLite:{},SQLiteConnection:class {
  isInConfigEncryption(){return {result:true}}
  isSecretStored(){return {result:true}}
 }
}))
vi.mock('@capacitor/core',()=>({registerPlugin:()=>({
 deviceLockStatus:async()=>({secure:true}),
 status:async()=>({nativePlatform:'android',hardwareBacked:true,secretPresent:true}),
})}))
vi.mock('../../src/local-db/android-sqlcipher-runtime',()=>({createAndroidSqlcipherRuntime:()=>({ownsConnection:()=>false})}))
vi.mock('../../src/local-db/native-cipher-gate',()=>({openVerifiedAndroidSqlcipher:async()=>host.port}))
// Test-only software AES-GCM, using the real runtime and real on-disk SQLite.
// The hardware/provider claims above are mocked; this is NOT Android/SQLCipher proof.
vi.mock('../../src/offline-integration/android-hardware-codec',()=>{
 const key=()=>crypto.subtle.importKey('raw',new Uint8Array(32).fill(97),'AES-GCM',false,['encrypt','decrypt'])
 return {createAndroidHardwareRecordCodec:()=>({
  verifyDeviceCredential:async()=>true,
  async seal(text:string,aad:string){
   const iv=crypto.getRandomValues(new Uint8Array(12))
   const body=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(aad)},await key(),new TextEncoder().encode(text)))
   const combined=new Uint8Array(iv.length+body.length);combined.set(iv);combined.set(body,iv.length);return combined
  },
  async unseal(bytes:Uint8Array,aad:string){
   return new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12),additionalData:new TextEncoder().encode(aad)},await key(),bytes.slice(12)))
  }
 })}
})
function openHost(file:string){
 const db=new DatabaseSync(file,{enableForeignKeyConstraints:true})
 const port:SqlitePort={
  async run(sql,params=[]){
   if(host.failWrite&&sql.includes('INSERT INTO local_snapshots')&&String(params[3]).startsWith('lottery-receipt-working-v1:'))throw Error('HOST_INJECTED_WRITE_FAILURE')
   return {changes:Number(db.prepare(sql).run(...params).changes)}
  },
  async get<T extends object>(sql:string,params:SqlParams=[]){return db.prepare(sql).get(...params) as T|undefined},
  async all<T extends object>(sql:string,params:SqlParams=[]){return db.prepare(sql).all(...params) as T[]},
  async transaction(action){db.exec('BEGIN');try{const value=await action();db.exec('COMMIT');return value}catch(error){db.exec('ROLLBACK');throw error}},
 }
 host.port=port
 return db
}
it('real file-backed native receipt input survives reopen, preserves prior ledger, rejects foreign scope and saves an exact bill/receipt once',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'khata-receipt-host-')),file=join(dir,'book.sqlite')
 const actor='01234567-89ab-7def-8123-456789abcdef',displayId='ORB-U-ABCDEFGH',day='2026-12-24'
 let db=openHost(file)
 localStorage.clear();vi.resetModules()
 try{
  let runtime=await import('../../src/native-local/runtime')
  await runtime.enrollVerifiedCentralIdentity(actor,displayId)
  const request=<T=Record<string,unknown>>(method:string,payload:Record<string,unknown>,operationId=crypto.randomUUID())=>
    runtime.nativeLocalRequest<T>('lottery',{method,payload,operationId})
  const {id:organizationId}=await request<{id:string}>('createOrganization',{name:'Synthetic prior book'})
  const {id:partyId}=await request<{id:string}>('createParty',{organizationId,name:'Synthetic seller',partyType:'SELLER',ticketRatePaise:'100'})
  await request('recordPayment',{organizationId,partyId,occurredAt:'2026-12-23',direction:'RECEIPT',totalAmountPaise:'500',methodSplit:{cashPaise:'500'}})
  const workspace=()=>request<LotteryWorkspace>('getWorkspace',{organizationId})
  const before=await workspace()
  const operationId='11e11111-1111-4111-8111-111111111111'
  const entry={partyId,operationId,draft:{amounts:{cashPaise:'12.34',bankPaise:'',pwtPaise:'',upiPaise:'',chequePaise:''},bankChannel:''}}
  await runtime.writeNativeSellerReceiptWorking(actor,organizationId,day,entry)
  expect(await workspace()).toEqual(before)
  const rows=db.prepare("SELECT object_id,sealed_record FROM local_snapshots WHERE object_id LIKE 'lottery-receipt-working-v1:%'").all()
  expect(rows).toHaveLength(1)
  expect(new TextDecoder().decode(rows[0].sealed_record as Uint8Array)).not.toContain('12.34')
  expect(db.prepare('SELECT count(*) AS n FROM local_outbox').get()).toMatchObject({n:0})
  host.failWrite=true
  const changed={...entry,operationId:'22e22222-2222-4222-8222-222222222222',draft:{...entry.draft,amounts:{...entry.draft.amounts,cashPaise:'20'}}}
  await expect(runtime.writeNativeSellerReceiptWorking(actor,organizationId,day,changed,operationId)).rejects.toThrow('HOST_INJECTED_WRITE_FAILURE')
  host.failWrite=false
  expect(await runtime.readNativeSellerReceiptWorking(actor,organizationId,day)).toEqual([entry])
  expect(await runtime.readNativeSellerReceiptWorking(actor,'other-book',day)).toEqual([])
  await expect(runtime.readNativeSellerReceiptWorking('other-actor',organizationId,day)).rejects.toThrow('ANDROID_LOCAL_ACTOR_CHANGED')
  db.close();db=openHost(file);vi.resetModules();runtime=await import('../../src/native-local/runtime')
  await expect(runtime.restoreNativeOfflineIdentity()).resolves.toEqual({actorId:actor,displayId})
  expect(await runtime.readNativeSellerReceiptWorking(actor,organizationId,day)).toEqual([entry])
  expect(await workspace()).toEqual(before)
  const bill={organizationId,partyId,occurredAt:day,dispatchQuantity:'20',morningReturnQuantity:'0',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionPaise:'0',expectedStatus:'NEW',expectedVersion:0}
  const receipt={totalAmountPaise:'1234',methodSplit:{cashPaise:'1234'},bankChannel:''}
  const result=await request('saveDailySellerWithReceipt',{bill,receipt},operationId)
  // Deliberately omit UI acknowledgement before process restart.
  db.close();db=openHost(file);vi.resetModules();runtime=await import('../../src/native-local/runtime')
  await runtime.restoreNativeOfflineIdentity()
  expect(await runtime.readNativeSellerReceiptWorking(actor,organizationId,day)).toEqual([])
  expect(await request('saveDailySellerWithReceipt',{bill,receipt},operationId)).toEqual(result)
  const after=await workspace()
  expect(after.sales).toHaveLength(1);expect(after.payments).toHaveLength(2)
  expect(after.summary.methodBalances?.cashPaise).toBe('1734')
  expect(after.payments).toContainEqual(before.payments[0])
  expect(db.prepare('PRAGMA user_version').get()).toMatchObject({user_version:1})
  expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([])
  expect(db.prepare('PRAGMA integrity_check').get()).toMatchObject({integrity_check:'ok'})
 }finally{host.failWrite=false;host.port=null;db.close();localStorage.clear();rmSync(dir,{recursive:true,force:true})}
})
