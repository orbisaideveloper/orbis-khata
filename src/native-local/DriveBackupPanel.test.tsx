import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { DriveBackupPanel } from './DriveBackupPanel'

const daily=vi.hoisted(()=>({enabled:false,history:vi.fn(),preview:vi.fn(),confirmRestore:vi.fn(),cancelRestore:vi.fn()}))
vi.mock('../daily-ledger/availability',()=>({dailyLedgerEnabled:()=>daily.enabled}))
vi.mock('./daily-drive-workflow',()=>({nativeDailyDriveWorkflow:()=>daily}))

const mocks = vi.hoisted(() => ({
  recovery: vi.fn(), email: vi.fn(), hasBackup: vi.fn(), session: vi.fn(), connect: vi.fn(),
  nativeActor: vi.fn(), exportBackup: vi.fn(), readKey: vi.fn(), saveKey: vi.fn(), preview: vi.fn(), restore: vi.fn(),
  dailyInspect: vi.fn(), dailyRestore: vi.fn(), upload: vi.fn(), latest: vi.fn(), history: vi.fn(), openCopy: vi.fn(), restoreSelection: vi.fn(),
}))
vi.mock('../auth/client', () => ({ authClient: { auth: { getSession: mocks.session } } }))
vi.mock('../accounting/api', () => ({ requestDriveRecovery: mocks.recovery }))
vi.mock('../sync/drive-backup', () => ({ connectBackupDrive: mocks.connect }))
vi.mock('./runtime', () => ({
  nativeLocalActor: mocks.nativeActor,
  previewNativeDailyLedgerRestore: mocks.dailyInspect, restoreNativeDailyLedgerBackup: mocks.dailyRestore,
  readNativeDriveRecoveryKey: mocks.readKey, saveNativeDriveRecoveryKey: mocks.saveKey,
  exportNativeFinancialBackup: mocks.exportBackup, previewNativeFinancialBackup: mocks.preview,
  restoreNativeFinancialBackup: mocks.restore,
  openNativeFinancialBackupCopy: mocks.openCopy,
  restoreNativeBackupSelection: mocks.restoreSelection,
}))

const actor = '01234567-89ab-7def-8123-456789abcdef'
const email = 'user@example.com'
const record = { email, key: 'aa'.repeat(32) }
const archive = new Uint8Array([1, 2, 3])
const prefix = 'khata.drive-backup.' + actor + '.'
const mount = (connected=true) => {
  if (connected) localStorage.setItem(prefix+'authorized-email',email)
  return render(<DriveBackupPanel actor={actor} language="en" />)
}
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

beforeEach(() => {
  localStorage.clear()
  daily.enabled=false
  vi.resetAllMocks()
  mocks.session.mockResolvedValue({ data: { session: { user: { id: actor } } }, error: null })
  mocks.recovery.mockImplementation(async (_actor, saved) => saved ?? null)
  mocks.connect.mockResolvedValue({ upload: mocks.upload, latest: mocks.latest, history: mocks.history, hasBackup: mocks.hasBackup, accountEmail: mocks.email })
  mocks.email.mockResolvedValue(email)
  mocks.nativeActor.mockReturnValue(actor)
  mocks.readKey.mockResolvedValue(null)
  mocks.exportBackup.mockResolvedValue(archive)
  mocks.latest.mockResolvedValue(archive)
  mocks.preview.mockResolvedValue({ companies: 2, entries: 3 })
})
afterEach(cleanup)

it('confirms the first Drive account and links a generated key without showing it', async () => {
  mount()
  click('Back up now')
  await screen.findByRole('button', { name: 'Confirm and back up' })
  expect(mocks.connect).toHaveBeenNthCalledWith(1, actor, email)
  expect(mocks.upload).not.toHaveBeenCalled()
  click('Confirm and back up')
  await screen.findByText(/Backup saved to Drive/u)
  expect(mocks.connect).toHaveBeenNthCalledWith(2, actor, email)
  expect(mocks.recovery).toHaveBeenLastCalledWith(actor, { email, key: expect.stringMatching(/^[0-9a-f]{64}$/u) })
  expect(mocks.upload).toHaveBeenCalledExactlyOnceWith(archive)
  expect(screen.queryByLabelText(/recovery key/iu)).toBeNull()
})

