import { beforeEach, expect, it, vi } from 'vitest'
import { emptyDeviceLocalSnapshot } from '../demo/store'
import { encryptFinancialBackup } from '../sync/financial-backup'
import { recoveryKeyBytes } from '../sync/account-recovery'
import { backUpArchiveSet } from './backup-set'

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

beforeEach(() => daily.mockReset())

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
