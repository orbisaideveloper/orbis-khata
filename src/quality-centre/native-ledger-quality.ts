import { exerciseBooks } from './native-books'
import { recoveryKeyBytes } from '../sync/account-recovery'
import { openDailyLedger } from '../daily-ledger/repository'
import { summarize, type Command, type Entry } from '../daily-ledger/journal'
import { sha256 } from '../daily-ledger/backup'
import { classifyQuarantinedContent } from './native-history-forensics'
import type { NativePhase } from './native-diagnostics'
import { generateFinancialBackupKey } from '../sync/financial-backup'
import type { SqlitePort } from '../local-db/sqlite-repository'
import type { NativeRecordCodec } from '../offline-integration/native-transactional-sync-store'

type Run = { owner: string; seed: number; digest: string | null }
type Open = (slot: 'source' | 'restore') => Promise<SqlitePort>
const date = '2026-10-30'
const ordered = (rows: readonly Entry[]) => [...rows].sort((a,b)=>a.command.id.localeCompare(b.command.id))
const digest = (rows: readonly Entry[]) => sha256(JSON.stringify(ordered(rows)))
function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}
async function rejects(work: () => Promise<unknown>, code: string) {
  try { await work() } catch(error) {
    check(error instanceof Error && error.message === code, 'QA_EXPECTED_REJECTION_MISMATCH')
    return
  }
  throw new Error('QA_EXPECTED_REJECTION_MISSING')
}

/** Runs the actual Daily Ledger repository only on two fixed, disposable QA SQLCipher books.
 * The injection is testable on host SQLite; only the native wrapper can attest SQLCipher.
 * No live actor, account, network, primary DB or credential provisioning is allowed.
 */
