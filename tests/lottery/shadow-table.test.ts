// @vitest-environment node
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
