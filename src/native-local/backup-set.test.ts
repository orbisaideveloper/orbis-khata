import { beforeEach, expect, it, vi } from 'vitest'
import { emptyDeviceLocalSnapshot } from '../demo/store'
import { encryptFinancialBackup, inspectFinancialBackup } from '../sync/financial-backup'
import { recoveryKeyBytes } from '../sync/account-recovery'
import { backUpArchiveSet } from './backup-set'
import { exportDailyLedgerArchive, openDailyLedgerArchive, sha256 } from '../daily-ledger/backup'
import { createDailyLedgerDriveWorkflow } from '../daily-ledger/drive-workflow'
import { envelope, normalize, post } from '../daily-ledger/journal'

const daily = vi.hoisted(() => vi.fn())
vi.mock('./daily-drive-workflow', () => ({ nativeDailyDriveWorkflow: () => ({ backup: daily }) }))
const actor = '11111111-1111-7111-8111-111111111111'
const record = { email: 'backup@example.test', key: '12'.repeat(32) }

async function fixture() {
  const snapshot = emptyDeviceLocalSnapshot()
  snapshot.companies.push({ id: 'store', name: 'Synthetic Khata' })
  snapshot.workspaceEvents['android-lottery:state'] = { payload: '', result: { organizations: ['Synthetic Lottery'] } }
  const exportArchive = () => encryptFinancialBackup(actor, snapshot, recoveryKeyBytes(record.key))
  const upload = vi.fn()
  return {
    actor, record, includeDaily: true, silent: false, available: () => true,
    drive: { upload, accountEmail: vi.fn(), hasBackup: vi.fn(), history: vi.fn(), latest: vi.fn() },
    runtime: { exportNativeFinancialBackup: exportArchive, previewNativeFinancialBackup: vi.fn() },
  }
}

beforeEach(() => { daily.mockReset() })

it('preserves verified financial versions after partial failure and resumes without uploading an unchanged version', async () => {
  const options = await fixture()
  daily.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(undefined)
  await expect(backUpArchiveSet(options)).rejects.toThrow('BACKUP_DAILY_INCOMPLETE')
  const prior = options.drive.upload.mock.calls[0][0]
  await expect(backUpArchiveSet({ ...options, previous: prior })).resolves.toBeUndefined()
  expect(daily).toHaveBeenCalledTimes(2)
  expect(options.drive.upload).toHaveBeenCalledOnce()
})

it('refuses to advance Daily Ledger after failed financial readback or an interrupted owner session', async () => {
  const options = await fixture()
  options.drive.upload.mockRejectedValueOnce(new Error('DRIVE_BACKUP_UPLOAD_UNVERIFIED'))
  await expect(backUpArchiveSet(options)).rejects.toThrow('DRIVE_BACKUP_UPLOAD_UNVERIFIED')
  await expect(backUpArchiveSet({ ...options, available: () => false })).rejects.toThrow('BACKUP_INTERRUPTED')
  expect(options.drive.upload).toHaveBeenCalledOnce()
  expect(daily).not.toHaveBeenCalled()
})

it('does not upload over an unreadable financial archive or one encrypted for another owner', async () => {
  const options = await fixture()
  const wrong = await encryptFinancialBackup('other', emptyDeviceLocalSnapshot(), recoveryKeyBytes(record.key))
  for (const previous of [new Uint8Array([1]), wrong]) {
    await expect(backUpArchiveSet({ ...options, previous })).rejects.toThrow()
  }
  expect(options.drive.upload).not.toHaveBeenCalled()
  expect(daily).not.toHaveBeenCalled()
})

