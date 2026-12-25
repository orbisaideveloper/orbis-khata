import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import AndroidLedgerLocalBackup from './AndroidLedgerLocalBackup'
import * as native from '../native-local/runtime'
import { shareCancelled, shareFile } from '../native/share-file'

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

beforeEach(() => { vi.resetAllMocks(); vi.mocked(shareCancelled).mockReturnValue(false) })
afterEach(cleanup)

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

function chooseArchive(archive: File) {
  fireEvent.change(screen.getByLabelText('Encrypted backup file'),{target:{files:[archive]}})
}
const preview = () => fireEvent.click(screen.getByRole('button',{name:'Preview restore'}))
const confirm = () => {
  fireEvent.click(screen.getByRole('checkbox',{name:'I reviewed the restore preview and confirm'}))
  fireEvent.click(screen.getByRole('button',{name:'Confirm restore'}))
}
const previewResult = (toRestore: number, newerLocalRows: number) => ({
  manifest:{} as never, toRestore,newerLocalRows, toRestoreCategories:0,newerLocalCategories:0,
  toRestoreCategoryLinks:0,newerLocalCategoryLinks:0,
})
const validArchive = () => {
  const file=new File([bytes],'fixture.orbisdaily')
  Object.defineProperty(file,'arrayBuffer',{value:async ()=>bytes.buffer.slice(0)})
  return file
}

it.each([0,32*1024*1024+2049])('rejects an empty or oversized archive without reading its bytes (%d)',async size=>{
  view()
  enterCode()
  const read=vi.fn()
  const file=new File([],'fixture.orbisdaily')
  Object.defineProperties(file,{size:{value:size},arrayBuffer:{value:read}})
  chooseArchive(file)
  preview()
  await waitFor(()=>expect(screen.getByRole('status')).toHaveTextContent('not verified'))
  expect(read).not.toHaveBeenCalled()
  expect(native.previewNativeDailyLedgerRestore).not.toHaveBeenCalled()
  expect(native.restoreNativeDailyLedgerBackup).not.toHaveBeenCalled()
})

it('revokes confirmation if the file or recovery code changes, or when a new export code is generated',async ()=>{
  vi.mocked(native.previewNativeDailyLedgerRestore).mockResolvedValue(previewResult(1,2))
  view()
  enterCode()
  chooseArchive(validArchive())
  preview()
  await screen.findByText(/Additional local records: 2/u)
  fireEvent.click(screen.getByRole('checkbox',{name:'I reviewed the restore preview and confirm'}))
  fireEvent.change(screen.getByRole('textbox',{name:'Daily Ledger restore recovery code'}),{target:{value:' '}})
  expect(screen.queryByRole('button',{name:'Confirm restore'})).toBeNull()
  expect(screen.getByRole('button',{name:'Preview restore'})).toBeDisabled()
  enterCode()
  preview()
  await screen.findByText(/To restore: 1/u)
  fireEvent.change(screen.getByLabelText('Encrypted backup file'),{target:{files:[]}})
  expect(screen.queryByRole('button',{name:'Confirm restore'})).toBeNull()
  expect(screen.getByRole('button',{name:'Preview restore'})).toBeDisabled()
  chooseArchive(validArchive())
  preview()
  await screen.findByText(/To restore: 1/u)
  fireEvent.click(screen.getByRole('button',{name:'Generate secure code'}))
  expect(screen.queryByRole('button',{name:'Confirm restore'})).toBeNull()
  expect(native.restoreNativeDailyLedgerBackup).not.toHaveBeenCalled()
})

it('rechecks the preview after confirmation and never writes when signed-owner data changed',async ()=>{
  vi.mocked(native.previewNativeDailyLedgerRestore)
    .mockResolvedValueOnce(previewResult(1,0)).mockResolvedValueOnce(previewResult(2,1))
  view()
  enterCode()
  chooseArchive(validArchive())
  preview()
  await screen.findByText(/To restore: 1/u)
  confirm()
  await waitFor(()=>expect(screen.getByRole('status')).toHaveTextContent('not verified'))
  expect(native.previewNativeDailyLedgerRestore).toHaveBeenCalledTimes(2)
  expect(native.restoreNativeDailyLedgerBackup).not.toHaveBeenCalled()
  expect(screen.queryByRole('button',{name:'Confirm restore'})).toBeNull()
})