it('verifies the linked backup before backing up from a phone without a cached key', async () => {
  mocks.recovery.mockResolvedValue(record)
  mocks.hasBackup.mockResolvedValue(true)
  mount()
  click('Back up now')
  await screen.findByText(/Backup saved to Drive/u)
  expect(mocks.connect).toHaveBeenCalledWith(actor, email)
  expect(mocks.recovery).toHaveBeenCalledExactlyOnceWith(actor)
  expect(mocks.preview).toHaveBeenCalledWith(archive, actor, new Uint8Array(32).fill(0xaa))
  expect(mocks.upload).toHaveBeenCalledExactlyOnceWith(archive)
  expect(mocks.saveKey).toHaveBeenCalledWith(actor, record.key)
  expect(screen.queryByRole('button', { name: 'Confirm and back up' })).toBeNull()
})

it('stops a financial-only backup when the native owner changes before export', async () => {
  mocks.recovery.mockResolvedValue(record)
  mocks.saveKey.mockImplementationOnce(async () => {
    mocks.nativeActor.mockReturnValue('01234567-89ab-7def-8123-456789abcdee')
  })
  mount()
  click('Back up now')
  await waitFor(() => expect(mocks.saveKey).toHaveBeenCalledOnce())
  await screen.findByText(/Action not confirmed|Backup saved to Drive/u)
  expect(mocks.exportBackup).not.toHaveBeenCalled()
  expect(mocks.upload).not.toHaveBeenCalled()
  expect(localStorage.getItem(prefix + 'verified-at')).toBeNull()
})

it('restores from a linked account on a clean device after preview and confirmation', async () => {
  mocks.recovery.mockResolvedValue(record)
  mocks.restore.mockRejectedValueOnce(new Error('FINANCIAL_RESTORE_COMPANY_CONFLICT'))
  mount()
  click('Restore backup')
  await screen.findByText(/Companies 2 · Ledger entries 3/u)
  expect(mocks.connect).toHaveBeenCalledWith(actor, email)
  expect(mocks.restore).not.toHaveBeenCalled()
  click('Restore data')
  await screen.findByText('The same company differs between copies. Open the recovered copy to review it.')
  click('Restore data')
  await screen.findByText('Accounts restored. Open Khata to review them.')
  expect(mocks.restore).toHaveBeenLastCalledWith(archive, actor, new Uint8Array(32).fill(0xaa))
  expect(screen.queryByLabelText(/recovery key/iu)).toBeNull()
})

it('keeps an existing backup and asks for the old key only when previewing a legacy archive', async () => {
  mocks.hasBackup.mockResolvedValue(true)
  mount()
  click('Back up now')
  await screen.findByText('An existing backup was found. Preview it first.')
  expect(mocks.upload).not.toHaveBeenCalled()
  click('Restore backup')
  const key = await screen.findByLabelText('Previous recovery key')
  expect(key).toHaveAttribute('type', 'password')
  fireEvent.change(key, { target: { value: record.key } })
  click('Preview backup')
  await screen.findByText(/Companies 2/u)
  click('Restore data')
  await screen.findByText('Accounts restored. Open Khata to review them.')
  expect(mocks.recovery).toHaveBeenLastCalledWith(actor, record)
})

it('stops before Drive when the ORBIS session is unavailable', async () => {
  mocks.session.mockResolvedValueOnce({ data: { session: { user: { id: 'other' } } } })
  mount()
  click('Back up now')
  await screen.findByText('Sign in to ORBIS online first.')
  expect(mocks.recovery).not.toHaveBeenCalled()
  expect(mocks.connect).not.toHaveBeenCalled()
})

it('stops an upload when a concurrent setup links a different account', async () => {
  mocks.recovery.mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValueOnce(record)
  mount()
  click('Back up now')
  await screen.findByRole('button', { name: 'Confirm and back up' })
  click('Confirm and back up')
  await screen.findByText(/Action not confirmed/u)
  expect(mocks.upload).not.toHaveBeenCalled()
})

