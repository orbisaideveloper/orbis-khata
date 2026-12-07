import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { latestDriveBackupSlot, recordDriveBackupConsent, useDriveAutoBackupSetting, useForegroundDriveAutoBackup } from './auto-drive-backup'

const fake = vi.hoisted(() => ({
  actor: '01234567-89ab-7def-8123-456789abcdef',
  recovery: vi.fn(),
  preview: vi.fn(),
  connect: vi.fn(),
  upload: vi.fn(),
  daily: vi.fn(),
  combined: false,
  archive: new Uint8Array([1, 2, 3]),
}))
vi.mock('../auth/client', () => ({
  authClient: { auth: { getSession: async () => ({ data: { session: { user: { id: fake.actor } } } }) } },
}))
vi.mock('../accounting/api', () => ({
  requestDriveRecovery: () => fake.recovery(),
}))
vi.mock('../sync/drive-backup', () => ({ connectBackupDrive: fake.connect }))
vi.mock('../daily-ledger/availability', () => ({ dailyLedgerEnabled: () => fake.combined }))
vi.mock('./daily-drive-workflow', () => ({ nativeDailyDriveWorkflow: () => ({ backup: fake.daily }) }))
vi.mock('./runtime', () => ({
  nativeLocalActor: () => fake.actor,
  previewNativeFinancialBackup: fake.preview,
  exportNativeFinancialBackup: async () => fake.archive,
}))

beforeEach(() => fake.recovery.mockResolvedValue({ email: 'test@example.com', key: 'ab'.repeat(32) }))

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.restoreAllMocks()
  vi.useRealTimers()
  fake.connect.mockReset()
  fake.upload.mockReset()
  fake.daily.mockReset()
  fake.combined = false
})

function mountAutoBackup() {
  return renderHook(() => {
    useForegroundDriveAutoBackup(fake.actor)
    return useDriveAutoBackupSetting(fake.actor)
  })
}

it('uses local midnight and noon and collapses missed slots to the latest one', () => {
  expect(latestDriveBackupSlot(new Date(2026, 10, 17, 9))).toBe(new Date(2026, 10, 17, 0).getTime())
  expect(latestDriveBackupSlot(new Date(2026, 10, 20, 17))).toBe(new Date(2026, 10, 20, 12).getTime())
})

it('waits offline, catches up on reconnect, and uploads the missed slot only once', async () => {
  let online = false
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online)
  fake.connect.mockResolvedValue({ accountEmail: async () => 'test@example.com', hasBackup: async () => false, upload: fake.upload })
  const { result } = mountAutoBackup()
  expect(result.current.on).toBe(true)
  act(() => recordDriveBackupConsent(fake.actor, 'test@example.com'))
  expect(fake.upload).not.toHaveBeenCalled()
  online = true
  act(() => window.dispatchEvent(new Event('online')))
  await waitFor(() => expect(result.current.verifiedAt).toBeGreaterThan(0))
  expect(fake.connect).toHaveBeenCalledWith(fake.actor, 'test@example.com', true)
  expect(fake.upload).toHaveBeenCalledExactlyOnceWith(fake.archive)
  act(() => window.dispatchEvent(new Event('online')))
  expect(fake.connect).toHaveBeenCalledTimes(1)
})

it('shows a missing recovery link and bounds repeated attempts until reconnect', async () => {
  fake.recovery.mockResolvedValue(null)
  const { result } = mountAutoBackup()
  act(() => recordDriveBackupConsent(fake.actor, 'test@example.com'))
  await waitFor(() => expect(result.current.issue).toBe('BACKUP_NEEDS_RECOVERY_LINK'))
  expect(result.current.verifiedAt).toBe(0)
  expect(fake.upload).not.toHaveBeenCalled()
  const attempts = fake.recovery.mock.calls.length
  act(() => window.dispatchEvent(new Event('visibilitychange')))
  expect(fake.recovery).toHaveBeenCalledTimes(attempts)
  fake.recovery.mockResolvedValue({ email: 'test@example.com', key: 'ab'.repeat(32) })
  fake.connect.mockResolvedValue({ accountEmail: async () => 'test@example.com', hasBackup: async () => false, upload: fake.upload })
  act(() => window.dispatchEvent(new Event('online')))
  await waitFor(() => expect(result.current.verifiedAt).toBeGreaterThan(0))
  expect(result.current.issue).toBeNull()
})

it('refuses an automatic upload when the existing archive cannot be verified', async () => {
  fake.preview.mockRejectedValueOnce(new Error('FINANCIAL_BACKUP_CONTENT_INVALID'))
  fake.connect.mockResolvedValue({ accountEmail: async () => 'test@example.com', hasBackup: async () => true, latest: async () => fake.archive, upload: fake.upload })
  const { result } = mountAutoBackup()
  act(() => recordDriveBackupConsent(fake.actor, 'test@example.com'))
  await waitFor(() => expect(result.current.issue).toBe('BACKUP_FAILED'))
  expect(fake.upload).not.toHaveBeenCalled()
  expect(result.current.verifiedAt).toBe(0)
})

