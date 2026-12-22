// @vitest-environment node
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect,it } from 'vitest'
import type { SqlitePort } from '../../src/local-db/sqlite-repository'
import { exerciseLedgerQuality } from '../../src/quality-centre/native-ledger-quality'

it('runs the actual repository on two isolated file-backed SQLite books and rejects altered retained history',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'oqe-ledger-host-'))
  const handles=new Map<string,DatabaseSync>()
  const open=async (slot:'source'|'restore'):Promise<SqlitePort>=>{
    handles.get(slot)?.close()
    const sql=new DatabaseSync(join(dir,slot+'.db'),{enableForeignKeyConstraints:true})
    handles.set(slot,sql)
    return {
      async run(statement,params=[]){return {changes:Number(sql.prepare(statement).run(...params).changes)}},
      async get<T extends object>(statement:string,params:Parameters<SqlitePort['get']>[1]=[]){return sql.prepare(statement).get(...params) as T|undefined},
      async all<T extends object>(statement:string,params:Parameters<SqlitePort['all']>[1]=[]){return sql.prepare(statement).all(...params) as T[]},
      async transaction(action){sql.exec('BEGIN');try{const value=await action();sql.exec('COMMIT');return value}catch(error){sql.exec('ROLLBACK');throw error}},
    }
  }
  const codec={
    async seal(plaintext:string,aad:string){return new TextEncoder().encode(JSON.stringify([aad,plaintext]))},
    async unseal(value:Uint8Array,aad:string){const [scope,body]=JSON.parse(new TextDecoder().decode(value));if(scope!==aad)throw Error('WRONG_SCOPE');return body as string},
  }
  try {
    const first=await exerciseLedgerQuality(open,codec,123,()=>{})
    expect(first).toMatchObject({status:'PASS',scope:'ISOLATED_DAILY_LEDGER_REPOSITORY',retainedRuns:1,verifiedPriorRuns:0})
    const second=await exerciseLedgerQuality(open,codec,124,()=>{})
    expect(second).toMatchObject({status:'PASS',retainedRuns:2,verifiedPriorRuns:1})
    expect(second.digest).not.toBe(first.digest)
    const source=await open('source')
    const partial=crypto.randomUUID()
    await source.run('INSERT INTO oqe_ledger_run_v1(owner,seed,digest) VALUES(?,?,NULL)',[partial,125])
    const later=await exerciseLedgerQuality(open,codec,126,()=>{})
    expect(later).toMatchObject({status:'INCOMPLETE',currentRun:'PASS',quarantinedRuns:1,retainedRuns:4,verifiedPriorRuns:2})
    const recheck=await open('source')
    expect(await recheck.get('SELECT digest FROM oqe_ledger_run_v1 WHERE owner=?',[partial])).toEqual({digest:null})
    const restore=await open('restore')
    await restore.run('DELETE FROM personal_ledger_outbox_v1 WHERE owner=?',[first.owner])
    await restore.run('DELETE FROM personal_ledger_journal_v1 WHERE owner=?',[first.owner])
    await expect(exerciseLedgerQuality(open,codec,125,()=>{})).rejects.toThrow('QA_NATIVE_PREVIOUS_RESTORE_CHANGED')
  } finally {for(const sql of handles.values())sql.close();rmSync(dir,{recursive:true,force:true})}
})
