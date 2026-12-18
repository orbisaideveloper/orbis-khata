import { describe, expect, it } from 'vitest'
import { financialBackupCodec, generateFinancialBackupKey } from '../sync/financial-backup'
import { exportDailyLedgerArchive, openDailyLedgerArchive, sha256, type BackupRow } from './backup'
import { envelope, normalize, post, type Command } from './journal'
import { shellSummary } from './shell-summary'

const owner = '11111111-1111-4111-8111-111111111111'
const otherOwner = '11111111-1111-4111-8111-111111111112'
const key = generateFinancialBackupKey()
const codec = financialBackupCodec('orbis.khata.daily-ledger.backup.v1')
const initial = {version:1, kind:'income', wallet:'bank', amountMinor:'2000',
  id:'11111111-1111-4111-8111-111111111113',date:'2026-12-08',note:''} as const
const category = {id:'11111111-1111-4111-8111-111111111114',name:'Wholesale',parentId:null,retired:false,revision:1} as const

async function row(command: Command, original?: BackupRow): Promise<BackupRow> {
  const entry = post(normalize(command), original?.entry)
  const wire = JSON.stringify(envelope(owner, entry.command, entry.postings.length))
  return {entry, wire, digest:await sha256(wire)}
}
async function fixtureArchive(snapshot: unknown) {
  const json=JSON.stringify(snapshot)
  const items=(snapshot as {rows?:unknown[]}).rows?.length ?? 0
  return codec.encrypt(owner,{manifest:{version:1,
    scope:{scopeKind:'personal_ledger',orbisIdentityId:owner,scopeId:owner},
    snapshot:{bytes:new TextEncoder().encode(json).length,sha256:await sha256(json),journalRows:items,outboxRows:items}},
  snapshot},key)
}
describe('authenticated Daily Ledger archive recovery',()=>{
  it.each([
    [{schemaVersion:3,protocolVersion:1,rows:[]},'DAILY_BACKUP_VERSION_UNSUPPORTED'],
    [{schemaVersion:1,protocolVersion:2,rows:[]},'DAILY_BACKUP_VERSION_UNSUPPORTED'],
    [{schemaVersion:1,protocolVersion:1,rows:null},'DAILY_BACKUP_MANIFEST_INVALID'],
    [{schemaVersion:2,protocolVersion:1,rows:[],categories:null},'DAILY_BACKUP_CATEGORY_INVALID'],
    [{schemaVersion:2,protocolVersion:1,rows:[],categories:[],assignments:'unknown'},'DAILY_BACKUP_CATEGORY_INVALID'],
    [{schemaVersion:1,protocolVersion:1,rows:[{}]},'DAILY_BACKUP_ROW_INVALID'],
  ])('rejects incompatible or incomplete authenticated snapshots %#',async (snapshot,reason)=>{
    const archive=await fixtureArchive(snapshot)
    await expect(openDailyLedgerArchive(owner,archive,key)).rejects.toThrow(reason)
  })
  it('rejects version 1 with v2-only category assignments instead of silently dropping them',async ()=>{
    const rows=[await row(initial)]
    const archive=await fixtureArchive({schemaVersion:1,protocolVersion:1,rows,
      assignments:[{operationId:initial.id,categoryId:category.id}]})
    await expect(openDailyLedgerArchive(owner,archive,key)).rejects.toThrow('DAILY_BACKUP_CATEGORY_INVALID')
  })
  it('reads historical v2 archives without assignments, retaining the exact owner and journal',async ()=>{
    const rows=[await row(initial)]
    const archive=await fixtureArchive({schemaVersion:2,protocolVersion:1,rows,categories:[category]})
    await expect(openDailyLedgerArchive(owner,archive,key)).resolves.toMatchObject({
      manifest:{scope:{scopeId:owner},snapshot:{journalRows:1,outboxRows:1}},rows,categories:[category],assignments:[],
    })
    await expect(openDailyLedgerArchive(otherOwner,archive,key)).rejects.toThrow('FINANCIAL_BACKUP_CONTENT_INVALID')
    await expect(openDailyLedgerArchive('invalid-scope',archive,key)).rejects.toThrow('DAILY_SCOPE_INVALID')
    await expect(exportDailyLedgerArchive('invalid-scope',rows,key)).rejects.toThrow('DAILY_SCOPE_INVALID')
  })
  it('reopens cash receipts, expenses and partial repayments with exact accounting and owner boundary',async ()=>{
    const now='2026-12-08'
    const base = () => ({version:1 as const,id:crypto.randomUUID(),date:now,note:''})
    const person=await row({...base(),kind:'person',name:'Archive fixture party'})
    const loan=await row({...base(),kind:'borrow',wallet:'cash',personId:person.entry.command.id,amountMinor:'3000'})
    const rows=[
      await row({...base(),kind:'opening',wallet:'cash',amountMinor:'100000',note:'Verified fixture opening cash'}),
      person,loan,
      await row({...base(),kind:'income',wallet:'cash',amountMinor:'1250'}),
      await row({...base(),kind:'expense',wallet:'cash',amountMinor:'525',category:'food'}),
      await row({...base(),kind:'loanRepay',obligationId:loan.entry.command.id,wallet:'cash',amountMinor:'1000'},loan),
    ]
    const archive=await exportDailyLedgerArchive(owner,rows,key)
    const reopened=await openDailyLedgerArchive(owner,archive,key)
    expect(reopened.rows).toEqual(rows)
    expect(shellSummary(reopened.rows.map(item=>item.entry),now,now)).toMatchObject({
      cash:102725n,income:1250n,expense:525n,receivable:0n,payable:2000n,
    })
    await expect(openDailyLedgerArchive(otherOwner,archive,key)).rejects.toThrow('FINANCIAL_BACKUP_CONTENT_INVALID')
  })
  it('never restores two reversals for one original payment',async ()=>{
    const original=await row(initial)
    const reversal={version:1,kind:'reversal',id:crypto.randomUUID(),originalId:initial.id,date:initial.date,note:''} as const
    const rows=[original,await row(reversal,original),await row({...reversal,id:crypto.randomUUID()},original)]
    const archive=await fixtureArchive({schemaVersion:1,protocolVersion:1,rows})
    await expect(openDailyLedgerArchive(owner,archive,key)).rejects.toThrow('DAILY_BACKUP_DUPLICATE')
  })
  it('rejects excessive category records before restoring any journal',async ()=>{
    const categories=Array.from({length:2001},()=>category)
    const archive=await fixtureArchive({schemaVersion:2,protocolVersion:1,rows:[await row(initial)],categories})
    await expect(openDailyLedgerArchive(owner,archive,key)).rejects.toThrow('DAILY_BACKUP_CATEGORY_INVALID')
  })
})