it('previews the selected Drive history entry without restoring it', async () => {
  const file = { id: 'backup-id', size: '3000', createdTime: '2026-11-17T12:00:00Z' }
  mocks.recovery.mockResolvedValue(record)
  mocks.history.mockResolvedValue([file])
  mount()
  click('Backup history')
  const entry = await screen.findByRole('button', { name: /3 kB/u })
  fireEvent.click(entry)
  await screen.findByText(/Companies 2/u)
  expect(mocks.latest).toHaveBeenCalledExactlyOnceWith(file)
  expect(mocks.restore).not.toHaveBeenCalled()
})

it('opens and closes the recovered copy without restoring the active books', async () => {
  mocks.recovery.mockResolvedValue(record)
  mocks.openCopy.mockResolvedValue([{ id: 'backup-company', name: 'Archived shop', entries: [] }])
  mount()
  click('Restore backup')
  await screen.findByText(/Companies 2/u)
  click('Open recovered copy')
  await screen.findByText(/Archived shop/u)
  expect(mocks.restore).not.toHaveBeenCalled()
  click('Close copy')
  expect(screen.queryByText(/Archived shop/u)).toBeNull()
})

it('restores only the chosen eligible posting from the recovered copy', async () => {
  mocks.recovery.mockResolvedValue(record)
  const entry = { id: 'sale', effective_date: '2026-10-25', party_name: 'Customer', amount_minor: '100' }
  mocks.openCopy.mockResolvedValue([{ id: 'backup-company', name: 'Archived shop', entries: [entry], selectable: ['sale'] }])
  mount()
  click('Restore backup')
  await screen.findByText(/Companies 2/u)
  click('Open recovered copy')
  const company = await screen.findByText(/Archived shop/u)
  fireEvent.click(company)
  fireEvent.click(screen.getByRole('checkbox', { name: /Customer/u }))
  click('Restore selected records (1)')
  await screen.findByText('Selected records were restored.')
  expect(mocks.restoreSelection).toHaveBeenCalledExactlyOnceWith(archive, actor, new Uint8Array(32).fill(0xaa), ['sale'])
  expect(mocks.restore).not.toHaveBeenCalled()
})

it('indexes eligible rows per recovered company and keeps disclosure text and exact restore order', async () => {
  mocks.recovery.mockResolvedValue(record)
  const row = (id: string, party_name: string) => ({ id, party_name, effective_date: '2026-10-25', amount_minor: '100' })
  let eligibilityReads = 0
  const eligible = new Proxy(['second', 'first'], {
    get(target, property, receiver) {
      if (property === '0' || property === '1') eligibilityReads++
      return Reflect.get(target, property, receiver)
    },
  })
  mocks.openCopy.mockResolvedValue([
    { id: 'a', name: 'Shop A', entries: [row('first', 'First'), row('second', 'Second'), row('other', 'Unselectable')], selectable: eligible },
    { id: 'b', name: 'Shop B', entries: [row('first', 'Separate Company')] },
  ])
  mount()
  click('Restore backup')
  await screen.findByText(/Companies 2/u)
  click('Open recovered copy')
  const a = await screen.findByText(/Shop A/u, { selector: 'summary' })
  const b = screen.getByText(/Shop B/u, { selector: 'summary' })
  const group = within(a.closest('details')!)
  expect(a.closest('details')).not.toHaveAttribute('open')
  expect(group.getByText(/Unselectable/u)).toBeInTheDocument()
  expect(eligibilityReads).toBe(2)
  fireEvent.click(a)
  fireEvent.click(b)
  expect(within(b.closest('details')!).queryByRole('checkbox')).toBeNull()
  fireEvent.click(group.getByRole('checkbox', { name: /Second/u }))
  const first = group.getByRole('checkbox', { name: /First/u })
  fireEvent.click(first)
  fireEvent.click(a)
  fireEvent.click(a)
  expect(first).toBeChecked()
  expect(group.getByRole('checkbox', { name: /Second/u })).toBeChecked()
  expect(eligibilityReads).toBe(2)
  click('Restore selected records (2)')
  await screen.findByText('Selected records were restored.')
  expect(mocks.restoreSelection).toHaveBeenCalledExactlyOnceWith(archive, actor, new Uint8Array(32).fill(0xaa), ['second', 'first'])
  expect(mocks.restore).not.toHaveBeenCalled()
})

