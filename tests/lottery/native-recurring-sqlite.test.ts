// @vitest-environment node
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, expect, it, vi } from 'vitest'
import type { DeviceLocalSnapshot } from '../../src/demo/store'
import type { SqlitePort } from '../../src/local-db/sqlite-repository'
import { generateFinancialBackupKey, inspectFinancialBackup } from '../../src/sync/financial-backup'
import { runLottery } from '../../src/lottery/service'
import { decodeLottery } from '../../src/lottery/domain-store'

const fixture = vi.hoisted(() => ({ connect: vi.fn(), write: vi.fn() }))
vi.mock('@capacitor-community/sqlite', () => ({ CapacitorSQLite: {}, SQLiteConnection: class {
  async isInConfigEncryption() { return { result: true } }
  async isSecretStored() { return { result: true } }
} }))
vi.mock('@capacitor/core', () => ({ registerPlugin: () => ({ deviceLockStatus: async () => ({ secure: true }), status: async () => ({ nativePlatform: 'android', hardwareBacked: true, secretPresent: true }) }) }))
vi.mock('../../src/local-db/android-sqlcipher-runtime', () => ({ createAndroidSqlcipherRuntime: () => ({}) }))
vi.mock('../../src/local-db/native-cipher-gate', () => ({ openVerifiedAndroidSqlcipher: () => fixture.connect() }))
vi.mock('../../src/offline-integration/android-hardware-codec', () => ({
  createAndroidHardwareRecordCodec: () => ({
    verifyDeviceCredential: async () => true,
    seal: async (plain: string, scope: string) => new TextEncoder().encode(JSON.stringify([scope, plain])),
    unseal: async (sealed: Uint8Array, scope: string) => {
      const [saved, value] = JSON.parse(new TextDecoder().decode(sealed))
      if (saved !== scope) throw new Error('TEST_RECORD_SCOPE_MISMATCH')
      return value
    },
  }),
}))

