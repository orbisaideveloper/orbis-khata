// @vitest-environment node
import {openRecordSession} from '../../src/lottery/record-session'
import { expect, it, vi, afterEach } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto'
import { createLocalSqliteRepository, ensureLocalSchema, type SqlitePort } from '../../src/local-db/sqlite-repository'
import type { DeviceLocalSnapshot } from '../../src/demo/store'
import { runLottery } from '../../src/lottery/service'
import { isolatedTableWriter } from '../../src/native-local/lottery-shadow-table'
import { projectChanges, readShadow } from '../../src/native-local/lottery-shadow'

function testCodec() {
  const key=randomBytes(32)
  return {
    async seal(text:string,aad:string) {
      const iv=randomBytes(12)
      const cipher=createCipheriv('aes-256-gcm',key,iv)
      cipher.setAAD(Buffer.from(aad))
      return Buffer.concat([iv,cipher.update(text),cipher.final(),cipher.getAuthTag()])
    },
    async unseal(bytes:Uint8Array,aad:string) {
      const decipher=createDecipheriv('aes-256-gcm',key,bytes.slice(0,12))
      decipher.setAAD(Buffer.from(aad))
      decipher.setAuthTag(bytes.slice(-16))
      return Buffer.concat([decipher.update(bytes.slice(12,-16)),decipher.final()]).toString()
    },
  }
}
afterEach(()=>{vi.unstubAllGlobals()})
const actor='11111111-1111-4111-8111-111111111111'
const key='android-lottery:state'
const command=(method:string,payload:Record<string,unknown>)=>({method,payload,operationId:crypto.randomUUID()})
async function setup() {
  vi.stubGlobal('sessionStorage',{})
  const {emptyDeviceLocalSnapshot}=await import('../../src/demo/store')
  const sql=new DatabaseSync(':memory:')
  const codec=testCodec()
  let active=true
  let full=false
  let commits=0
  const db:SqlitePort={
    async run(q,p=[]){return {changes:Number(sql.prepare(q).run(...p).changes)}},
    async get<T extends object>(q:string,p:Parameters<SqlitePort['get']>[1]=[]){return sql.prepare(q).get(...p) as T|undefined},
    async all<T extends object>(q:string,p:Parameters<SqlitePort['all']>[1]=[]){return sql.prepare(q).all(...p) as T[]},
    async transaction(action){
      sql.exec('BEGIN')
      try {
        const result=await action()
        if(full)throw Error('SQLITE_FULL')
        sql.exec('COMMIT')
        commits++
        return result
      } catch(error){sql.exec('ROLLBACK');throw error}
    },
  }
  await ensureLocalSchema(db)
  const org=await runLottery({},command('createOrganization',{name:'Isolated fixture'}),actor)
  const company=org.result.id as string
  await createLocalSqliteRepository(db).registerScope(actor,company,new Date().toISOString())
  const scope={actor,company,codec,db,assertActive(){if(!active)throw Error('ACTOR_CHANGED')}}
  const v2=emptyDeviceLocalSnapshot()
  let state=org.state
  const commands=[]
  for(let i=0;i<10;i++){
    const seller=await runLottery(state,command('createParty',{organizationId:company,name:'Seller '+i,partyType:'SELLER',ticketRatePaise:'1000'}),actor)
    state=seller.state
    const bill={organizationId:company,partyId:seller.result.id,occurredAt:'2026-10-30',dispatchQuantity:'10',
      morningReturnQuantity:'0',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionPaise:'0',expectedStatus:'NEW',expectedVersion:0}
    commands.push(command('saveDailySellerWithReceipt',{bill,receipt:{totalAmountPaise:'200',methodSplit:{cashPaise:'200'}}}))
  }
  v2.workspaceEvents[key]={payload:'',result:state}
  // A sealed fixture checkpoint for transaction parity, never the production DB.
  sql.exec('CREATE TABLE fixture(id INTEGER PRIMARY KEY, body BLOB)')
  const checkpoint={
    async write(snapshot:DeviceLocalSnapshot,revision:number){
      const body=await codec.seal(JSON.stringify({v2:snapshot,revision}),'fixture')
      sql.prepare('INSERT OR REPLACE INTO fixture VALUES(1,?)').run(body)
    },
    async read(){
      const row=sql.prepare('SELECT body FROM fixture').get() as {body:Uint8Array}
      return JSON.parse(await codec.unseal(row.body,'fixture')) as {v2:DeviceLocalSnapshot;revision:number}
    },
  }
  await checkpoint.write(v2,0)
  commits=0
  return {sql,scope,commands,checkpoint,save:isolatedTableWriter(scope,checkpoint),commits:()=>commits,
    switchActor:()=>{active=false},diskFull:(value:boolean)=>{full=value}}
}

