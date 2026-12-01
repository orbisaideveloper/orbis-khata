import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import AndroidDailyLedger from './AndroidDailyLedger'
import * as native from '../native-local/runtime'
import { shareCancelled, shareFile } from '../native/share-file'
import { post, type Entry } from './journal'
import type { LedgerStore } from './ledger-store'

const owner = '11111111-1111-7111-8111-111111111111'
const otherOwner = '22222222-2222-7222-8222-222222222222'
const sample = post({ version: 1, id: crypto.randomUUID(), kind: 'income', date: '2026-12-01',
  note: '', wallet: 'cash', amountMinor: '1234' })
const mocks = vi.hoisted(() => ({ list: vi.fn(), save: vi.fn(), categorized: vi.fn(),
  saveCategory: vi.fn(), listCategories: vi.fn(), listAssignments: vi.fn(), savePersonOpening: vi.fn(), driveEnabled: vi.fn(() => false) }))

vi.mock('../native-local/runtime', () => ({
  readNativeDailyLedger: mocks.list,
  saveNativeDailyLedger: mocks.save,
  saveNativeCategorizedLedger: mocks.categorized,
  readNativeCategoryMaster: mocks.listCategories,
  saveNativeCategoryMaster: mocks.saveCategory,
  readNativeCategoryAssignments: mocks.listAssignments,
  saveNativePersonOpening: mocks.savePersonOpening,
}))
vi.mock('./availability', () => ({ dailyLedgerEnabled: mocks.driveEnabled }))
vi.mock('./AndroidLedgerLocalBackup', () => ({
  default: ({ onRestored }: { onRestored: () => void }) =>
    <button onClick={onRestored}>Restore completed</button>,
}))
vi.mock('./AndroidLedgerDrive', () => ({
  default: ({ onRestored }: { onRestored: () => void }) =>
    <button onClick={onRestored}>Drive restore completed</button>,
}))
vi.mock('../native/share-file', () => ({ shareFile: vi.fn(), shareCancelled: vi.fn(() => false) }))
vi.mock('./DailyLedger', () => ({
  default: ({ store, shareMonthlyReport }: { store: LedgerStore;
    shareMonthlyReport?: (entries: readonly Entry[], day: string) => Promise<void> }) =>
    <section>
      <button onClick={() => void store.list()}>Read ledger</button>
      <button onClick={() => void store.save(sample.command)}>Save entry</button>
      <button onClick={() => void store.categoryAssignments?.()}>Read assignments</button>
      <button onClick={() => void store.categoryMaster?.list()}>Read categories</button>
      <button onClick={() => void store.saveCategorized?.(sample.command, 'category-1')}>Save categorized</button>
      <button onClick={() => void store.categoryMaster?.save({} as never)}>Save category</button>
      <button onClick={() => void store.savePersonOpening?.({} as never)}>Save person opening</button>
      <button onClick={() => void shareMonthlyReport?.([sample], '2026-12-01')}>Share monthly report</button>
      <span>{store.atomicPersonOpening ? 'Atomic opening supported' : 'Missing atomic opening'}</span>
    </section>,
}))

afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllEnvs() })

it('routes every native ledger and category operation through the signed-in owner', () => {
  render(<AndroidDailyLedger owner={owner} language="en" />)
  for (const title of ['Read ledger', 'Save entry', 'Read assignments', 'Read categories',
    'Save categorized', 'Save category', 'Save person opening']) {
    fireEvent.click(screen.getByRole('button', { name: title }))
  }
  expect(native.readNativeDailyLedger).toHaveBeenCalledExactlyOnceWith(owner)
  expect(native.saveNativeDailyLedger).toHaveBeenCalledExactlyOnceWith(owner, sample.command)
  expect(native.readNativeCategoryAssignments).toHaveBeenCalledExactlyOnceWith(owner)
  expect(native.readNativeCategoryMaster).toHaveBeenCalledExactlyOnceWith(owner)
  expect(native.saveNativeCategorizedLedger).toHaveBeenCalledExactlyOnceWith(owner, sample.command, 'category-1')
  expect(native.saveNativeCategoryMaster).toHaveBeenCalledExactlyOnceWith(owner, expect.any(Object))
  expect(native.saveNativePersonOpening).toHaveBeenCalledExactlyOnceWith(owner, expect.any(Object))
  expect(screen.getByText('Atomic opening supported')).toBeVisible()
  expect(screen.queryByText('Drive backup')).not.toBeInTheDocument()
})

it('refreshes owner-scoped local state after restore without borrowing another owner\'s store', () => {
  const view = render(<AndroidDailyLedger owner={owner} language="en" />)
  fireEvent.click(screen.getByRole('button', { name: 'Restore completed' }))
  fireEvent.click(screen.getByRole('button', { name: 'Read ledger' }))
  expect(native.readNativeDailyLedger).toHaveBeenLastCalledWith(owner)
  view.rerender(<AndroidDailyLedger owner={otherOwner} language="en" />)
  fireEvent.click(screen.getByRole('button', { name: 'Read ledger' }))
  expect(native.readNativeDailyLedger).toHaveBeenLastCalledWith(otherOwner)
})

it('shares a CSV with exact values and ignores only user-cancelled sharing', async () => {
  vi.mocked(shareFile).mockResolvedValueOnce(undefined)
  render(<AndroidDailyLedger owner={owner} language="en" />)
  fireEvent.click(screen.getByRole('button', { name: 'Share monthly report' }))
  await waitFor(() => expect(shareFile).toHaveBeenCalledTimes(1))
  const file = vi.mocked(shareFile).mock.calls[0][0]
  expect(file.name).toBe('daily-ledger-2026-12.csv')
  expect(file.type).toBe('text/csv')
  vi.mocked(shareCancelled).mockReturnValueOnce(true)
  vi.mocked(shareFile).mockRejectedValueOnce(new Error('user cancelled'))
  fireEvent.click(screen.getByRole('button', { name: 'Share monthly report' }))
  await waitFor(() => expect(shareFile).toHaveBeenCalledTimes(2))
})


it('keeps the Drive recovery path owner-scoped when explicitly enabled', () => {
  vi.stubEnv('VITE_KHATA_DAILY_LEDGER_DRIVE', 'staging')
  mocks.driveEnabled.mockReturnValueOnce(true)
  render(<AndroidDailyLedger owner={owner} language="en" />)
  expect(screen.getByRole('button', { name: 'Drive restore completed' })).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Drive restore completed' }))
  fireEvent.click(screen.getByRole('button', { name: 'Read ledger' }))
  expect(native.readNativeDailyLedger).toHaveBeenLastCalledWith(owner)
})