let directory: string | undefined
let sql: DatabaseSync | undefined
function disk(path: string): SqlitePort {
  const db = new DatabaseSync(path)
  sql = db
  const port: SqlitePort = {
    async run(statement, params = []) {
      if (statement.includes('INSERT INTO local_snapshots') && params[3] === 'account-state') fixture.write()
      return { changes: Number(db.prepare(statement).run(...params).changes) }
    },
    async get<T extends object>(statement: string, params: Parameters<SqlitePort['get']>[1] = []) {
      return db.prepare(statement).get(...params) as T | undefined
    },
    async all<T extends object>(statement: string, params: Parameters<SqlitePort['all']>[1] = []) {
      return db.prepare(statement).all(...params) as T[]
    },
    async transaction(action) {
      db.exec('BEGIN')
      try {
        const value = await action()
        db.exec('COMMIT')
        return value
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
  }
  return port
}

afterEach(() => {
  sql?.close()
  sql = undefined
  if (directory) rmSync(directory, { recursive: true, force: true })
  vi.unstubAllGlobals()
  vi.resetModules()
  fixture.write.mockReset()
})

const actor = '01234567-89ab-7def-8123-456789abcdef'
const anotherActor = '22222222-2222-7222-8222-222222222222'
type Bill = { id: string; billingMonth: string; amountPaise: string; profileId: string }
type Workspace = { expenseBills: Bill[] }

it('commits missing recurring bills to SQLite before exposure and keeps identities across reopen and authenticated export', async () => {
  const memory = new Map<string, string>()
  vi.stubGlobal('sessionStorage', {})
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => memory.set(key, value),
    removeItem: (key: string) => memory.delete(key),
  })
  const Clock = Date
  let time = Clock.parse('2026-09-04T12:00:00.000Z')
  vi.stubGlobal('Date', class FixedDate extends Clock {
    constructor(...args: [string | number] | []) { super(args.length ? args[0] : time) }
    static [Symbol.hasInstance](value: unknown) { return value instanceof Clock }
    static now() { return time }
  })
  directory = mkdtempSync(join(tmpdir(), 'lottery-recurring-'))
  const path = join(directory, 'native.sqlite')
  fixture.connect.mockResolvedValue(disk(path))
  let runtime = await import('../../src/native-local/runtime')
  await runtime.enrollVerifiedCentralIdentity(actor, 'ORB-U-ABCDEFGH')
  const call = <T>(method: string, payload: Record<string, unknown>) =>
    runtime.nativeLocalRequest<T>('lottery', { method, payload, ...(method === 'getWorkspace' ? {} : { operationId: crypto.randomUUID() }) })
  const organization = await call<{ id: string }>('createOrganization', { name: 'Synthetic recurring check' })
  const other = await call<{ id: string }>('createOrganization', { name: 'Other synthetic company' })
  const category = await call<{ id: string }>('createExpenseCategory', { organizationId: organization.id, name: 'Synthetic recurring expense' })
  const profile = await call<{ id: string }>('createExpenseProfile', {
    organizationId: organization.id, categoryId: category.id, name: 'Synthetic monthly', usualAmountPaise: '725', scheduleType: 'MONTHLY',
  })
  const workspace = { organizationId: organization.id }
  const september = (await call<Workspace>('getWorkspace', workspace)).expenseBills
  expect(september).toHaveLength(1)
  const key = generateFinancialBackupKey()
  const unpack = async () => await inspectFinancialBackup(await runtime.exportNativeFinancialBackup(key, actor), actor, key) as DeviceLocalSnapshot
  const initial = await unpack()
  const beforeState = initial.workspaceEvents['android-lottery:state'].result
  time = Clock.parse('2026-10-20T12:00:00.000Z')
  await runtime.enrollVerifiedCentralIdentity(actor, 'ORB-U-ABCDEFGH')
  time = Clock.parse('2026-11-20T12:00:00.000Z')
  const web = await runLottery(beforeState, { method: 'getWorkspace', payload: workspace }, actor, () => new Clock(time))
  expect(web.changes.filter(change => change.model === 'foundationAccountingExpenseBill')).toHaveLength(2)
  await expect(call<Workspace>('getWorkspace', { organizationId: other.id })).resolves.toMatchObject({ expenseBills: [] })
  const partsBefore = sql!.prepare('SELECT hex(sealed_record) AS bytes FROM local_snapshots ORDER BY object_id').all()
  fixture.write.mockImplementationOnce(() => { throw new Error('TEST_SQLITE_WRITE_FAILED') })
  await expect(call<Workspace>('getWorkspace', workspace)).rejects.toThrow('ANDROID_LOCAL_SAVE_UNCERTAIN_REVIEW_LEDGER')
  expect(sql!.prepare('SELECT hex(sealed_record) AS bytes FROM local_snapshots ORDER BY object_id').all()).toEqual(partsBefore)
  const [first, second] = await Promise.all([call<Workspace>('getWorkspace', workspace), call<Workspace>('getWorkspace', workspace)])
  const sorted = (bills: Bill[]) => [...bills].sort((a,b) => a.billingMonth.localeCompare(b.billingMonth))
  const matched = sorted(first.expenseBills)
  expect(sorted(second.expenseBills)).toEqual(matched)
  expect(matched.map(({billingMonth,amountPaise,profileId}) => [billingMonth,amountPaise,profileId])).toEqual([
    ['2026-09','725',profile.id],['2026-10','725',profile.id],['2026-11','725',profile.id],
  ])
  expect(matched[0].id).toBe(september[0].id)
  expect(new Set(matched.map(x => x.id)).size).toBe(3)
  expect(matched.reduce((n,bill) => n + Number(bill.amountPaise), 0)).toBe(2175)
  expect(sorted((web.result as Workspace).expenseBills).map(({billingMonth,amountPaise}) => [billingMonth,amountPaise]))
    .toEqual(matched.map(({billingMonth,amountPaise}) => [billingMonth,amountPaise]))
  const payload = await runtime.exportNativeFinancialBackup(key, actor)
  const archive = await unpack()
  const saved = archive.workspaceEvents['android-lottery:state'].result
  expect(saved).toHaveProperty('foundationAccountingExpenseBill')
  expect((saved as { foundationAccountingExpenseBill: Bill[] }).foundationAccountingExpenseBill.map(x => x.id).sort())
    .toEqual(matched.map(x => x.id).sort())
  sql!.close()
  sql = undefined
  vi.resetModules()
  fixture.connect.mockResolvedValue(disk(path))
  runtime = await import('../../src/native-local/runtime')
  await runtime.restoreNativeOfflineIdentity()
  fixture.write.mockClear()
  const reopened = await call<Workspace>('getWorkspace', workspace)
  expect(sorted(reopened.expenseBills)).toEqual(matched)
  expect(fixture.write).not.toHaveBeenCalled()
  await runtime.enrollVerifiedCentralIdentity(anotherActor, 'ORB-U-ABCDEFGH')
  await expect(runtime.exportNativeFinancialBackup(key, actor)).rejects.toThrow('ANDROID_LOCAL_ACTOR_CHANGED')
  await expect(runtime.nativeLocalRequest('lottery', { method: 'listOrganizations', payload: {} })).resolves.toEqual([])
  await expect(runtime.restoreNativeFinancialBackup(payload, anotherActor, key)).rejects.toThrow()
  await expect(runtime.nativeLocalRequest('lottery', { method: 'listOrganizations', payload: {} })).resolves.toEqual([])

  sql!.close()
  sql = undefined
  vi.resetModules()
  fixture.connect.mockResolvedValue(disk(join(directory, 'restored.sqlite')))
  runtime = await import('../../src/native-local/runtime')
  await runtime.enrollVerifiedCentralIdentity(actor, 'ORB-U-ABCDEFGH')
  await runtime.restoreNativeFinancialBackup(payload, actor, key)
  expect(sorted((await call<Workspace>('getWorkspace', workspace)).expenseBills)).toEqual(matched)
  await runtime.restoreNativeFinancialBackup(payload, actor, key)
  time = Clock.parse('2026-12-15T12:00:00.000Z')
  await runtime.enrollVerifiedCentralIdentity(actor, 'ORB-U-ABCDEFGH')
  time = Clock.parse('2027-01-10T12:00:00.000Z')
  const january = sorted((await call<Workspace>('getWorkspace', workspace)).expenseBills)
  expect(january.slice(0, 3)).toEqual(matched)
  expect(january.slice(3).map(x => [x.billingMonth,x.amountPaise])).toEqual([['2026-12','725'],['2027-01','725']])
  expect(january.reduce((n,bill) => n + Number(bill.amountPaise), 0)).toBe(3625)
  expect(sorted((await call<Workspace>('getWorkspace', workspace)).expenseBills)).toEqual(january)
})