it('one explicit table transaction yields ten scoped exact receipts and the canonical posted books',async()=>{
  const f=await setup()
  try {
    const answers=await f.save(f.commands)
    expect(f.commits()).toBe(1)
    expect(answers.map(x=>x.id)).toEqual(f.commands.map(x=>x.operationId))
    const {v2,revision}=await f.checkpoint.read()
    expect(revision).toBe(10)
    for(const answer of answers){
      const receipt=await readShadow(f.scope,'receipt',answer.id)
      expect(receipt?.value).toEqual(v2.workspaceEvents['android-lottery:receipt:'+answer.id].payload
        ? {request:v2.workspaceEvents['android-lottery:receipt:'+answer.id].payload,result:answer.result}:null)
      expect(await readShadow(f.scope,'journal',answer.id)).toBeDefined()
    }
    const state=v2.workspaceEvents[key].result as Record<string,{id:string}[]>
    const rows=f.sql.prepare("SELECT object_type,object_id FROM local_snapshots WHERE object_type LIKE 'shadow1-foundation%'").all()
    expect(rows.length).toBeGreaterThan(20)
    for(const row of rows){
      const model=String(row.object_type).slice('shadow1-'.length)
      const id=String(row.object_id)
      expect((await readShadow(f.scope,model,id))?.value).toEqual(state[model].find(x=>x.id===id))
    }
    const workspace=(await runLottery(state,{method:'getWorkspace',payload:{organizationId:f.scope.company}},actor)).result
    expect(workspace.sales).toHaveLength(10)
    expect(workspace.payments).toHaveLength(10)
    expect(workspace.summary.stock.closing).toBe('-100')
    expect((await f.save(f.commands)).every(x=>x.replay)).toBe(true)
    expect((await f.checkpoint.read()).revision).toBe(10)
    await expect(f.save([{...f.commands[1],operationId:f.commands[0].operationId}])).rejects.toThrow('IDEMPOTENCY_CONFLICT')
    expect(f.sql.prepare('SELECT * FROM local_outbox').all()).toEqual([])
  } finally {f.sql.close()}
})

it('rejects burst overflow, scope mismatch and aborted commits, then retries without loss',async()=>{
  const f=await setup()
  try {
    const before=await f.checkpoint.read()
    f.diskFull(true)
    await expect(f.save(f.commands.slice(0,2))).rejects.toThrow('SQLITE_FULL')
    expect(await f.checkpoint.read()).toEqual(before)
    expect(await readShadow(f.scope,'meta','head')).toBeUndefined()
    f.diskFull(false)
    await expect(f.save(Array(51).fill(f.commands[0]))).rejects.toThrow('SHADOW_LIMIT')
    await expect(f.save([command('recordPayment',{organizationId:'other'})])).rejects.toThrow('SHADOW_SCOPE')
    const pending=f.commands.map(c=>f.save([c]))
    await expect(f.save([f.commands[0]])).rejects.toThrow('SHADOW_LIMIT')
    expect(await Promise.all(pending)).toHaveLength(10)
    expect(f.commits()).toBe(10)
    await expect(readShadow({...f.scope,codec:testCodec()},'meta','head')).rejects.toThrow()
    f.sql.exec("UPDATE local_snapshots SET server_version='11' WHERE object_type='shadow1-meta'")
    await expect(f.save([f.commands[0]])).rejects.toThrow()
    f.switchActor()
    await expect(f.save([f.commands[0]])).rejects.toThrow('ACTOR_CHANGED')
  } finally {f.sql.close()}
})

it('binds tombstones to the exact tenant, row and revision',async()=>{
  const f=await setup()
  try {
    const model='foundationAccountingParty',id=crypto.randomUUID()
    const put=(revision:number,organizationId:string|null)=>f.scope.db.transaction(()=>projectChanges(f.scope,revision,
      [{model,id,value:organizationId?{id,organizationId}:null}]))
    await expect(put(1,'other')).rejects.toThrow('SHADOW_TENANT')
    await put(1,f.scope.company)
    await put(2,null)
    expect(await readShadow(f.scope,model,id)).toEqual({version:'2',value:null})
    await expect(put(1,f.scope.company)).rejects.toThrow('SHADOW_VERSION_CONFLICT')
    f.sql.exec('UPDATE local_snapshots SET is_deleted=0')
    await expect(readShadow(f.scope,model,id)).rejects.toThrow()
  } finally {f.sql.close()}
})

