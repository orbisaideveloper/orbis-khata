// @vitest-environment node
// Source-level SQLite/AES-GCM upgrade fixture. NEVER a signed/physical SQLCipher verdict.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, it, vi } from 'vitest'
import type { SqlitePort } from '../../src/local-db/sqlite-repository'
import type { LotteryWorkspace } from '../../vendor/foundation-lottery/src/admin/models/lotteryAccountingTypes'
import { generateFinancialBackupKey, inspectFinancialBackup } from '../../src/sync/financial-backup'
import type { DeviceLocalSnapshot } from '../../src/demo/store'
import { partyStatement } from '../../src/customer-view/statement'

const fixture=vi.hoisted(()=>({connect:vi.fn()}))
vi.mock('@capacitor-community/sqlite',()=>({CapacitorSQLite:{},SQLiteConnection:class {
  async isInConfigEncryption(){return {result:true}}
  async isSecretStored(){return {result:true}}
}}))
vi.mock('@capacitor/core',()=>({registerPlugin:()=>({deviceLockStatus:async()=>({secure:true}),status:async()=>({nativePlatform:'android',hardwareBacked:true,secretPresent:true})})}))
vi.mock('../../src/local-db/android-sqlcipher-runtime',()=>({createAndroidSqlcipherRuntime:()=>({})}))
vi.mock('../../src/local-db/native-cipher-gate',()=>({openVerifiedAndroidSqlcipher:()=>fixture.connect()}))
vi.mock('../../src/offline-integration/android-hardware-codec',()=>{
  // Public, test-only key, never an account credential or production keystore.
  const key=Buffer.alloc(32,23)
  return {createAndroidHardwareRecordCodec:()=>({
    verifyDeviceCredential:async()=>true,
    seal:async(plain:string,scope:string)=>{
      const iv=randomBytes(12), cipher=createCipheriv('aes-256-gcm',key,iv)
      cipher.setAAD(Buffer.from(scope))
      const ciphertext=Buffer.concat([cipher.update(plain,'utf8'),cipher.final()])
      return new Uint8Array(Buffer.concat([iv,ciphertext,cipher.getAuthTag()]))
    },
    unseal:async(sealed:Uint8Array,scope:string)=>{
      const bytes=Buffer.from(sealed),decipher=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12))
      decipher.setAAD(Buffer.from(scope));decipher.setAuthTag(bytes.subarray(-16))
      return Buffer.concat([decipher.update(bytes.subarray(12,-16)),decipher.final()]).toString('utf8')
    },
  })}
})
const actor='01234567-89ab-7def-8123-456789abcdef',other='22222222-2222-7222-8222-222222222222',display='ORB-U-ABCDEFGH'
const date='2026-12-19', hint='orbis.khata.android.local.actor.v1'
type Payment={method:string;payload:Record<string,unknown>;operationId:string}
type Facts={organizationId:string;sellerId:string;stockistId:string;payment:Payment;rows:{id:string;kind:string;amount:string}[];sellerStatement:ReturnType<typeof partyStatement>;stockistStatement:ReturnType<typeof partyStatement>}