it('links a verified legacy key without restoring rows and allows a new backup', async () => {
  mocks.hasBackup.mockResolvedValue(true)
  let linked: typeof record | null = null
  mocks.recovery.mockImplementation(async (_actor, value) => { if (value) linked = value; return linked })
  mount()
  click('Restore backup')
  fireEvent.change(await screen.findByLabelText('Previous recovery key'), { target: { value: record.key } })
  click('Preview backup')
  await screen.findByText(/Companies 2/u)
  expect(mocks.saveKey).not.toHaveBeenCalled()
  expect(linked).toBeNull()
  click('Confirm backup recovery link')
  await screen.findByText('Backup recovery linked. Back up now or enable auto backup.')
  expect(linked).toEqual(record)
  expect(mocks.saveKey).toHaveBeenCalledWith(actor, record.key)
  expect(mocks.restore).not.toHaveBeenCalled()
  expect(mocks.upload).not.toHaveBeenCalled()
  click('Back to Backup & Restore')
  click('Back up now')
  await screen.findByText(/Backup saved to Drive/u)
  expect(mocks.upload).toHaveBeenCalledExactlyOnceWith(archive)
})

it('rejects a legacy key that cannot decrypt the latest archive before linking', async () => {
  mount()
  click('Restore backup')
  fireEvent.change(await screen.findByLabelText('Previous recovery key'), { target: { value: record.key } })
  click('Preview backup')
  await screen.findByText(/Companies 2/u)
  mocks.preview.mockRejectedValueOnce(new Error('FINANCIAL_BACKUP_KEY_INVALID'))
  click('Confirm backup recovery link')
  await screen.findByText(/Action not confirmed/u)
  expect(mocks.recovery.mock.calls.some(call => call.length > 1)).toBe(false)
  expect(mocks.saveKey).not.toHaveBeenCalled()
  expect(mocks.restore).not.toHaveBeenCalled()
})

it('keeps unverified status until Drive confirms the account and a successful upload', async () => {
  mocks.recovery.mockResolvedValue(record)
  mocks.upload.mockRejectedValueOnce(new Error('DRIVE_BACKUP_UPLOAD_UNVERIFIED'))
  const view = mount(false)
  expect(screen.getByText('Drive account not verified')).toBeVisible()
  expect(screen.getByText(/No verified backup/u)).toBeVisible()
  const automatic = screen.getByRole('switch', { name: 'Automatic backup' })
  expect(automatic).toBeChecked()
  fireEvent.click(automatic)
  expect(automatic).not.toBeChecked()
  expect(screen.getByRole('button',{name:'Back up now'})).toBeDisabled()
  expect(mocks.connect).not.toHaveBeenCalled()
  click('Connect Google Drive')
  await screen.findByText('Drive authorization verified')
  expect(mocks.upload).not.toHaveBeenCalled()
  view.unmount()
  mount(false)
  expect(screen.getByRole('switch', { name: 'Automatic backup' })).not.toBeChecked()
  click('Back up now')
  await screen.findByText(/Action not confirmed/u)
  expect(screen.getByText('Drive authorization verified')).toBeVisible()
  expect(screen.getByText(/No verified backup/u)).toBeVisible()
  click('Back up now')
  await screen.findByText(/Backup saved to Drive/u)
  expect(screen.queryByText(/No verified backup/u)).toBeNull()
  cleanup()
  mount()
  expect(screen.getByText('Last verified Drive account')).toBeVisible()
  expect(screen.getByText(email)).toBeVisible()
})