it('keeps independent domain rejections separate from the committed parties',async()=>{
  const f=await setup()
  try {
    const rejected=command('finalizeDailySellerEntry',{organizationId:f.scope.company,partyId:'invalid'})
    const results=await f.save([f.commands[0],rejected,f.commands[1]])
    expect(results.map(x=>x.rejected)).toEqual([undefined,'SELLER_FINAL_INVALID',undefined])
    expect(await readShadow(f.scope,'receipt',rejected.operationId)).toBeUndefined()
    expect((await f.checkpoint.read()).revision).toBe(2)
    expect(f.commits()).toBe(1)
  } finally {f.sql.close()}
})

async function incremental(){
  const f=await setup()
  const base=(await f.checkpoint.read()).v2
  const lease={...f.scope,guard:f.scope.assertActive}
  const open=()=>openRecordSession(lease,base,true)
  const read=async (session:Awaited<ReturnType<typeof open>>)=>
    (await runLottery((await session.materialize()).workspaceEvents[key].result,{method:'getWorkspace',payload:{organizationId:lease.company}},actor)).result
  return {...f,base,lease,open,read}
}

it('writes a bounded ten-party delta and one head without serializing, hashing or cloning v2 on Save',async()=>{
  const f=await incremental()
  try {
    f.base.entries=Array.from({length:1000},()=>({memo:'unrelated-v2-sentinel'})) as DeviceLocalSnapshot['entries']
    const session=await f.open()
    const before=f.commits()
    const stringify=vi.spyOn(JSON,'stringify')
    const clone=vi.spyOn(globalThis,'structuredClone')
    const hash=vi.spyOn(crypto.subtle,'digest')
    const seal=vi.spyOn(f.scope.codec,'seal')
    const answers=await session.save(f.commands)
    const events=[...stringify.mock.calls,...clone.mock.calls].map(([arg])=>arg)
    const digests=hash.mock.calls.map(([,data])=>new TextDecoder().decode(data))
    const packets=seal.mock.calls.length
    vi.restoreAllMocks()
    expect(events.some(v=>v&&typeof v==='object'&&('workspaceEvents' in v||'foundationAccountingOrganization' in v))).toBe(false)
    expect(digests).toHaveLength(20)
    expect(digests.filter(text=>text.includes('"previous":'))).toHaveLength(10)
    expect(digests.every(text=>!text.includes('unrelated-v2-sentinel'))).toBe(true)
    expect(packets).toBe(11)
    expect(f.commits()).toBe(before+1)
    const reopened=await f.open()
    expect(await reopened.materialize()).toEqual(await session.materialize())
    const commits=f.commits()
    expect(await reopened.save(f.commands)).toEqual(answers.map(a=>({...a,replay:true})))
    expect(f.commits()).toBe(commits)
    expect((await f.read(reopened)).summary.methodBalances.cashPaise).toBe('2000')
    await expect(session.save([{...f.commands[0],payload:f.commands[1].payload}])).rejects.toThrow('IDEMPOTENCY_CONFLICT')
    await expect(session.materialize()).rejects.toThrow('REOPEN_REQUIRED')
  }finally{vi.restoreAllMocks();f.sql.close()}
})

it('fails closed across disk failure, actor loss, stale heads, conflicting baselines and journal tamper',async()=>{
  const f=await incremental()
  try {
    const session=await f.open()
    const [a,b]=f.commands
    f.diskFull(true)
    const results=await Promise.allSettled([session.save([a]),session.save([b])])
    expect(results.map(x=>x.status)).toEqual(['rejected','rejected'])
    f.diskFull(false)
    const retry=await f.open(),stale=await f.open()
    expect((await f.read(retry)).sales).toHaveLength(0)
    const invalid=command('finalizeDailySellerEntry',{organizationId:f.scope.company,partyId:'invalid'})
    expect((await retry.save([a,invalid,b])).map(x=>x.rejected)).toEqual([undefined,'SELLER_FINAL_INVALID',undefined])
    await expect(stale.save([b])).rejects.toThrow()
    await expect(openRecordSession({...f.lease,codec:testCodec()},f.base)).rejects.toThrow()
    await expect(openRecordSession(f.lease,{...f.base,retired:{bad:true}})).rejects.toThrow()
    expect(f.sql.prepare('SELECT * FROM local_outbox').all()).toEqual([])
    f.sql.exec("DELETE FROM local_snapshots WHERE object_type='lottery-delta-v1' AND server_version='1'")
    await expect(f.open()).rejects.toThrow()
    f.switchActor()
    await expect(retry.save([a])).rejects.toThrow('ACTOR_CHANGED')
  }finally{f.sql.close()}
})

