import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { requestDriveRecovery } from '../accounting/api'
import { authClient } from '../auth/client'
import { connectDailyLedgerBackupDrive } from '../sync/drive-backup'
import * as native from '../native-local/runtime'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import AndroidLedgerDrive from './AndroidLedgerDrive'
import { nativeDailyDriveWorkflow } from '../native-local/daily-drive-workflow'
import { createDailyLedgerDriveWorkflow } from './drive-workflow'
import type { Session } from '@supabase/supabase-js'

const owner = '01234567-89ab-7def-8123-456789abcdef'
const email = 'ledger-simulator@example.test'
const stubs = vi.hoisted(() => ({
  backup: vi.fn(),
  history: vi.fn(),
  preview: vi.fn(),
  confirmRestore: vi.fn(),
  cancelRestore: vi.fn(),
}))
vi.mock('./drive-workflow', async importOriginal => {
  const real = await importOriginal<typeof import('./drive-workflow')>()
  return { createDailyLedgerDriveWorkflow: vi.fn(real.createDailyLedgerDriveWorkflow) }
})
vi.mock('../accounting/api', () => ({ requestDriveRecovery: vi.fn() }))
vi.mock('../auth/client', () => ({ authClient: { auth: { getSession: vi.fn() } } }))
vi.mock('../sync/drive-backup', () => ({ connectDailyLedgerBackupDrive: vi.fn() }))
vi.mock('../native-local/runtime', () => ({
  authorizeNativeDailyLedgerRecovery: vi.fn(),
  exportNativeDailyLedgerBackup: vi.fn(),
  verifyNativeDailyLedgerBackup: vi.fn(),
  previewNativeDailyLedgerRestore: vi.fn(),
  restoreNativeDailyLedgerBackup: vi.fn(),
}))
beforeEach(() => {
  localStorage.clear()
  vi.resetAllMocks()
  vi.mocked(createDailyLedgerDriveWorkflow).mockReturnValue(stubs)
})
afterEach(cleanup)
function open(onRestored = vi.fn()) {
  const view = render(<AndroidLedgerDrive owner={owner} language="en" onRestored={onRestored} />)
  screen.getByText('Daily Ledger · Drive history and restore').closest('details')!.open = true
  return view
}

