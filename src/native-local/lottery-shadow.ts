// Isolated parity probe only. No enrollment, migration, reader switch or sync.
// The caller owns the transaction and the authoritative v2 checkpoint.
import type { SqlitePort } from '../local-db/sqlite-repository'
import type { LotteryChange } from '../lottery/domain-store'
import models from '../../vendor/foundation-lottery/runtime/model-metadata'

type Codec = {
  seal(text:string, scope:string):Promise<Uint8Array>
  unseal(bytes:Uint8Array, scope:string):Promise<string>
}
export type ShadowScope = {
  db:SqlitePort
  codec:Codec
  actor:string
  company:string
  assertActive:()=>void
}
type Stored = {server_version:string;sealed_record:Uint8Array;is_deleted:number}
type Address = ReturnType<typeof address>

function address(scope:ShadowScope, kind:string, id:string) {
  scope.assertActive()
  const key = [scope.actor,scope.company,'shadow1-'+kind,id]
  if (key.some(v=>!/^[A-Za-z0-9_-]{1,128}$/u.test(v)) || key[2].length>64) throw Error('SHADOW_KEY')
  return {key, aad:(version:string,deleted:number)=>['orbis',...key,version,deleted].join(':')}
}
async function read(scope:ShadowScope, target:Address) {
  const row = await scope.db.get<Stored>(
    'SELECT server_version,sealed_record,is_deleted FROM local_snapshots WHERE actor_id=? AND company_id=? AND object_type=? AND object_id=?',
    target.key)
  if (!row) return
  const text = await scope.codec.unseal(row.sealed_record,target.aad(row.server_version,row.is_deleted))
  const value:unknown = JSON.parse(text)
  if ((value===null)!==Boolean(row.is_deleted)) throw Error('SHADOW_TOMBSTONE')
  return {version:row.server_version,value}
}
export function readShadow(scope:ShadowScope,kind:string,id:string) {
  return read(scope,address(scope,kind,id))
}
async function put(scope:ShadowScope,target:Address,revision:number,value:unknown) {
  const deleted=Number(value===null)
  const version=String(revision)
  const text=JSON.stringify(value)
  if (!text || new TextEncoder().encode(text).length>900_000) throw Error('SHADOW_SIZE')
  const sealed=await scope.codec.seal(text,target.aad(version,deleted))
  scope.assertActive()
  const result=await scope.db.run(
    `INSERT INTO local_snapshots(actor_id,company_id,object_type,object_id,server_version,sealed_record,is_deleted)
     VALUES(?,?,?,?,?,?,?) ON CONFLICT(actor_id,company_id,object_type,object_id)
     DO UPDATE SET server_version=excluded.server_version,sealed_record=excluded.sealed_record,is_deleted=excluded.is_deleted
     WHERE CAST(local_snapshots.server_version AS INTEGER)<CAST(excluded.server_version AS INTEGER)`,
    [...target.key,version,sealed,deleted])
  if (result.changes!==1) throw Error('SHADOW_VERSION_CONFLICT')
}
export async function projectChanges(scope:ShadowScope,revision:number,changes:readonly LotteryChange[]) {
  if (!Number.isSafeInteger(revision)||revision<1) throw Error('SHADOW_REVISION')
  for (const {model,id,value} of changes) {
    if (!Object.hasOwn(models,model)) throw Error('SHADOW_MODEL')
    const target=address(scope,model,id)
    if (value===null) {
      if (!(await read(scope,target))?.value) throw Error('SHADOW_DELETE_MISSING')
    } else if (value.id!==id || (model==='foundationAccountingOrganization'?id:value.organizationId)!==scope.company) {
      throw Error('SHADOW_TENANT')
    }
    await put(scope,target,revision,value)
  }
}

export async function recordOperation(scope:ShadowScope,revision:number,id:string,request:string,result:unknown,changes:readonly LotteryChange[]) {
  if (await readShadow(scope,'receipt',id)) throw Error('SHADOW_REPLAY')
  await projectChanges(scope,revision,changes)
  await put(scope,address(scope,'receipt',id),revision,{request,result})
  // Local evidence only. Never insert shadow commands in local_outbox.
  await put(scope,address(scope,'journal',id),revision,{request,keys:changes.map(c=>[c.model,c.id,c.value===null])})
  await put(scope,address(scope,'meta','head'),revision,{revision,id})
}