function openPort(path:string){
  const db=new DatabaseSync(path)
  const port:SqlitePort={
    async run(sql,params=[]){return {changes:Number(db.prepare(sql).run(...params).changes)}},
    async get<T extends object>(sql:string,params:Parameters<SqlitePort['get']>[1]=[]){return db.prepare(sql).get(...params) as T|undefined},
    async all<T extends object>(sql:string,params:Parameters<SqlitePort['all']>[1]=[]){return db.prepare(sql).all(...params) as T[]},
    async transaction(action){db.exec('BEGIN');try{const value=await action();db.exec('COMMIT');return value}catch(error){db.exec('ROLLBACK');throw error}},
  }
  return {db,port}
}
const writeCommand=(method:string,payload:Record<string,unknown>)=>({method,payload,operationId:crypto.randomUUID()})
const rowFields=(rows:{id:string;kind:string;amount:string}[])=>rows.map(({id,kind,amount})=>({id,kind,amount})).sort((a,b)=>a.id.localeCompare(b.id))
it('preserves populated accounting, identity, exact receipt replay, isolation and backup across source readback',async()=>{
  const phase=process.env.KHATA_HOST_UPGRADE_PHASE??'self'
  if(!['self','seed','verify','rollback'].includes(phase))throw Error('HOST_UPGRADE_PHASE_INVALID')
  const dir=phase==='self'?mkdtempSync(join(tmpdir(),'khata-host-upgrade-')):process.env.KHATA_HOST_UPGRADE_DIR
  if(!dir||!dir.includes('khata-host-upgrade-'))throw Error('HOST_UPGRADE_SYNTHETIC_DIR_REQUIRED')
  const dbPath=join(dir,'fixture.sqlite'), factsPath=join(dir,'facts.json'), rollbackPath=join(dir,'rollback.json')
  if(phase==='seed'&&existsSync(factsPath))throw Error('HOST_UPGRADE_SEED_ALREADY_EXISTS')
  if((phase==='verify'||phase==='rollback')&&(!existsSync(dbPath)||!existsSync(factsPath)))throw Error('HOST_UPGRADE_BASELINE_MISSING')
  const memory=new Map<string,string>()
  if(phase==='verify'||phase==='rollback')memory.set(hint,actor)
  vi.stubGlobal('localStorage',{getItem:(k:string)=>memory.get(k)??null,setItem:(k:string,v:string)=>memory.set(k,v),removeItem:(k:string)=>memory.delete(k)})
  vi.stubGlobal('sessionStorage',{})
  let connection=openPort(dbPath)
  fixture.connect.mockResolvedValue(connection.port)
  let runtime=await import('../../src/native-local/runtime')
  const call=<T>(method:string,payload:Record<string,unknown>)=>runtime.nativeLocalRequest<T>('lottery',method==='getWorkspace'||method==='listOrganizations'?{method,payload}:writeCommand(method,payload))
  const readRows=async (facts:Pick<Facts,'organizationId'|'sellerId'>)=>rowFields((await runtime.readNativeStatementSource(actor,{module:'lottery',company:facts.organizationId,party:facts.sellerId,companyName:'Synthetic old book',partyName:'Synthetic seller'},true)).rows.filter(row=>row.kind!=='opening'))
  const assertAccounting=(rows:Facts['rows'])=>{
    expect(rows.filter(r=>r.kind==='POSTED')).toHaveLength(1)
    expect(rows.filter(r=>r.kind==='payment')).toHaveLength(2)
    expect(rows.filter(r=>r.kind==='payment').map(r=>r.amount)).toEqual(['-20000','-20000'])
    expect(new Set(rows.map(r=>r.id)).size).toBe(3)
    expect(rows.reduce((total,row)=>total+BigInt(row.amount),0n)).toBe(215100n)
  }
  try {
    if(phase==='self'||phase==='seed'){
      await runtime.enrollVerifiedCentralIdentity(actor,display)
      const {id:organizationId}=await call<{id:string}>('createOrganization',{name:'Synthetic old book'})
      const {id:sellerId}=await call<{id:string}>('createParty',{organizationId,name:'Synthetic seller',partyType:'SELLER',ticketRatePaise:'650',openingBalancePaise:'50000',openingBalanceDate:'2026-12-01'})
      const {id:stockistId}=await call<{id:string}>('createParty',{organizationId,name:'Synthetic stockist',partyType:'STOCKIST',ticketRatePaise:'650',openingBalancePaise:'25000',openingBalanceDate:'2026-12-01'})
      await call('saveDailyStockistEntry',{organizationId,partyId:stockistId,occurredAt:date,purchaseQuantity:'600',morningReturnQuantity:'0',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionPaise:'0'})
      await expect(call('finalizeDailySellerEntry',{organizationId,partyId:sellerId,occurredAt:date,expectedStatus:'NEW',expectedVersion:0,dispatchQuantity:'500',morningReturnQuantity:'30',dayReturnQuantity:'20',eveningReturnQuantity:'50',commissionPaise:'5000'})).resolves.toMatchObject({sale:{status:'POSTED',netPayablePaise:'255100'}})
      const payment=writeCommand('recordPayment',{organizationId,partyId:sellerId,occurredAt:date+'T05:00:00Z',direction:'RECEIPT',totalAmountPaise:'20000',methodSplit:{cashPaise:'20000'}})
      await runtime.nativeLocalRequest('lottery',payment)
      await call('recordPayment',{...payment.payload,occurredAt:date+'T05:01:00Z'})
      const rows=await readRows({organizationId,sellerId});assertAccounting(rows)
      const book=await call<LotteryWorkspace>('getWorkspace',{organizationId})
      const sellerStatement=partyStatement(book,sellerId,date,date),stockistStatement=partyStatement(book,stockistId,date,date)
      expect(sellerStatement.opening).toBe('50000');expect(sellerStatement.balance).toBe('265100')
      expect(stockistStatement.opening).toBe('25000');expect(stockistStatement.balance).toBe('415000')
      writeFileSync(factsPath,JSON.stringify({organizationId,sellerId,stockistId,payment,rows,sellerStatement,stockistStatement} satisfies Facts),{mode:0o600})
      if(phase==='seed')return
      connection.db.close();vi.resetModules();connection=openPort(dbPath);fixture.connect.mockResolvedValue(connection.port);runtime=await import('../../src/native-local/runtime')
    }
    const facts=JSON.parse(readFileSync(factsPath,'utf8')) as Facts
    expect(await runtime.restoreNativeOfflineIdentity()).toEqual({actorId:actor,displayId:display})
    const rows=await readRows(facts)
    if (phase==='rollback') {
      const rollback=JSON.parse(readFileSync(rollbackPath,'utf8')) as {rows:Facts['rows'];statement:ReturnType<typeof partyStatement>}
      expect(rows).toEqual(rollback.rows)
      expect(rows.filter(row=>facts.rows.some(old=>old.id===row.id))).toEqual(facts.rows)
      expect(rows.reduce((total,row)=>total+BigInt(row.amount),0n)).toBe(220600n)
      const reverted=await call<LotteryWorkspace>('getWorkspace',{organizationId:facts.organizationId})
      expect(partyStatement(reverted,facts.sellerId,date,'2026-12-20')).toEqual(rollback.statement)
      expect(partyStatement(reverted,facts.stockistId,date,date)).toEqual(facts.stockistStatement)
      return
    }
    expect(rows).toEqual(facts.rows);assertAccounting(rows)
    const book=await call<LotteryWorkspace>('getWorkspace',{organizationId:facts.organizationId})
    expect(book.parties.map(p=>p.id)).toEqual(expect.arrayContaining([facts.sellerId,facts.stockistId]))
    expect(partyStatement(book,facts.sellerId,date,date)).toEqual(facts.sellerStatement)
    expect(partyStatement(book,facts.stockistId,date,date)).toEqual(facts.stockistStatement)
    await runtime.nativeLocalRequest('lottery',facts.payment)
    expect(await readRows(facts)).toEqual(facts.rows)
    const recoveryKey=generateFinancialBackupKey()
    const archive=await runtime.exportNativeFinancialBackup(recoveryKey,actor)
    const snapshot=await inspectFinancialBackup(archive,actor,recoveryKey) as DeviceLocalSnapshot
    expect(snapshot.workspaceEvents['android-lottery:state']).toBeDefined()
    // Idempotently restore the exact current encrypted export, then verify old
    // accounting/identity again. Never clear or replace a populated account.
    await runtime.restoreNativeFinancialBackup(archive,actor,recoveryKey)
    await runtime.restoreNativeFinancialBackup(archive,actor,recoveryKey)
    expect(await readRows(facts)).toEqual(facts.rows)
    await runtime.enrollVerifiedCentralIdentity(other,display)
    expect(await call<unknown[]>('listOrganizations',{})).toEqual([])
    await expect(runtime.exportNativeFinancialBackup(recoveryKey,actor)).rejects.toThrow('ANDROID_LOCAL_ACTOR_CHANGED')
    await expect(runtime.restoreNativeFinancialBackup(archive,other,recoveryKey)).rejects.toThrow()
    await runtime.enrollVerifiedCentralIdentity(actor,display)
    expect(await readRows(facts)).toEqual(facts.rows)
    if (phase==='verify') {
      // Write an actual new combined command in the candidate; the exact old
      // source must subsequently reopen and read both original and new records.
      const occurredAt='2026-12-20'
      const bill={organizationId:facts.organizationId,partyId:facts.sellerId,occurredAt,
        expectedStatus:'NEW',expectedVersion:0,dispatchQuantity:'10',morningReturnQuantity:'0',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionPaise:'0'}
      const combined=writeCommand('saveDailySellerWithReceipt',{bill,receipt:{totalAmountPaise:'1000',methodSplit:{cashPaise:'1000'}}})
      await runtime.nativeLocalRequest('lottery',combined)
      const updated=await readRows(facts)
      expect(updated.filter(row=>facts.rows.some(old=>old.id===row.id))).toEqual(facts.rows)
      expect(updated.reduce((total,row)=>total+BigInt(row.amount),0n)).toBe(220600n)
      await runtime.nativeLocalRequest('lottery',combined)
      expect(await readRows(facts)).toEqual(updated)
      const newer=await call<LotteryWorkspace>('getWorkspace',{organizationId:facts.organizationId})
      const statement=partyStatement(newer,facts.sellerId,date,occurredAt)
      expect(statement.opening).toBe('50000');expect(statement.balance).toBe('270600')
      writeFileSync(rollbackPath,JSON.stringify({rows:updated,statement}),{mode:0o600})
    }
  } finally{
    connection.db.close();vi.unstubAllGlobals();vi.resetModules()
    if(phase==='self')rmSync(dir,{recursive:true,force:true})
  }
},30000)
