import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import App from './App'
import { useNativeCompanySync } from './native-local/company-sync'
import { useForegroundDriveAutoBackup } from './native-local/auto-drive-backup'
import { useStatementRelay } from './customer-view/relay/foreground'

const owner = '11111111-1111-7111-8111-111111111111'

vi.mock('./auth/GoogleAccountButton',()=>({GoogleAccountButton:({linking}:{linking?:boolean})=>linking?<button>Link Google account</button>:null}))
vi.mock('./profile/CommonAccountProfile',()=>({CommonAccountProfile:()=> <p>Personal information</p>}))
vi.mock('./auth/client', () => ({ authClient: {} }))
vi.mock('./auth/useAccount', () => ({
  useAccount: () => ({ session: { user: { id: owner } }, loading: false }),
}))
vi.mock('./native-local/route', () => ({ androidLocalFirst: () => true }))
vi.mock('./native-local/company-sync', () => ({ useNativeCompanySync: vi.fn() }))
vi.mock('./native-local/auto-drive-backup', () => ({ useForegroundDriveAutoBackup: vi.fn() }))
vi.mock('./customer-view/relay/foreground', () => ({ useStatementRelay: vi.fn() }))
vi.mock('./native-local/DriveBackupPanel', () => ({
  DriveBackupPanel: ({ actor,onDailyRestored }: { actor: string; onDailyRestored:()=>void }) => <><p>Drive owner {actor}</p><button type="button" onClick={onDailyRestored}>Unified backup for {actor}</button></>,
}))
vi.mock('./daily-ledger/AndroidLedgerLocalBackup', () => ({
  default: ({ owner, onRestored }: { owner: string; onRestored: () => void }) =>
    <button type="button" onClick={onRestored}>Local recovery for {owner}</button>,
}))
vi.mock('./daily-ledger/AndroidDailyLedger', () => ({
  default: () => <p>Daily Ledger Home</p>,
}))

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

it('places Android recovery under the authenticated backup destination and leaves the Daily Ledger home unobstructed', async () => {
  vi.stubEnv('VITE_KHATA_DAILY_LEDGER', 'enabled')
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  localStorage.setItem('orbis-khata-ui-language-v1', 'en')
  const refreshed = vi.fn()
  window.addEventListener('khata-refresh', refreshed, { once: true })
  try {
    render(<App />)
    expect(useNativeCompanySync).toHaveBeenLastCalledWith(owner)
    expect(useStatementRelay).toHaveBeenLastCalledWith(owner)
    expect(useForegroundDriveAutoBackup).toHaveBeenLastCalledWith(owner)
    fireEvent.click(screen.getByText(/Daily accounts|Daily Ledger/i))
    await screen.findByText('Daily Ledger Home')
    expect(screen.queryByRole('button', { name: /recovery for|daily drive for/i })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Modules' }))
    fireEvent.click(screen.getByLabelText('More options'))
    fireEvent.click(screen.getByRole('button', { name: 'Backup & Restore' }))
    expect(screen.getByText('Drive owner ' + owner)).toBeVisible()
    expect(await screen.findByRole('button', { name: 'Unified backup for ' + owner })).toBeVisible()
    fireEvent.click(screen.getByText('Daily Ledger local file recovery'))
    fireEvent.click(await screen.findByRole('button', { name: 'Local recovery for ' + owner }))
    expect(refreshed).toHaveBeenCalledOnce()
  } finally {
    window.removeEventListener('khata-refresh', refreshed)
  }
})

it('places the existing link action exclusively in Security without pretending to know password or account status', async () => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  localStorage.setItem('orbis-khata-ui-language-v1','en')
  const first=render(<App />)
  fireEvent.click(screen.getByLabelText('More options'))
  fireEvent.click(screen.getByRole('button',{name:'Profile'}))
  expect(screen.getByText('Personal information')).toBeVisible()
  expect(screen.queryByRole('button',{name:'Link Google account'})).toBeNull()
  first.unmount()
  window.history.replaceState(null,'','/')
  render(<App />)
  fireEvent.click(screen.getByLabelText('More options'))
  fireEvent.click(screen.getByRole('button',{name:'Security & sign-in'}))
  expect(screen.getByRole('button',{name:'Link Google account'})).toBeVisible()
  expect(await screen.findByText('The linked account list cannot be verified here yet.')).toBeVisible()
  expect(document.querySelector('input[type="password"]')).toBeNull()
})