it('checks liveness before carrying a reviewed archive to the data writer',async ()=>{
  let resolve!: (result: ReturnType<typeof previewResult>)=>void
  const pending=new Promise<ReturnType<typeof previewResult>>(yes=>{resolve=yes})
  vi.mocked(native.previewNativeDailyLedgerRestore).mockResolvedValueOnce(previewResult(1,0)).mockReturnValueOnce(pending)
  const {unmount}=view()
  enterCode()
  chooseArchive(validArchive())
  preview()
  await screen.findByText(/To restore: 1/u)
  confirm()
  unmount()
  await act(async()=>resolve(previewResult(1,0)))
  expect(native.restoreNativeDailyLedgerBackup).not.toHaveBeenCalled()
})

it('does not share an archive on an unmounted view after native verification resolves',async ()=>{
  const {unmount}=view()
  let resolve!:()=>void
  vi.mocked(native.exportNativeDailyLedgerBackup).mockResolvedValue(bytes)
  vi.mocked(native.verifyNativeDailyLedgerBackup).mockReturnValueOnce(new Promise(yes=>{resolve=()=>yes({} as never)}))
  fireEvent.click(screen.getByRole('button',{name:'Generate secure code'}))
  fireEvent.click(screen.getByRole('checkbox',{name:'I saved the recovery code separately'}))
  fireEvent.click(screen.getByRole('button',{name:'Save encrypted backup file'}))
  await waitFor(()=>expect(native.verifyNativeDailyLedgerBackup).toHaveBeenCalledOnce())
  unmount()
  await act(async()=>resolve())
  expect(shareFile).not.toHaveBeenCalled()
})

it('treats a cancelled share differently from a failed backup and makes no fictitious success claim',async ()=>{
  vi.mocked(native.exportNativeDailyLedgerBackup).mockResolvedValue(bytes)
  vi.mocked(native.verifyNativeDailyLedgerBackup).mockResolvedValue({} as never)
  const cancellation=new DOMException('Cancelled','AbortError')
  vi.mocked(shareCancelled).mockReturnValue(true)
  vi.mocked(shareFile).mockRejectedValueOnce(cancellation)
  view()
  fireEvent.click(screen.getByRole('button',{name:'Generate secure code'}))
  fireEvent.click(screen.getByRole('checkbox',{name:'I saved the recovery code separately'}))
  const save=screen.getByRole('button',{name:'Save encrypted backup file'})
  fireEvent.click(save)
  await waitFor(()=>expect(shareCancelled).toHaveBeenCalledWith(cancellation))
  expect(save).toBeEnabled()
  expect(screen.queryByRole('status')).toBeNull()
})

it('keeps the encrypted recovery code read-only and requires new acknowledgement after regeneration', () => {
  view()
  const generate = screen.getByRole('button', { name: 'Generate secure code' })
  const recovery = screen.getByRole<HTMLInputElement>('textbox', { name: 'Daily Ledger recovery code' })
  const acknowledgement = screen.getByRole('checkbox', { name: 'I saved the recovery code separately' })
  const save = screen.getByRole('button', { name: 'Save encrypted backup file' })
  fireEvent.click(generate)
  const previous = recovery.value
  expect(recovery).toHaveAttribute('readonly')
  fireEvent.click(acknowledgement)
  expect(save).toBeEnabled()
  fireEvent.click(generate)
  expect(recovery.value).toMatch(/^[0-9a-f]{64}$/u)
  expect(recovery.value).not.toBe(previous)
  expect(acknowledgement).not.toBeChecked()
  expect(save).toBeDisabled()
  expect(native.exportNativeDailyLedgerBackup).not.toHaveBeenCalled()
})

it('expands and collapses the native backup disclosure without starting export or restore', () => {
  render(<AndroidLedgerLocalBackup owner={owner} language="en" onRestored={vi.fn()} />)
  const summary=screen.getByText('Encrypted phone backup and restore')
  const details=summary.closest('details')!
  expect(details).not.toHaveAttribute('open')
  fireEvent.click(summary)
  expect(details).toHaveAttribute('open')
  expect(screen.getByRole('button',{name:'Generate secure code'})).toBeVisible()
  fireEvent.click(summary)
  expect(details).not.toHaveAttribute('open')
  expect(native.exportNativeDailyLedgerBackup).not.toHaveBeenCalled()
  expect(native.previewNativeDailyLedgerRestore).not.toHaveBeenCalled()
  expect(native.restoreNativeDailyLedgerBackup).not.toHaveBeenCalled()
})