it('preserves the archived party, bills and opening balance through native SQLite reopen and encrypted backup export', async () => {
  const local = new Map<string,string>()
  vi.stubGlobal('sessionStorage', {})
  vi.stubGlobal('localStorage', {
    getItem:(key:string)=>local.get(key) ?? null,
    setItem:(key:string,value:string)=>local.set(key,value),
    removeItem:(key:string)=>local.delete(key),
  })
  directory = mkdtempSync(join(tmpdir(), 'lottery-inactive-'))
  const path = join(directory,'native.sqlite')
  fixture.connect.mockResolvedValue(disk(path))
  let runtime = await import('../../src/native-local/runtime')
  await runtime.enrollVerifiedCentralIdentity(actor,'ORB-U-ABCDEFGH')
  const call = <T>(method:string,payload:Record<string,unknown>) => runtime.nativeLocalRequest<T>(
    'lottery',{method,payload,...(method==='getWorkspace'?{}:{operationId:crypto.randomUUID()})},
  )
  const { id:organizationId }=await call<{id:string}>('createOrganization',{name:'Local owner'})
  const { id:partyId }=await call<{id:string}>('createParty',{organizationId,name:'Old customer',partyType:'CUSTOMER',
    openingBalancePaise:'1234',openingBalanceDate:'2026-10-29'})
  const payload={organizationId,partyId,occurredAt:'2026-10-30',quantity:'2',unitRatePaise:'1000',receivedPaise:'0'}
  await call('recordCustomerBill',payload)
  const before=await call<{customerBills:unknown[]}>('getWorkspace',{organizationId})
  await call('setPartyActive',{organizationId,partyId,active:false})
  await expect(call('recordCustomerBill',payload)).rejects.toThrow('PARTY_NOT_FOUND')
  const scope={module:'lottery' as const,company:organizationId,party:partyId,companyName:'Local owner',partyName:'Old customer'}
  const projection=await runtime.readNativeStatementSource(actor,scope)
  expect(projection.scope).toEqual(scope)
  expect(projection.rows.map(row=>row.amount).sort()).toEqual(['1234','2000'])
  await expect(runtime.readNativeStatementSource(anotherActor,scope)).rejects.toThrow('ANDROID_LOCAL_ACTOR_CHANGED')
  await expect(runtime.readNativeStatementSource(actor,{...scope,party:crypto.randomUUID()})).rejects.toThrow()
  const key=generateFinancialBackupKey()
  const saved=await inspectFinancialBackup(await runtime.exportNativeFinancialBackup(key,actor),actor,key) as DeviceLocalSnapshot
  expect(decodeLottery(saved.workspaceEvents['android-lottery:state'].result)).toMatchObject({
    foundationAccountingParty:[{id:partyId,status:'ARCHIVED',openingBalancePaise:1234n}],
  })
  sql!.close();sql=undefined
  vi.resetModules()
  fixture.connect.mockResolvedValue(disk(path))
  runtime=await import('../../src/native-local/runtime')
  await runtime.restoreNativeOfflineIdentity()
  await expect(call('getWorkspace',{organizationId})).resolves.toMatchObject({
    parties:[], archivedParties:[{id:partyId,status:'ARCHIVED'}], customerBills:before.customerBills,
  })
  await call('setPartyActive',{organizationId,partyId,active:true})
  await expect(call('getWorkspace',{organizationId})).resolves.toMatchObject({
    parties:[{id:partyId,status:'ACTIVE'}], archivedParties:[], customerBills:before.customerBills,
  })
})