it('retains and independently recovers two authenticated dated archives after the second upload is interrupted', async () => {
  const options = await fixture()
  const key = recoveryKeyBytes(record.key)
  const command = normalize({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', version: 1,
    date: '2026-11-29', note: '', kind: 'income', amountMinor: '725', wallet: 'cash' })
  const entry = post(command)
  const wire = JSON.stringify(envelope(actor, command, entry.postings.length))
  const dailyArchive = await exportDailyLedgerArchive(actor, [{ entry, wire, digest: await sha256(wire) }], key)
  const financialPoint = { id: 'financial-point', createdTime: '2026-11-30T08:00:00Z' }
  const dailyPoint = { id: 'daily-point', createdTime: '2026-11-30T08:15:00Z', size: String(dailyArchive.length) }
  const snapshot = emptyDeviceLocalSnapshot()
  snapshot.companies.push({ id: 'store', name: 'Synthetic Khata' })
  snapshot.entries.push({ company: 'store', id: 'khata-credit-1', party_id: 'buyer', party_name: 'Synthetic Buyer',
    kind: 'sale', effective_date: '2026-11-28', amount_minor: '3100', debit_account: 'receivable',
    credit_account: 'sales', reference: '1', note: '', reversed: false })
  options.runtime.exportNativeFinancialBackup = () => encryptFinancialBackup(actor, snapshot, key)
  let savedFinancial: { version: typeof financialPoint; bytes: Uint8Array<ArrayBuffer> } | undefined
  let savedDaily: { version: typeof dailyPoint; bytes: Uint8Array<ArrayBuffer> } | undefined
  options.drive.upload.mockImplementation(async bytes => { savedFinancial = { version: financialPoint, bytes: bytes.slice() } })
  const uploadPending = vi.fn(async (bytes: Uint8Array<ArrayBuffer>) => {
    savedDaily = { version: dailyPoint, bytes: bytes.slice() }
    return dailyPoint
  }).mockRejectedValueOnce(new Error('offline before second write'))
  const dailyDrive = {
    accountEmail: async () => record.email,
    history: async () => savedDaily ? [savedDaily.version] : [],
    latest: async (version: typeof dailyPoint) => {
      if (savedDaily?.version.id !== version.id) throw new Error('unknown synthetic version')
      return savedDaily.bytes.slice()
    },
    uploadPending,
  }
  const restoreArchive = vi.fn(async (bytes: Uint8Array<ArrayBuffer>, recoveryKey: Uint8Array<ArrayBuffer>, guard: () => void) => {
    guard()
    const restored = await openDailyLedgerArchive(actor, bytes, recoveryKey)
    expect(restored.rows.map(row => row.entry.command.id)).toEqual([command.id])
    expect(restored.rows.flatMap(row => row.entry.postings).map(posting => [posting.account, posting.delta]))
      .toEqual([['cash', '725'], ['income', '-725']])
    guard()
    return { inserted: restored.rows.length, alreadyPresent: 0 }
  })
  const workflow = createDailyLedgerDriveWorkflow({
    authorize: async () => () => {},
    recovery: async () => record,
    connect: async () => dailyDrive,
    exportArchive: async () => dailyArchive.slice(),
    verifyArchive: async (archive, recoveryKey) => (await openDailyLedgerArchive(actor, archive, recoveryKey)).manifest,
    previewRestore: async (archive, recoveryKey) => {
      const opened = await openDailyLedgerArchive(actor, archive, recoveryKey)
      return { manifest: opened.manifest, toRestore: opened.rows.length, newerLocalRows: 0 }
    },
    restoreArchive,
  }, () => true)
  daily.mockImplementation((silent, progress) => workflow.backup(silent, progress))
  await expect(backUpArchiveSet(options)).rejects.toThrow('BACKUP_DAILY_INCOMPLETE')
  expect(savedFinancial?.version).toEqual(financialPoint)
  expect(await workflow.history()).toEqual({ email: record.email, files: [] })
  expect(restoreArchive).not.toHaveBeenCalled()
  const financialBytes = savedFinancial!.bytes.slice()
  const opened = await inspectFinancialBackup(financialBytes, actor, key)
  expect(opened).toEqual(snapshot)
  expect(snapshot.entries.map(voucher => [voucher.id, voucher.debit_account, voucher.credit_account, voucher.amount_minor]))
    .toEqual([['khata-credit-1', 'receivable', 'sales', '3100']])
  await expect(backUpArchiveSet({ ...options, previous: financialBytes })).resolves.toBeUndefined()
  expect(options.drive.upload).toHaveBeenCalledOnce()
  expect(uploadPending).toHaveBeenCalledTimes(2)
  expect(savedFinancial?.bytes).toEqual(financialBytes)
  expect(await workflow.history()).toEqual({ email: record.email, files: [dailyPoint] })
  expect(await workflow.preview(dailyPoint.id, record.email))
    .toMatchObject({ version: dailyPoint, preview: { toRestore: 1, newerLocalRows: 0 } })
  await expect(workflow.confirmRestore()).resolves.toEqual({ inserted: 1, alreadyPresent: 0 })
  expect(restoreArchive).toHaveBeenCalledOnce()
  await expect(openDailyLedgerArchive(actor, financialBytes, key)).rejects.toThrow('FINANCIAL_BACKUP_ARCHIVE_INVALID')
  await expect(inspectFinancialBackup(savedDaily!.bytes, actor, key)).rejects.toThrow('FINANCIAL_BACKUP_ARCHIVE_INVALID')
})