it('does not count an older financial-only receipt or a partial attempt as a complete set across restarts', async () => {
  fake.combined = true
  const prefix = 'khata.drive-backup.' + fake.actor + '.'
  localStorage.setItem(prefix + 'verified-at', String(Date.now()))
  localStorage.setItem(prefix + 'completed-slot', String(Date.now()))
  fake.connect.mockResolvedValue({ accountEmail: async () => 'test@example.com', hasBackup: async () => false, upload: fake.upload })
  fake.daily.mockRejectedValueOnce(new Error('interrupted'))
  const first = mountAutoBackup()
  act(() => recordDriveBackupConsent(fake.actor, 'test@example.com'))
  await waitFor(() => expect(first.result.current.issue).toBe('BACKUP_DAILY_INCOMPLETE'))
  expect(first.result.current.verifiedAt).toBe(0)
  expect(localStorage.getItem(prefix + 'set-v2')).toBeNull()
  first.unmount()

  const second = mountAutoBackup()
  await waitFor(() => expect(second.result.current.verifiedAt).toBeGreaterThan(0))
  expect(second.result.current.issue).toBeNull()
  expect(second.result.current.verifiedEmail).toBe('test@example.com')
  second.unmount()

  const third = mountAutoBackup()
  expect(third.result.current.verifiedAt).toBeGreaterThan(0)
  expect(fake.daily).toHaveBeenCalledTimes(2)
})

it('waits for visibility, then retains the last complete timestamp when a later combined slot fails', async () => {
  fake.combined = true
  fake.connect.mockResolvedValue({ accountEmail: async () => 'test@example.com', hasBackup: async () => false, upload: fake.upload })
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
  const first = mountAutoBackup()
  act(() => recordDriveBackupConsent(fake.actor, 'test@example.com'))
  expect(fake.daily).not.toHaveBeenCalled()
  visibility.mockReturnValue('visible')
  act(() => document.dispatchEvent(new Event('visibilitychange')))
  await waitFor(() => expect(first.result.current.verifiedAt).toBeGreaterThan(0))
  const last = first.result.current.verifiedAt
  const key = 'khata.drive-backup.' + fake.actor + '.set-v2'
  const receipt = JSON.parse(localStorage.getItem(key)!)
  expect(Object.keys(receipt).sort()).toEqual(['email', 'slot', 'verifiedAt'])
  expect(fake.daily).toHaveBeenCalledExactlyOnceWith(true, expect.any(Function))
  act(() => window.dispatchEvent(new Event('online')))
  expect(fake.daily).toHaveBeenCalledOnce()
  first.unmount()

  localStorage.setItem(key, JSON.stringify({ ...receipt, slot: 0 }))
  fake.daily.mockRejectedValueOnce(new Error('upload interrupted'))
  const second = mountAutoBackup()
  await waitFor(() => expect(second.result.current.issue).toBe('BACKUP_DAILY_INCOMPLETE'))
  expect(second.result.current.verifiedAt).toBe(last)
  second.unmount()
  const third = mountAutoBackup()
  expect(third.result.current.verifiedAt).toBe(last)
})

it('defaults the preference on without touching Drive and preserves an explicit off after reconnect', () => {
 const {result}=mountAutoBackup()
 expect(result.current.on).toBe(true)
 expect(fake.connect).not.toHaveBeenCalled()
 act(()=>result.current.toggle(false))
 act(()=>recordDriveBackupConsent(fake.actor,'test@example.com'))
 expect(result.current.on).toBe(false)
 expect(fake.connect).not.toHaveBeenCalled()
})

it('never opens Drive when consent does not match the linked recovery account', async () => {
 const {result}=mountAutoBackup()
 act(()=>recordDriveBackupConsent(fake.actor,'other@example.com'))
 await waitFor(()=>expect(result.current.issue).toBe('BACKUP_NEEDS_RECOVERY_LINK'))
 expect(fake.connect).not.toHaveBeenCalled()
 expect(fake.upload).not.toHaveBeenCalled()
})

it('does not treat an older backup receipt as consent for a newly defaulted preference',()=>{
 localStorage.setItem('khata.drive-backup.'+fake.actor+'.verified-email','test@example.com')
 const {result}=mountAutoBackup()
 expect(result.current.on).toBe(true)
 expect(fake.connect).not.toHaveBeenCalled()
 expect(fake.upload).not.toHaveBeenCalled()
})