it('shows both archive streams in one history and uses the existing guarded Daily Ledger restore',async()=>{
 daily.enabled=true
 const finance={id:'financial-copy',createdTime:'2026-12-01T12:00:00Z',size:'3000'}
 const ledger={id:'daily-copy',createdTime:'2026-12-01T12:02:00Z',size:'4000'}
 mocks.history.mockResolvedValue([finance])
 daily.history.mockResolvedValue({email,files:[ledger]})
 daily.preview.mockResolvedValue({email,preview:{toRestore:12,newerLocalRows:2,toRestoreCategories:3,toRestoreCategoryLinks:4}})
 daily.confirmRestore.mockResolvedValue({inserted:12})
 const changed=vi.fn()
 localStorage.setItem(prefix+'authorized-email',email)
 render(<DriveBackupPanel actor={actor} language="en" onDailyRestored={changed}/>)
 click('Backup history')
 const financeRow=await screen.findByRole('button',{name:/Khata and Lottery/u})
 const dailyRow=screen.getByRole('button',{name:/Daily Ledger/u})
 expect(dailyRow.compareDocumentPosition(financeRow)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
 expect(daily.history).toHaveBeenCalledOnce()
 expect(screen.getAllByRole('heading',{name:'Backup history'})).toHaveLength(1)
 fireEvent.click(dailyRow)
 await screen.findByText(/Records to restore · 12/u)
 expect(daily.preview).toHaveBeenCalledExactlyOnceWith(ledger.id,email)
 expect(daily.confirmRestore).not.toHaveBeenCalled()
 click('Restore Daily Ledger')
 await screen.findByText('Daily Ledger restored.')
 expect(changed).toHaveBeenCalledOnce()
 expect(mocks.restore).not.toHaveBeenCalled()
})
it('never shows another Drive account or treats inaccessible history as empty',async()=>{
 daily.enabled=true
 mocks.history.mockResolvedValue([])
 daily.history.mockResolvedValue({email:'other@example.test',files:[{id:'private',createdTime:'2026-12-01T12:02:00Z',size:'4000'}]})
 mount()
 click('Backup history')
 await screen.findByText('Some backup history could not be read. Showing available versions.')
 expect(screen.queryByText('other@example.test')).toBeNull()
 expect(screen.queryByText('No backup found.')).toBeNull()
 expect(screen.queryByRole('button',{name:/Daily Ledger/u})).toBeNull()
})

it('opens the latest Daily Ledger copy only for the verified Drive account and never auto-restores', async () => {
  daily.enabled=true
  daily.history.mockResolvedValue({email,files:[
    {id:'earlier',createdTime:'2026-12-01T10:00:00Z',size:'2000'},
    {id:'newest',createdTime:'2026-12-02T10:00:00Z',size:'3000'},
  ]})
  daily.preview.mockResolvedValue({email,preview:{toRestore:2,newerLocalRows:1}})
  mount()
  click('Restore backup')
  await screen.findByText('Enter the recovery key for this older backup once.')
  click('Preview latest Daily Ledger backup')
  await screen.findByText(/Records to restore · 2/u)
  expect(daily.preview).toHaveBeenCalledExactlyOnceWith('newest',email)
  expect(daily.confirmRestore).not.toHaveBeenCalled()
  expect(mocks.restore).not.toHaveBeenCalled()
})

it('retries partial authorized history, opens its exact archive and cancels without importing',async()=>{
  daily.enabled=true
  const older={id:'owned-older-daily',createdTime:'2026-12-01T12:02:00Z',size:'4000'}
  mocks.history.mockResolvedValue([])
  mocks.recovery.mockResolvedValue(record)
  daily.history.mockRejectedValueOnce(new Error('unavailable')).mockResolvedValue({email,files:[older]})
  daily.preview.mockResolvedValue({email,preview:{toRestore:12,newerLocalRows:2}})
  mount()
  click('Restore backup')
  await screen.findByText(/Companies 2/u)
  click('Choose an older backup')
  await screen.findByText('Some backup history could not be read. Showing available versions.')
  expect(screen.queryByText('No backup found.')).toBeNull()
  expect(daily.preview).not.toHaveBeenCalled()
  click('Retry backup history')
  fireEvent.click(await screen.findByRole('button',{name:/Daily Ledger/u}))
  await screen.findByText(/Records to restore · 12/u)
  expect(daily.preview).toHaveBeenCalledExactlyOnceWith(older.id,email)
  const previous= daily.cancelRestore.mock.calls.length
  click('Cancel')
  expect(daily.cancelRestore).toHaveBeenCalledTimes(previous+1)
  expect(screen.queryByText(/Records to restore/u)).toBeNull()
  expect(screen.getByRole('heading',{name:'Backup history'})).toBeVisible()
  expect(daily.confirmRestore).not.toHaveBeenCalled()
  expect(mocks.restore).not.toHaveBeenCalled()
  expect(mocks.upload).not.toHaveBeenCalled()
  click('Back to Backup & Restore')
  expect(screen.getByRole('button',{name:'Restore backup'})).toBeVisible()
})

it('requires the active owner before reloading history and previews only the selected archive', async () => {
  const file = { id: 'selected-financial', size: '5000', createdTime: '2026-11-20T12:00:00Z' }
  mocks.session.mockResolvedValueOnce({ data: { session: { user: { id: 'other' } } } })
  mocks.recovery.mockResolvedValue(record)
  mocks.history.mockResolvedValue([file])
  mount()
  click('Backup history')
  await screen.findByText('Sign in to ORBIS online first.')
  expect(mocks.connect).not.toHaveBeenCalled()
  expect(mocks.history).not.toHaveBeenCalled()
  click('Load backup history')
  const selected = await screen.findByRole('button', { name: /5 kB/u })
  expect(mocks.connect).toHaveBeenCalledExactlyOnceWith(actor, email)
  fireEvent.click(selected)
  await screen.findByText(/Companies 2 · Ledger entries 3/u)
  expect(mocks.latest).toHaveBeenCalledExactlyOnceWith(file)
  expect(mocks.restore).not.toHaveBeenCalled()
  expect(mocks.upload).not.toHaveBeenCalled()
})

it('retries a financial preview after a failed read without using stale data or restoring', async () => {
  mocks.recovery.mockResolvedValue(record)
  mocks.latest.mockRejectedValueOnce(new Error('interrupted read'))
  mount()
  click('Restore backup')
  await screen.findByText(/Action not confirmed/u)
  expect(screen.queryByRole('button', { name: 'Restore data' })).toBeNull()
  expect(mocks.preview).not.toHaveBeenCalled()
  click('Preview backup')
  await screen.findByText(/Companies 2 · Ledger entries 3/u)
  expect(mocks.latest).toHaveBeenCalledTimes(2)
  expect(mocks.preview).toHaveBeenCalledExactlyOnceWith(archive, actor, new Uint8Array(32).fill(0xaa))
  expect(mocks.restore).not.toHaveBeenCalled()
})

it('R7 calls the parent only after a verified legacy local restore for the active owner',async()=>{
 const onDailyRestored=vi.fn()
 mocks.dailyInspect.mockResolvedValue({manifest:{},toRestore:2,newerLocalRows:0,toRestoreCategories:0,newerLocalCategories:0,toRestoreCategoryLinks:0,newerLocalCategoryLinks:0})
 mocks.dailyRestore.mockResolvedValue({inserted:2,alreadyPresent:0})
 render(<DriveBackupPanel actor={actor} language="en" onDailyRestored={onDailyRestored}/>)
 fireEvent.click(screen.getByText('Advanced recovery',{selector:'summary'}))
 click('Legacy local-file recovery')
 fireEvent.click(await screen.findByText('Encrypted phone backup and restore',{selector:'summary'}))
 fireEvent.change(screen.getByRole('textbox',{name:'Daily Ledger restore recovery code'}),{target:{value:'0123456789abcdef'.repeat(4)}})
 const file=new File([archive],'fixture.orbisdaily')
 Object.defineProperty(file,'arrayBuffer',{value:async()=>new Uint8Array(archive).buffer})
 fireEvent.change(screen.getByLabelText('Encrypted backup file'),{target:{files:[file]}})
 click('Preview restore')
 await screen.findByText(/To restore: 2/u)
 expect(onDailyRestored).not.toHaveBeenCalled()
 expect(mocks.dailyRestore).not.toHaveBeenCalled()
 fireEvent.click(screen.getByRole('checkbox',{name:'I reviewed the restore preview and confirm'}))
 click('Confirm restore')
 await waitFor(()=>expect(onDailyRestored).toHaveBeenCalledOnce())
 expect(mocks.dailyRestore).toHaveBeenCalledExactlyOnceWith(actor,archive,expect.any(Uint8Array),expect.any(Function))
 expect(mocks.upload).not.toHaveBeenCalled()
})

it('cancels first-time Drive backup without linking a recovery key or uploading', async () => {
  mount()
  click('Back up now')
  await screen.findByRole('button', { name: 'Confirm and back up' })
  click('Cancel')
  expect(screen.queryByRole('button', { name: 'Confirm and back up' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Back up now' })).toBeEnabled()
  expect(mocks.saveKey).not.toHaveBeenCalled()
  expect(mocks.exportBackup).not.toHaveBeenCalled()
  expect(mocks.upload).not.toHaveBeenCalled()
})
