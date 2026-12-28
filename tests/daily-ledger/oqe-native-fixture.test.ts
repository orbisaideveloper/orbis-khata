// @vitest-environment node
import {ensureLocalSchema} from '../../src/local-db/sqlite-repository'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect,it,vi } from 'vitest'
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
    vi.stubGlobal('sessionStorage',{})
    vi.stubEnv('MODE','lottery-qa')
    vi.stubEnv('VITE_KHATA_QA_CENTRE','true')
    const port=await open("source")
    await ensureLocalSchema(port)
    const first=await exerciseLedgerQuality(open,codec,123,()=>{})
    expect(first.checks).toContainEqual(expect.objectContaining({id:'lottery-delta-reopen',actual:'10'}))
    vi.unstubAllEnvs()
    expect(first).toMatchObject({status:'PASS',scope:'ISOLATED_DAILY_LEDGER_REPOSITORY',retainedRuns:1,verifiedPriorRuns:0})
    const second=await exerciseLedgerQuality(open,codec,124,()=>{})
    expect(second).toMatchObject({status:'PASS',retainedRuns:2,verifiedPriorRuns:1})
    expect(second.checks.some(row=>row.id==='lottery-delta-reopen')).toBe(false)
    expect(second.digest).not.toBe(first.digest)
    const source=await open('source')
    const partial=crypto.randomUUID()
    await source.run('INSERT INTO oqe_ledger_run_v1(owner,seed,digest) VALUES(?,?,NULL)',[partial,125])
    const later=await exerciseLedgerQuality(open,codec,126,()=>{})
    expect(later).toMatchObject({status:'INCOMPLETE',currentRun:'PASS',quarantinedRuns:1,retainedRuns:4,verifiedPriorRuns:2,verifiedQuarantineContent:0,quarantineEvidence:[{seed:125,sourceRows:0,restoreRows:0,disposition:'EMPTY_RESERVATION',originalReceipt:'MISSING',historicalExecution:'INCOMPLETE'}]})
    const recheck=await open('source')
    expect(await recheck.get('SELECT digest FROM oqe_ledger_run_v1 WHERE owner=?',[partial])).toEqual({digest:null})
    const interruptedSeed=127
    await expect(exerciseLedgerQuality(open,codec,interruptedSeed,()=>{},step=>{if(step==='receipt')throw Error('INJECTED_RECEIPT_FAILURE')})).rejects.toThrow('INJECTED_RECEIPT_FAILURE')
    const recovered=await exerciseLedgerQuality(open,codec,128,()=>{})
    expect(recovered).toMatchObject({status:'INCOMPLETE',currentRun:'PASS',quarantinedRuns:2,verifiedQuarantineContent:1})
    expect(recovered.quarantineEvidence).toContainEqual(expect.objectContaining({seed:127,disposition:'COMPLETE_CONTENT_VERIFIED',sourceRows:5,restoreRows:5,historicalExecution:'INCOMPLETE'}))
    const restore=await open('restore')
    await restore.run('DELETE FROM personal_ledger_outbox_v1 WHERE owner=?',[first.owner])
    await restore.run('DELETE FROM personal_ledger_journal_v1 WHERE owner=?',[first.owner])
    await expect(exerciseLedgerQuality(open,codec,125,()=>{})).rejects.toThrow('QA_NATIVE_PREVIOUS_RESTORE_CHANGED')
  } finally {vi.unstubAllEnvs();vi.unstubAllGlobals();for(const sql of handles.values())sql.close();rmSync(dir,{recursive:true,force:true})}
})

// Separate pure oracle cases are in the quality-centre suite; this regression
// verifies that an interrupted receipt leaves the two real file-backed books.
// Missing execution receipts remain incomplete and must not be silently repaired.