it('keeps staged changes invisible until commit, survives disk failure and acknowledges each queued operation exactly once', async()=>{
  vi.stubGlobal('sessionStorage',{})
  const local=new Map<string,string>()
  vi.stubGlobal('localStorage',{getItem:(k:string)=>local.get(k)??null,setItem:(k:string,v:string)=>local.set(k,v),removeItem:(k:string)=>local.delete(k)})
  directory=mkdtempSync(join(tmpdir(),'lottery-stage-'))
  const path=join(directory,'stage.sqlite')
  fixture.connect.mockResolvedValue(disk(path))
  let runtime=await import('../../src/native-local/runtime')
  const store=await import('../../src/demo/store')
  await runtime.enrollVerifiedCentralIdentity(actor,'ORB-U-ABCDEFGH')
  const call=(input:unknown)=>runtime.nativeLocalRequest('lottery',input)
  const create=(name:string)=>({method:'createOrganization',payload:{name},operationId:crypto.randomUUID()})
  const before=store.readDeviceLocalSnapshot()
  const first=create('Staged seller ledger')
  const seen:DeviceLocalSnapshot[]=[]
  fixture.write.mockImplementationOnce(()=>{seen.push(store.readDeviceLocalSnapshot());throw Error('SQLITE_FULL')})
  await expect(call(first)).rejects.toThrow('ANDROID_LOCAL_SAVE_UNCERTAIN_REVIEW_LEDGER')
  expect(seen).toEqual([before])
  expect(store.readDeviceLocalSnapshot()).toEqual(before)
  expect(sql!.prepare('SELECT * FROM local_outbox').all()).toHaveLength(0)
  fixture.write.mockClear()
  const inputs=[first,...Array.from({length:9},(_,i)=>create('Queued ledger '+i))]
  const answers=await Promise.all(inputs.map(call))
  expect(fixture.write).toHaveBeenCalledTimes(10)
  await expect(call(first)).resolves.toEqual(answers[0])
  await expect(call({...first,payload:{name:'conflicting'}})).rejects.toThrow('IDEMPOTENCY_CONFLICT')
  expect(fixture.write).toHaveBeenCalledTimes(10)
  sql!.close()
  sql=undefined
  vi.resetModules()
  fixture.connect.mockResolvedValue(disk(path))
  runtime=await import('../../src/native-local/runtime')
  await runtime.restoreNativeOfflineIdentity()
  await expect(Promise.all(inputs.map(call))).resolves.toEqual(answers)
  expect(fixture.write).toHaveBeenCalledTimes(10)
})