it('keeps the Daily Ledger restore section free of independent upload and schedule controls', () => {
  open()
  expect(screen.getByRole('button', { name: 'Backup history' })).toBeVisible()
  expect(screen.queryByRole('checkbox', { name: 'Automatic backup' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Back up now' })).toBeNull()
})

it('offers explicit confirmation after a preview and refreshes only after restore', async () => {
  const file = { id: 'remote-1', size: '10', createdTime: '2026-11-28T00:00:00Z' }
  stubs.history.mockResolvedValue({ email, files: [file] })
  stubs.preview.mockResolvedValue({ email, version: file, preview: { toRestore: 2, newerLocalRows: 0 } })
  stubs.confirmRestore.mockResolvedValue({ inserted: 2, alreadyPresent: 0 })
  const onRestored = vi.fn()
  open(onRestored)
  expect(screen.queryByRole('button', { name: 'Confirm restore' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Backup history' }))
  fireEvent.click(await screen.findByRole('button', { name: /2026/u }))
  expect(await screen.findByText(/Records to restore/u)).toHaveTextContent('2')
  expect(stubs.preview).toHaveBeenCalledWith(file.id, email)
  expect(stubs.confirmRestore).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Confirm restore' }))
  await vi.waitFor(() => expect(onRestored).toHaveBeenCalledOnce())
  expect(stubs.confirmRestore).toHaveBeenCalledOnce()
})

it('checks the current Central actor before opening Drive, and reauthorizes on restore', async () => {
  const actual = await vi.importActual<typeof import('./drive-workflow')>('./drive-workflow')
  vi.mocked(createDailyLedgerDriveWorkflow).mockImplementation(actual.createDailyLedgerDriveWorkflow)
  const session = (id: string) => ({ data: { session: { user: { id } } as Session }, error: null })
  vi.mocked(authClient!.auth.getSession).mockResolvedValueOnce(session('other-owner')).mockResolvedValue(session(owner))
  const archive = new Uint8Array([1, 2, 3])
  const key = new Uint8Array(32).fill(42)
  const file = { id: 'remote-1', size: '3', createdTime: '2026-11-28T00:00:00Z' }
  const manifest = { version: 1, scope: { orbisIdentityId: owner, scopeId: owner, scopeKind: 'personal_ledger' },
    snapshot: { bytes: 3, sha256: 'a'.repeat(64), journalRows: 1, outboxRows: 1 } } as const
  const recovery = vi.mocked(requestDriveRecovery)
  recovery.mockResolvedValue({ email, key: '2a'.repeat(32) })
  vi.mocked(native.authorizeNativeDailyLedgerRecovery).mockResolvedValue(() => {})
  vi.mocked(native.exportNativeDailyLedgerBackup).mockResolvedValue(archive)
  vi.mocked(native.verifyNativeDailyLedgerBackup).mockResolvedValue(manifest)
  vi.mocked(native.previewNativeDailyLedgerRestore).mockResolvedValue({ manifest, toRestore: 1, newerLocalRows: 0, toRestoreCategories: 0, newerLocalCategories: 0,
    toRestoreCategoryLinks: 0, newerLocalCategoryLinks: 0 })
  vi.mocked(native.restoreNativeDailyLedgerBackup).mockResolvedValue({ inserted: 1, alreadyPresent: 0 })
  const drive = {
    accountEmail: vi.fn(async () => email),
    hasBackup: vi.fn(async () => true),
    history: vi.fn().mockResolvedValueOnce([]).mockResolvedValue([file]),
    uploadPending: vi.fn(async () => file),
    latest: vi.fn(async () => archive.slice()),
  }
  vi.mocked(connectDailyLedgerBackupDrive).mockResolvedValue(drive)

  const restored = vi.fn()
  open(restored)
  const backup = () => nativeDailyDriveWorkflow(owner, () => true).backup(false, vi.fn())
  await expect(backup()).rejects.toThrow('BACKUP_NEEDS_SIGN_IN')
  expect(recovery).not.toHaveBeenCalled()
  expect(drive.uploadPending).not.toHaveBeenCalled()
  await expect(backup()).resolves.toEqual(manifest)
  expect(connectDailyLedgerBackupDrive).toHaveBeenCalledWith(owner, email, false)
  expect(drive.uploadPending).toHaveBeenCalledExactlyOnceWith(archive)
  expect(drive.latest).toHaveBeenCalledExactlyOnceWith(file)
  expect(native.verifyNativeDailyLedgerBackup).toHaveBeenCalledTimes(2)
  expect(native.verifyNativeDailyLedgerBackup).toHaveBeenLastCalledWith(owner, archive, key)
  fireEvent.click(screen.getByRole('button', { name: 'Backup history' }))
  fireEvent.click(await screen.findByRole('button', { name: /2026/u }))
  const confirm = await screen.findByRole('button', { name: 'Confirm restore' })
  expect(native.restoreNativeDailyLedgerBackup).not.toHaveBeenCalled()
  fireEvent.click(confirm)
  await vi.waitFor(() => expect(restored).toHaveBeenCalledOnce())
  expect(native.authorizeNativeDailyLedgerRecovery).toHaveBeenLastCalledWith(owner, true)
  expect(native.restoreNativeDailyLedgerBackup).toHaveBeenCalledExactlyOnceWith(owner, archive, key, expect.any(Function))
})

it('cancels a selected restore without applying any archive', async () => {
  const file = { id: 'daily-old', size: '10', createdTime: '2026-11-28T00:00:00Z' }
  stubs.history.mockResolvedValue({ email, files: [file] })
  stubs.preview.mockResolvedValue({ email, version: file, preview: { toRestore: 2, newerLocalRows: 1 } })
  const onRestored = vi.fn()
  open(onRestored)
  fireEvent.click(screen.getByRole('button', { name: 'Backup history' }))
  fireEvent.click(await screen.findByRole('button', { name: /2026/u }))
  expect(await screen.findByText(/Newer records on the device/u)).toHaveTextContent('1')
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('button', { name: 'Confirm restore' })).toBeNull()
  expect(stubs.confirmRestore).not.toHaveBeenCalled()
  expect(onRestored).not.toHaveBeenCalled()
})

it.each([
  [new Error('BACKUP_NEEDS_RECOVERY_LINK'),'Confirm the existing recovery link in Khata Backup first.'],
  [new Error('DAILY_DRIVE_RESTORE_NEEDED'),'Drive has newer records. Preview them before backing up.'],
  [new Error('ANDROID_DEVICE_CREDENTIAL_REQUIRED'),'Verify with the secure device screen lock.'],
  [new Error('DAILY_BACKUP_HISTORY_CONFLICT'),'The copies differ or have changed. Open a fresh preview.'],
  [new Error('DAILY_DRIVE_PREVIEW_CHANGED'),'The copies differ or have changed. Open a fresh preview.'],
  [{message:'Unverified opaque provider data'},'Not verified. Check your connection and account, then try again.'],
])('explains the restricted Drive restore failure without changing the ledger (%#)',async (reason,expectation)=>{
  stubs.history.mockRejectedValueOnce(reason)
  const restored=vi.fn()
  open(restored)
  fireEvent.click(screen.getByRole('button',{name:'Backup history'}))
  expect(await screen.findByRole('status')).toHaveTextContent(expectation)
  expect(screen.queryByRole('button',{name:'Confirm restore'})).toBeNull()
  expect(stubs.confirmRestore).not.toHaveBeenCalled()
  expect(restored).not.toHaveBeenCalled()
})

it('directs users to a compatible app when a dated archive uses an unsupported format', async () => {
  const file = { id: 'future-format', size: '10', createdTime: '2026-11-28T00:00:00Z' }
  stubs.history.mockResolvedValue({ email, files: [file] })
  stubs.preview.mockRejectedValueOnce(new Error('DAILY_BACKUP_VERSION_UNSUPPORTED'))
  const restored = vi.fn()
  open(restored)
  fireEvent.click(screen.getByRole('button', { name: 'Backup history' }))
  fireEvent.click(await screen.findByRole('button', { name: /2026/u }))
  expect(await screen.findByRole('status')).toHaveTextContent('This backup format is not supported by this app version. Update the app or choose a compatible backup.')
  expect(screen.queryByRole('button', { name: 'Confirm restore' })).toBeNull()
  expect(stubs.confirmRestore).not.toHaveBeenCalled()
  expect(restored).not.toHaveBeenCalled()
})

it('invalidates intermediate Drive history work on unmount rather than requesting a restore',async ()=>{
  let reject!:()=>void
  stubs.history.mockReturnValueOnce(new Promise((_ok,no)=>{reject=()=>no(new Error('DAILY_DRIVE_PREVIEW_CHANGED'))}))
  const restored=vi.fn()
  const {unmount}=open(restored)
  fireEvent.click(screen.getByRole('button',{name:'Backup history'}))
  unmount()
  await act(async()=>reject())
  expect(stubs.confirmRestore).not.toHaveBeenCalled()
  expect(restored).not.toHaveBeenCalled()
})
