import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import AndroidLedgerLocalBackup from './AndroidLedgerLocalBackup'
import * as native from '../native-local/runtime'
import { shareFile } from '../native/share-file'

vi.mock('../native-local/runtime', () => ({
  exportNativeDailyLedgerBackup: vi.fn(), verifyNativeDailyLedgerBackup: vi.fn(),
  previewNativeDailyLedgerRestore: vi.fn(), restoreNativeDailyLedgerBackup: vi.fn(),
}))
vi.mock('../native/share-file', () => ({ shareFile: vi.fn(), shareCancelled: vi.fn(() => false) }))
const owner = '11111111-1111-7111-8111-111111111111'
const code = '0123456789abcdef'.repeat(4)
const bytes = new Uint8Array([1, 2, 3])
const view = () => {
  const output = render(<AndroidLedgerLocalBackup owner={owner} language="en" onRestored={vi.fn()} />)
  screen.getByText('Encrypted phone backup and restore').closest('details')!.open = true
  return output
}
const enterCode = () => fireEvent.change(screen.getByRole('textbox', { name: 'Daily Ledger restore recovery code' }), { target: { value: code } })

afterEach(() => { cleanup(); vi.clearAllMocks() })

it('never exports until the recovery code is separately acknowledged, then verifies before sharing', async () => {
  vi.mocked(native.exportNativeDailyLedgerBackup).mockResolvedValue(bytes)
  vi.mocked(native.verifyNativeDailyLedgerBackup).mockResolvedValue({} as never)
  view()
  fireEvent.click(screen.getByRole('button', { name: 'Generate secure code' }))
  expect((screen.getByRole('textbox', { name: 'Daily Ledger recovery code' }) as HTMLInputElement).value).toMatch(/^[0-9a-f]{64}$/u)
  expect(screen.getByRole('button', { name: 'Save encrypted backup file' })).toBeDisabled()
  fireEvent.click(screen.getByRole('checkbox', { name: 'I saved the recovery code separately' }))
  fireEvent.click(screen.getByRole('button', { name: 'Save encrypted backup file' }))
  await waitFor(() => expect(shareFile).toHaveBeenCalledTimes(1))
  expect(native.exportNativeDailyLedgerBackup).toHaveBeenCalledWith(owner, expect.any(Uint8Array))
  expect(native.verifyNativeDailyLedgerBackup).toHaveBeenCalledTimes(1)
  expect(vi.mocked(shareFile).mock.calls[0][0].name).toMatch(/\.orbisdaily$/u)
})

it('refuses restore before preview and explicit consent, and prevents stale file selection', async () => {
  vi.mocked(native.previewNativeDailyLedgerRestore).mockResolvedValue({ manifest: {} as never, toRestore: 2,
    newerLocalRows: 0, toRestoreCategories: 1, newerLocalCategories: 0, toRestoreCategoryLinks: 1, newerLocalCategoryLinks: 0 })
  vi.mocked(native.restoreNativeDailyLedgerBackup).mockResolvedValue({ inserted: 2, alreadyPresent: 0 })
  const restored = vi.fn()
  render(<AndroidLedgerLocalBackup owner={owner} language="en" onRestored={restored} />)
  screen.getByText('Encrypted phone backup and restore').closest('details')!.open = true
  enterCode()
  const backup = new File([bytes], 'copy.orbisdaily')
  Object.defineProperty(backup, 'arrayBuffer', { value: async () => bytes.buffer.slice(0) })
  fireEvent.change(screen.getByLabelText('Encrypted backup file'), { target: { files: [backup] } })
  expect(native.restoreNativeDailyLedgerBackup).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Preview restore' }))
  expect(await screen.findByText(/To restore: 2/u)).toBeVisible()
  expect(screen.getByRole('button', { name: 'Confirm restore' })).toBeDisabled()
  fireEvent.click(screen.getByRole('checkbox', { name: 'I reviewed the restore preview and confirm' }))
  fireEvent.click(screen.getByRole('button', { name: 'Confirm restore' }))
  await waitFor(() => expect(restored).toHaveBeenCalledTimes(1))
  expect(native.restoreNativeDailyLedgerBackup).toHaveBeenCalledExactlyOnceWith(owner, bytes, expect.any(Uint8Array), expect.any(Function))
})

it('never restores from a file rejected by authenticated inspection', async () => {
  vi.mocked(native.previewNativeDailyLedgerRestore).mockRejectedValue(new Error('wrong key'))
  view()
  enterCode()
  const backup = new File([bytes], 'wrong.orbisdaily')
  Object.defineProperty(backup, 'arrayBuffer', { value: async () => bytes.buffer.slice(0) })
  fireEvent.change(screen.getByLabelText('Encrypted backup file'), { target: { files: [backup] } })
  fireEvent.click(screen.getByRole('button', { name: 'Preview restore' }))
  expect(await screen.findByRole('status')).toHaveTextContent('Backup or restore was not verified')
  expect(native.restoreNativeDailyLedgerBackup).not.toHaveBeenCalled()
})