export async function exerciseLedgerQuality(open: Open, codec: NativeRecordCodec, seed: number, guard: () => void, phase:(step:NativePhase)=>void=()=>{}) {
  check(Number.isInteger(seed) && seed >= 0 && seed <= 10000,'QA_SEED_INVALID')
  phase('source-open')
  let source = await open('source')
  phase('history')
  await source.run('CREATE TABLE IF NOT EXISTS oqe_ledger_run_v1 (owner TEXT PRIMARY KEY, seed INTEGER NOT NULL, digest TEXT)')
  const old = await source.all<Run>('SELECT owner,seed,digest FROM oqe_ledger_run_v1 ORDER BY rowid')
  check(old.length < 100,'QA_NATIVE_HISTORY_FULL')
  // Partial runs stay quarantined (never deleted, replayed or treated as a success).
  const completed = old.filter(prior=>prior.digest!==null)
  const quarantinedRuns = old.length-completed.length
  const previousRestore = old.length ? await open('restore') : null
  for (const prior of completed) {
    guard()
    const ledger=await openDailyLedger(source,codec,prior.owner,guard)
    check(await digest(await ledger.list())===prior.digest,'QA_NATIVE_PREVIOUS_RUN_CHANGED')
    if(previousRestore){
      const restored=await openDailyLedger(previousRestore,codec,prior.owner,guard)
      check(await digest(await restored.list())===prior.digest,'QA_NATIVE_PREVIOUS_RESTORE_CHANGED')
    }
  }
  // Old missing receipts are inspected in place without issuing another financial
  // command, changing the existing digest, or promoting historical execution.
  const quarantineEvidence=[]
  for(const prior of old.filter(row=>row.digest===null)){
    guard()
    check(previousRestore,'QA_NATIVE_PREVIOUS_RESTORE_CHANGED')
    const original=await openDailyLedger(source,codec,prior.owner,guard)
    const destination=await openDailyLedger(previousRestore,codec,prior.owner,guard)
    const sourceRows=await original.list(),restoreRows=await destination.list()
    const sourceDigest=await digest(sourceRows),restoreDigest=await digest(restoreRows)
    const disposition=classifyQuarantinedContent(prior.seed,sourceRows,restoreRows,sourceDigest,restoreDigest)
    // Independently verify the existing sealed journal/outbox and backup contract.
    const key=generateFinancialBackupKey()
    try{
      await original.verifyBackup(await original.exportBackup(key),key)
      await destination.verifyBackup(await destination.exportBackup(key),key)
    }finally{key.fill(0)}
    check(await digest(await original.list())===sourceDigest&&await digest(await destination.list())===restoreDigest,'QA_NATIVE_QUARANTINE_CHANGED')
    quarantineEvidence.push({seed:prior.seed,sourceRows:sourceRows.length,restoreRows:restoreRows.length,sourceDigest,restoreDigest,
      disposition,originalReceipt:'MISSING',historicalExecution:'INCOMPLETE',journalAndOutbox:'VERIFIED_NOW'})
  }
  const verifiedQuarantineContent=quarantineEvidence.filter(row=>row.disposition==='COMPLETE_CONTENT_VERIFIED').length
  phase('reserve')
  const owner=crypto.randomUUID(), foreign=crypto.randomUUID()
  const ledger=await openDailyLedger(source,codec,owner,guard)
  check((await ledger.list()).length===0,'QA_NATIVE_OWNER_COLLISION')
  guard()
  check((await source.run('INSERT INTO oqe_ledger_run_v1(owner,seed,digest) VALUES(?,?,NULL)',[owner,seed])).changes===1,'QA_NATIVE_RESERVE_FAILED')
  const head = {version:1,date,note:'OQE synthetic only'} as const
  const income={...head,id:crypto.randomUUID(),kind:'income',wallet:'cash',amountMinor:String(10000+3*seed)} as const
  const expense={...head,id:crypto.randomUUID(),kind:'expense',wallet:'cash',amountMinor:String(2000+seed)} as const
  const reversal = (originalId:string): Command => ({...head,id:crypto.randomUUID(),kind:'reversal',originalId})
  phase('save')
  await ledger.save(income)
  await ledger.save(expense)
  await ledger.save(income)
  await rejects(()=>ledger.save({...income,amountMinor:String(10001+3*seed)}),'DAILY_RETRY_CONFLICT')
  check((await ledger.list()).length===2,'QA_NATIVE_DUPLICATE_OR_MISSING')
  phase('edit')
  const edited = {...expense,id:crypto.randomUUID(),correctionOf:expense.id,amountMinor:String(1500+seed)}
  await ledger.save(reversal(expense.id))
  await ledger.save(edited)
  check(summarize(await ledger.list(),date).balance.cash===BigInt(income.amountMinor)-BigInt(edited.amountMinor),'QA_NATIVE_EDIT_BALANCE')
  phase('delete')
  await ledger.save(reversal(edited.id))
  const before = await ledger.list()
  check(before.length===5 && summarize(before,date).balance.cash===BigInt(income.amountMinor),'QA_NATIVE_DELETE_BALANCE')
  phase('rollback')
  const rollbackPort:SqlitePort={...source,run:async(sql,params)=>{
    if(sql.startsWith('INSERT INTO personal_ledger_outbox_v1'))throw new Error('QA_INJECTED_ROLLBACK')
    return source.run(sql,params)
  }}
  const faulted=await openDailyLedger(rollbackPort,codec,owner,guard)
  await rejects(()=>faulted.save({...income,id:crypto.randomUUID()}),'QA_INJECTED_ROLLBACK')
  check(await digest(await ledger.list())===await digest(before),'QA_NATIVE_ROLLBACK_CHANGED')
  // Bounded idempotency stress, no new finance rows.
  for(let repeat=0;repeat<5;repeat++){guard();await ledger.save(income)}
  check(await digest(await ledger.list())===await digest(before),'QA_NATIVE_STRESS_CHANGED')
  phase('security')
  const other=await openDailyLedger(source,codec,foreign,guard)
  check((await other.list()).length===0,'QA_NATIVE_FOREIGN_READ')
  await rejects(()=>other.save(reversal(income.id)),'DAILY_REVERSAL_INVALID')
  check(await digest(await ledger.list())===await digest(before),'QA_NATIVE_FOREIGN_WRITE')
  const expected=await digest(before)
  phase('reopen')
  source=await open('source')
  const reopened=await openDailyLedger(source,codec,owner,guard)
  check(await digest(await reopened.list())===expected,'QA_NATIVE_REOPEN_CHANGED')
  phase('backup')
  const key=generateFinancialBackupKey()
  const backupChecks:{id:string;expected:string;actual:string}[]=[]
  function observe(id:string,want:string,actual:string){
    check(want===actual,'QA_NATIVE_PREVIEW_MISMATCH')
    backupChecks.push({id,expected:want,actual})
  }
  try {
    const archive=await reopened.exportBackup(key)
    const manifest=await reopened.verifyBackup(archive,key)
    const decoded=recoveryKeyBytes(Array.from(key,n=>n.toString(16).padStart(2,'0')).join(''))
    try {
      observe('code-roundtrip','true',String(decoded.every((n,i)=>n===key[i])))
    } finally { decoded.fill(0) }
    phase('restore')
    const target=await open('restore')
    const restored=await openDailyLedger(target,codec,owner,guard)
    check((await restored.list()).length===0,'QA_NATIVE_RESTORE_COLLISION')
    const unrelated=await openDailyLedger(target,codec,foreign,guard)
    await rejects(()=>unrelated.restoreBackup(archive,key),'FINANCIAL_BACKUP_CONTENT_INVALID')
    check((await unrelated.list()).length===0,'QA_NATIVE_FOREIGN_RESTORE')
    const preview=await restored.previewRestore(archive,key)
    check(preview.toRestore===5 && preview.newerLocalRows===0,'QA_NATIVE_PREVIEW_MISMATCH')
    observe('verified-preview','5:true',preview.toRestore+':'+String(JSON.stringify(preview.manifest)===JSON.stringify(manifest)))
    observe('foreign-denied','0',String((await unrelated.list()).length))
    observe('preview-no-write','0',String((await restored.list()).length))
    const damaged=archive.slice()
    damaged[0]^=1
    await rejects(()=>restored.restoreBackup(damaged,key),'FINANCIAL_BACKUP_ARCHIVE_INVALID')
    observe('invalid-file-no-write','0',String((await restored.list()).length))
    await rejects(()=>restored.restoreBackup(archive,key.slice(1)),'FINANCIAL_BACKUP_KEY_INVALID')
    observe('invalid-key-no-write','0',String((await restored.list()).length))
    let cancelled=false
    const staged=await openDailyLedger(target,codec,owner,()=>{
      guard()
      if(cancelled)throw new Error('QA_CANCELLED')
    })
    await staged.previewRestore(archive,key)
    cancelled=true
    await rejects(()=>staged.restoreBackup(archive,key),'QA_CANCELLED')
    observe('cancel-no-write','0',String((await restored.list()).length))
    const result=await restored.restoreBackup(archive,key)
    check(result.inserted===5 && await digest(await restored.list())===expected,'QA_NATIVE_RESTORE_CHANGED')
    const again=await restored.restoreBackup(archive,key)
    check(again.inserted===0 && again.alreadyPresent===5,'QA_NATIVE_RESTORE_DUPLICATE')
    observe('restore-and-retry','5:0',result.inserted+':'+again.inserted)
    const destinationReopened=await openDailyLedger(await open('restore'),codec,owner,guard)
    check(await digest(await destinationReopened.list())===expected,'QA_NATIVE_RESTORED_REOPEN_CHANGED')
  } finally { key.fill(0) }
  phase('receipt')
  guard()
  check((await source.run('UPDATE oqe_ledger_run_v1 SET digest=? WHERE owner=? AND digest IS NULL',[expected,owner])).changes===1,'QA_NATIVE_RECEIPT_NOT_SAVED')
  // A receipt is only accepted after close/reopen, not just on the writing handle.
  phase('receipt-reopen')
  source=await open('source')
  phase('receipt-readback')
  const receipt=await source.get<{digest:string}>('SELECT digest FROM oqe_ledger_run_v1 WHERE owner=?',[owner])
  check(receipt?.digest===expected,'QA_NATIVE_RECEIPT_READBACK')
  const persisted=await openDailyLedger(source,codec,owner,guard)
  check(await digest(await persisted.list())===expected,'QA_NATIVE_RECEIPT_READBACK')
  let status: 'FAIL'|'INCOMPLETE'|'PASS'='PASS'
  if(quarantineEvidence.some(row=>row.disposition==='DIVERGENT_OR_INVALID'))status='FAIL'
  else if(quarantinedRuns)status='INCOMPLETE'
  const additional=[]
  if(import.meta.env.MODE==='lottery-qa' && import.meta.env.VITE_KHATA_QA_CENTRE==='true'){
    const {exerciseLotteryQuality}=await import('./lottery-quality')
    for(const count of [1,5,10,50]){
      for(const mode of ['batch','burst'] as const){
        guard()
        additional.push(await exerciseLotteryQuality(await open('source'),()=>open('source'),codec,guard,count,mode))
      }
    }
  }
  const books=await exerciseBooks(open,codec,guard)
  if(books.status==='FAIL')status='FAIL'
  return {status,repositoryFixtures:{schema:1,scope:'SYNTHETIC_REPOSITORY_ONLY',authenticatedUi:'NOT_VERIFIED',...books},backupChecks,currentRun:books.status, scope:'ISOLATED_DAILY_LEDGER_REPOSITORY',seed,owner,digest:expected,
    checks:[{id:'save-readback',expected:'2',actual:'2'},{id:'edit-reversal-delete',expected:income.amountMinor,actual:String(summarize(before,date).balance.cash)},
      {id:'close-reopen',expected,actual:expected},{id:'backup-restore-reopen',expected,actual:expected},
      {id:'retry-and-foreign-denial',expected:'REJECTED',actual:'REJECTED'},{id:'transaction-rollback-and-bounded-stress',expected:expected,actual:expected},...additional],verifiedPriorRuns:completed.length,quarantinedRuns,verifiedQuarantineContent,quarantineEvidence,retainedRuns:old.length+1}
}