it('commits two seller receipts with one v2 header or rolls back every record, then reopens and replays',async()=>{
  vi.stubGlobal('sessionStorage',{})
  const local=new Map<string,string>()
  vi.stubGlobal('localStorage',{getItem:(k:string)=>local.get(k)??null,setItem:(k:string,v:string)=>local.set(k,v),removeItem:(k:string)=>local.delete(k)})
  directory=mkdtempSync(join(tmpdir(),'lottery-checkpoint-'))
  const path=join(directory,'checkpoint.sqlite')
  const db=disk(path)
  fixture.connect.mockResolvedValue(db)
  const runtime=await import('../../src/native-local/runtime')
  const {checkpointTable}=await import('../../src/native-local/lottery-shadow-table')
  const {createAndroidHardwareRecordCodec}=await import('../../src/offline-integration/android-hardware-codec')
  await runtime.enrollVerifiedCentralIdentity(actor,'ORB-U-ABCDEFGH')
  const create=(method:string,payload:object)=>runtime.nativeLocalRequest<{id:string}>('lottery',{method,payload,operationId:crypto.randomUUID()})
  const organizationId=(await create('createOrganization',{name:'Table fixture'})).id
  const commands=[]
  for(const name of ['First','Second']){
    const partyId=(await create('createParty',{organizationId,name,partyType:'SELLER',ticketRatePaise:'100'})).id
    commands.push({method:'saveDailySellerWithReceipt',operationId:crypto.randomUUID(),payload:{
      bill:{organizationId,partyId,occurredAt:'2026-10-30',dispatchQuantity:'10',morningReturnQuantity:'0',dayReturnQuantity:'0',
        eveningReturnQuantity:'0',commissionPaise:'0',expectedStatus:'NEW',expectedVersion:0},
      receipt:{totalAmountPaise:'200',methodSplit:{cashPaise:'200'}}}})
  }
  const make=(port:SqlitePort,api:typeof runtime)=>checkpointTable({actor,company:organizationId,db:port,codec:createAndroidHardwareRecordCodec()},api.withFixtureCheckpoint)
  const save=make(db,runtime)
  const rows=()=>sql!.prepare('SELECT * FROM local_snapshots ORDER BY object_type,object_id').all()
  const before=rows()
  fixture.write.mockImplementationOnce(()=>{throw Error('SQLITE_FULL')})
  await expect(save(commands)).rejects.toThrow('SQLITE_FULL')
  expect(rows()).toEqual(before)
  expect(sql!.prepare('SELECT * FROM local_companies WHERE company_id=?').get(organizationId)).toBeUndefined()
  expect(sql!.prepare('SELECT * FROM local_outbox').all()).toHaveLength(0)
  fixture.write.mockClear()
  const transaction=db.transaction
  db.transaction=async action=>{
    await transaction(action)
    throw Error('TEST_COMMIT_RESPONSE_LOST')
  }
  await expect(save(commands)).rejects.toThrow('TEST_COMMIT_RESPONSE_LOST')
  db.transaction=transaction
  const answers=await save(commands)
  expect(answers.map(a=>a.replay)).toEqual([true,true])
  await expect(save([{...commands[0],payload:commands[1].payload}])).rejects.toThrow('IDEMPOTENCY_CONFLICT')
  expect(fixture.write).toHaveBeenCalledTimes(1)
  const after=rows()
  sql!.close()
  vi.resetModules()
  const reopened=disk(path)
  fixture.connect.mockResolvedValue(reopened)
  const api=await import('../../src/native-local/runtime')
  await api.restoreNativeOfflineIdentity()
  const retry=make(reopened,api)
  const replay=await retry(commands)
  expect(replay).toEqual(answers.map(a=>({...a,replay:true})))
  expect(rows()).toEqual(after)
  const ws=await api.nativeLocalRequest<{sales:unknown[];payments:unknown[];summary:{stock:{closing:string}}}>('lottery',{method:'getWorkspace',payload:{organizationId}})
  expect(ws.sales).toHaveLength(2)
  expect(ws.payments).toHaveLength(2)
  expect(ws.summary.stock.closing).toBe('-20')
  expect(sql!.prepare('SELECT * FROM local_outbox').all()).toHaveLength(0)
  expect(ws.summary).toMatchObject({methodBalances:{cashPaise:'400'}})
  const key=generateFinancialBackupKey()
  const archive=await api.exportNativeFinancialBackup(key,actor)
  sql!.close()
  vi.resetModules()
  const fresh=disk(join(directory,'restore.sqlite'))
  fixture.connect.mockResolvedValue(fresh)
  const restored=await import('../../src/native-local/runtime')
  await restored.enrollVerifiedCentralIdentity(actor,'ORB-U-ABCDEFGH')
  await expect(restored.restoreNativeFinancialBackup(archive,actor,generateFinancialBackupKey())).rejects.toThrow()
  await restored.restoreNativeFinancialBackup(archive,actor,key)
  fixture.write.mockClear()
  for(const [i,command] of commands.entries()){
    expect(await restored.nativeLocalRequest('lottery',command)).toEqual(answers[i].result)
  }
  expect(await restored.nativeLocalRequest('lottery',{method:'getWorkspace',payload:{organizationId}})).toEqual(ws)
  expect(fixture.write).not.toHaveBeenCalled()
  expect(sql!.prepare('PRAGMA foreign_key_check').all()).toEqual([])
  expect(sql!.prepare('PRAGMA integrity_check').get()).toMatchObject({integrity_check:'ok'})
})