it('isolates queued clicks and replays historical bill correction with a zero receipt exactly once',async()=>{
  const f=await incremental()
  try{
    const session=await f.open()
    const count=f.commits()
    const pending=f.commands.map(c=>session.save([c]))
    await Promise.all(pending)
    expect(f.commits()).toBe(count+10)
    const before=await f.read(session)
    const sale=before.sales[0],payment=before.payments.find((p:{partyId:string})=>p.partyId===sale.partyId)
    const id=crypto.randomUUID()
    const change={method:'correctPartyDay',operationId:id,payload:{organizationId:f.scope.company,partyType:'SELLER',partyId:sale.partyId,
      occurredAt:'2026-10-30',nativeDayOperationId:id,changes:[
        {entityType:'SELLER_SALE',entityId:sale.id,expectedVersion:sale.syncVersion??1,expectedUpdatedAt:sale.updatedAt??sale.createdAt,
          replacement:{dispatchQuantity:'10',morningReturnQuantity:'1',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionPaise:'0'}},
        {entityType:'PAYMENT',entityId:payment.id,expectedVersion:0,expectedUpdatedAt:payment.updatedAt??payment.createdAt,
          replacement:{totalAmountPaise:'0',methodSplit:{cashPaise:'0'}}},
      ]}}
    await session.save([change])
    const fresh=await f.open()
    expect((await fresh.save([change]))[0].replay).toBe(true)
    expect(await fresh.materialize()).toEqual(await session.materialize())
    const after=await f.read(fresh)
    expect(after.summary.methodBalances.cashPaise).toBe('1800')
    expect(after.summary.stock.closing).toBe('-99')
    expect(after.sales).toHaveLength(10)
  }finally{f.sql.close()}
})

it('keeps payment-only receipts distinct and projects the same read-only seller statement after reopen',async()=>{
  const f=await incremental()
  try{
    const {lotteryProjection}=await import('../../src/customer-view/relay/source')
    const session=await f.open()
    const first=f.commands[0]
    await session.save([first])
    const sale=(await f.read(session)).sales[0]
    const scope={module:'lottery' as const,company:f.scope.company,party:sale.partyId,companyName:'Isolated fixture',partyName:'Seller 0'}
    const payment=()=>command('recordPayment',{organizationId:scope.company,partyId:scope.party,occurredAt:'2026-10-30',
      direction:'RECEIPT',totalAmountPaise:'200',methodSplit:{cashPaise:'200'}})
    const commands=[payment(),payment()]
    await session.save(commands)
    const before=lotteryProjection(await f.read(session),scope,true)
    const reopened=await f.open()
    const count=f.commits()
    const pending=Array.from({length:50},()=>reopened.save(commands))
    await expect(reopened.save(commands)).rejects.toThrow('QUEUE_FULL')
    expect((await Promise.all(pending)).flat().every(x=>x.replay)).toBe(true)
    expect(lotteryProjection(await f.read(reopened),scope,true)).toEqual(before)
    expect(before.rows.filter(x=>x.kind!=='opening')).toHaveLength(4)
    expect(f.commits()).toBe(count)
    await expect(reopened.save(Array(51).fill(first))).rejects.toThrow()
    await expect(reopened.save([command('recordPayment',{...commands[0].payload,organizationId:'foreign'})])).rejects.toThrow()
    f.sql.exec("DELETE FROM local_snapshots WHERE object_type='lottery-delta-v1'")
    await expect(openRecordSession(f.lease,f.base)).rejects.toThrow()
  }finally{f.sql.close()}
})

it('rolls back nested create, update and deletion in the private undo store',async()=>{
  const {createLotteryStore,decodeLottery}=await import('../../src/lottery/domain-store')
  const f=await incremental()
  try{
    const store=createLotteryStore(decodeLottery(f.base.workspaceEvents[key].result),()=>new Date(),'undo')
    const before=store.snapshot()
    const party=before.foundationAccountingParty[0]
    const where={id:party.id}
    const table=store.client.foundationAccountingParty
    await expect(store.client.$transaction(async()=>{
      await table.update({where,data:{name:'Changed'}})
      await store.client.$transaction(async()=>{
        await table.delete({where})
        await table.create({data:{...party,id:crypto.randomUUID()}})
      })
      throw Error('ABORT')
    })).rejects.toThrow('ABORT')
    expect(store.snapshot()).toEqual(before)
    expect(store.takeChanges()).toEqual([])
  }finally{f.sql.close()}
})
