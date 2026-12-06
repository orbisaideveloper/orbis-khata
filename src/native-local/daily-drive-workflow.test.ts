import { beforeEach, expect, it, vi } from 'vitest'
import { nativeDailyDriveWorkflow } from './daily-drive-workflow'

const ports = vi.hoisted(() => ({
  session: vi.fn(), recovery: vi.fn(), authorize: vi.fn(), connect: vi.fn(),
  export: vi.fn(), verify: vi.fn(), preview: vi.fn(), restore: vi.fn(),
}))
vi.mock('../auth/client', () => ({ authClient: { auth: { getSession: ports.session } } }))
vi.mock('../accounting/api', () => ({ requestDriveRecovery: ports.recovery }))
vi.mock('../sync/drive-backup', () => ({ connectDailyLedgerBackupDrive: ports.connect }))
vi.mock('./runtime', () => ({
  authorizeNativeDailyLedgerRecovery: ports.authorize,
  exportNativeDailyLedgerBackup: ports.export,
  verifyNativeDailyLedgerBackup: ports.verify,
  previewNativeDailyLedgerRestore: ports.preview,
  restoreNativeDailyLedgerBackup: ports.restore,
}))

const owner = '11111111-1111-7111-8111-111111111111'
const expected = { email: 'backup@example.test', key: 'ab'.repeat(32) }
const version = { id: 'daily-copy', size: '3', createdTime: '2026-12-06T00:00:00Z' }
const bytes = new Uint8Array([1, 2, 3])
const manifest = { snapshot: { sha256: 'daily-content', journalRows: 1, outboxRows: 0 } }

beforeEach(() => {
  vi.resetAllMocks()
  ports.session.mockResolvedValue({ data: { session: { user: { id: owner } } } })
  ports.recovery.mockResolvedValue(expected)
  ports.authorize.mockResolvedValue(() => {})
  ports.export.mockResolvedValue(bytes)
  ports.verify.mockResolvedValue(manifest)
  ports.preview.mockResolvedValue({ manifest, toRestore: 1, newerLocalRows: 1 })
  ports.restore.mockResolvedValue({ inserted: 1, alreadyPresent: 0 })
  ports.connect.mockResolvedValue({
    accountEmail: async () => expected.email,
    history: async () => [version],
    latest: async () => bytes,
    uploadPending: async () => version,
  })
})

it('refuses a changed recovery key or a switched Central account before reconnecting to Drive', async () => {
  const workflow = nativeDailyDriveWorkflow(owner, () => true, expected)
  ports.recovery.mockResolvedValueOnce({ ...expected, key: 'bc'.repeat(32) })
  await expect(workflow.backup(true, vi.fn())).rejects.toThrow('KHATA_RECOVERY_LINK_CONFLICT')
  ports.session.mockResolvedValueOnce({ data: { session: { user: { id: 'other' } } } })
  await expect(workflow.backup(true, vi.fn())).rejects.toThrow('BACKUP_NEEDS_SIGN_IN')
  expect(ports.connect).not.toHaveBeenCalled()
})

it('restores an older compatible daily version only after explicit preview and credential confirmation', async () => {
  const workflow = nativeDailyDriveWorkflow(owner, () => true)
  expect((await workflow.history()).files).toEqual([version])
  await expect(workflow.preview(version.id, expected.email)).resolves.toMatchObject({ preview: { newerLocalRows: 1 } })
  expect(ports.restore).not.toHaveBeenCalled()
  workflow.cancelRestore()
  await expect(workflow.confirmRestore()).rejects.toThrow('DAILY_DRIVE_PREVIEW_REQUIRED')
  await workflow.preview(version.id, expected.email)
  await expect(workflow.confirmRestore()).resolves.toEqual({ inserted: 1, alreadyPresent: 0 })
  expect(ports.authorize).toHaveBeenLastCalledWith(owner, true)
  expect(ports.restore).toHaveBeenCalledOnce()
})
