import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from '../App'
import { guideTitles, tourCopy } from '../highlight-steps'
import { LANGUAGE_KEY, translations, type Language } from '../i18n'
import type { LedgerShellLinks } from '../daily-ledger/shell-navigation'
const state = vi.hoisted(() => ({ pendingLedger: null as Promise<void> | null, session: null as null | { user: { id: string } }, loading: false, recovery: false, unavailable: false, setRecovery: vi.fn() }))
const auth = vi.hoisted(() => ({ signOut: vi.fn() }))
vi.mock('./useAccount', () => ({ useAccount: () => state }))
vi.mock('./client', () => ({ authClient: { auth } }))
vi.mock('../profile/CommonAccountProfile',()=>({CommonAccountProfile:()=> <h2>Private profile editor</h2>}))
vi.mock('../daily-ledger/WebDailyLedger', async () => {
  const { default: Ledger } = await import('../daily-ledger/DailyLedger')
  const { DailyLedgerShell } = await import('../daily-ledger/DailyLedgerShell')
  const fixture = { list: async () => [], save: async () => { throw new Error('read-only fixture') } }
  return { default: ({ owner,language,shell }: { owner:string;language:Language;shell:LedgerShellLinks }) => {
    if (state.pendingLedger) throw state.pendingLedger
    return <><h2>Daily Ledger for {owner}</h2><Ledger store={fixture} language={language} shell={shell} shellView={DailyLedgerShell}/></> } }
})
vi.mock('./CompanyGate', () => ({ CompanyGate: ({ userId }: { userId: string }) => <p>Books for {userId}</p> }))
vi.mock('./AccountForm', () => ({ AccountForm: ({ recovery, onRecovered }: { recovery?: boolean; onRecovered: () => void }) => <button onClick={onRecovered}>{recovery ? 'Finish recovery' : 'Account form'}</button> }))
beforeEach(() => {
  vi.resetAllMocks(); localStorage.clear()
  state.session = { user: { id: 'owner-a' } }; state.loading = false; state.recovery = false; state.unavailable = false
})
afterEach(() => { cleanup(); vi.unstubAllEnvs() })
function english() {
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'en' } })
}
it('restores the workspace and passes the authenticated owner to the books', async () => {
  const view = render(<App />); english()
  fireEvent.click(screen.getByRole('button', { name: /Khata Boi/ }))
  expect(screen.getByText('Books for owner-a')).toBeInTheDocument()
  state.session = null; view.rerender(<App />)
  expect(screen.queryByText('Books for owner-a')).toBeNull()
  act(() => window.dispatchEvent(new PopStateEvent('popstate', { state: { khataView: 'khata' } })))
  expect(screen.queryByText('Books for owner-a')).toBeNull()
})
it.each([false, true])('shows logout failure and allows a later successful local logout (throws=%s)', async throws => {
  if (throws) auth.signOut.mockRejectedValueOnce(new Error('offline'))
  else auth.signOut.mockResolvedValueOnce({ error: { message: 'offline' } })
  auth.signOut.mockResolvedValueOnce({ error: null })
  render(<App />); english()
  fireEvent.click(screen.getByRole('button', { name: 'Log out' }))
  await screen.findByRole('alert')
  fireEvent.click(screen.getByRole('button', { name: 'Log out' }))
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  expect(auth.signOut).toHaveBeenLastCalledWith({ scope: 'local' })
})
it('does not expose books while session restoration is pending or unavailable', () => {
  state.loading = true
  const view = render(<App />)
  expect(screen.getByRole('status')).toBeInTheDocument()
  expect(screen.queryByText(/Books for/)).toBeNull()
  state.loading = false; state.unavailable = true; view.rerender(<App />)
  expect(screen.getByRole('alert')).toBeInTheDocument()
  expect(screen.queryByText(/Books for/)).toBeNull()
})
it('routes recovery completion back to session state', () => {
  state.recovery = true
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: 'Finish recovery' }))
  expect(state.setRecovery).toHaveBeenCalledWith(false)
})
it('opens the configured account form from public navigation', () => {
  state.session = null
  render(<App />); english()
  act(() => window.dispatchEvent(new PopStateEvent('popstate', { state: { khataView: 'login' } })))
  fireEvent.click(screen.getByRole('button', { name: 'Account form' }))
  expect(state.setRecovery).toHaveBeenCalledWith(false)
})

it('persists the Help switch and keeps replay and the profile private',async()=>{
 const view=render(<App/>);english()
 expect(screen.queryByText('Private profile editor')).toBeNull()
 fireEvent.click(screen.getByLabelText('More options'))
 expect(screen.queryByRole('button',{name:'Parties'})).toBeNull()
 expect(screen.queryByRole('link',{name:'Privacy Policy'})).toBeNull()
 fireEvent.click(screen.getByRole('button',{name:'Help & Tutorials'}))
 const toggle = screen.getByRole('switch',{name:'Tutorials'})
 expect(toggle).not.toBeChecked()
 expect(screen.getByRole('button', { name: 'Choose a module guide' })).toBeDisabled()
 fireEvent.click(toggle)
 expect(localStorage.getItem('orbis-interactive-onboarding-v3:manual')).toBe('on')
 fireEvent.click(screen.getByRole('button', { name: 'Choose a module guide' }))
 expect(screen.getByText('Choose any available module that fits your needs.')).toBeVisible()
 fireEvent.click(screen.getByRole('button', { name: 'Skip' }))
 expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
 await screen.findByLabelText('More options')
 fireEvent.click(screen.getByRole('button',{name:'Profile'}))
 expect(screen.getByText('Private profile editor')).toBeInTheDocument()
 state.session=null;view.rerender(<App/>)
 expect(screen.queryByText('Private profile editor')).toBeNull()
 act(()=>window.dispatchEvent(new PopStateEvent('popstate',{state:{khataView:'profile'}})))
})
it('restores the saved module for the same signed-in owner without opening the module picker',()=>{
 localStorage.setItem('orbis.khata.location.v1:owner-a',JSON.stringify({view:'khata',company:'c'}));
 const first=render(<App/>);expect(screen.getByText('Books for owner-a')).toBeInTheDocument();first.unmount();render(<App/>);expect(screen.getByText('Books for owner-a')).toBeInTheDocument();expect(screen.queryByRole('button',{name:/Khata Boi.*Open/})).toBeNull();
});

it('uses Android Back to dismiss the menu, then return to the previous books page', () => {
  localStorage.setItem('orbis-interactive-onboarding-v2:automatic', 'off')
  render(<App />); english()
  fireEvent.click(screen.getByRole('button', { name: /Khata Boi/ }))
  fireEvent.click(screen.getByLabelText('More options'))
  expect(screen.queryByRole('button', { name: 'Account & profile' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Parties' }))
  const back = () => {
    const event = new Event('orbis-native-back', { cancelable: true })
    fireEvent(window, event)
    return event.defaultPrevented
  }
  fireEvent.click(screen.getByLabelText('More options'))
  expect(back()).toBe(true)
  expect(screen.getByLabelText('More options').closest('details')?.open).toBe(false)
  expect(back()).toBe(true)
  expect(back()).toBe(false)
})

// Load the real fixture dependencies inside the test budget, before the DOM query clock starts.
async function prepareLedger(signal: AbortSignal) {
  await import('../daily-ledger/WebDailyLedger')
  signal.throwIfAborted()
}

it('opens Web Daily Ledger for two Central accounts and discards the previous account view', async ({ signal }) => {
  await prepareLedger(signal)
  const owner = '01234567-89ab-7def-8123-456789abcdef'
  const other = '11234567-89ab-7def-8123-456789abcdef'
  vi.stubEnv('VITE_KHATA_DAILY_LEDGER_WEB', 'enabled')
  state.session = { user: { id: owner } }
  const view = render(<App />)
  english()
  fireEvent.click(screen.getByRole('button', { name: /Daily Ledger/ }))
  expect(await screen.findByRole('heading', { name: 'Daily Ledger for ' + owner })).toBeVisible()
  state.session = { user: { id: other } }
  view.rerender(<App />)
  expect(screen.queryByRole('heading', { name: 'Daily Ledger for ' + owner })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: /Daily Ledger/ }))
  expect(await screen.findByRole('heading', { name: 'Daily Ledger for ' + other })).toBeVisible()
  state.session = null
  view.rerender(<App />)
  expect(screen.queryByRole('heading', { name: 'Daily Ledger for ' + other })).toBeNull()
})

it('discards a pending Daily Ledger when the owner signs out before it resolves', async ({ signal }) => {
  await prepareLedger(signal)
  vi.stubEnv('VITE_KHATA_DAILY_LEDGER_WEB', 'enabled')
  state.session = { user: { id: '01234567-89ab-7def-8123-456789abcdef' } }
  const view = render(<App />)
  english()
  let release!: () => void
  state.pendingLedger = new Promise<void>(resolve => { release = resolve })
  try {
    fireEvent.click(screen.getByRole('button', { name: /Daily Ledger/ }))
    await act(async () => { await vi.dynamicImportSettled() })
    signal.throwIfAborted()
    expect(screen.getByText(/Connecting/)).toBeVisible()
    state.session = null
    view.rerender(<App />)
    expect(screen.queryByText(/Connecting/)).toBeNull()
  } finally {
    state.pendingLedger = null
    await act(async () => { release() })
  }
  expect(screen.queryByRole('heading', { name: /Daily Ledger for/ })).toBeNull()
  expect(screen.getByRole('button', { name: translations.en.start })).toBeVisible()
})

it('opens Help from a gated Daily Ledger and lists its real replay entry', async ({ signal }) => {
  await prepareLedger(signal)
  const owner = '01234567-89ab-7def-8123-456789abcdef'
  vi.stubEnv('VITE_KHATA_DAILY_LEDGER_WEB', 'enabled')
  state.session = { user: { id: owner } }
  render(<App />); english()
  fireEvent.click(screen.getByRole('button', { name: /Daily Ledger/ }))
  expect(await screen.findByRole('heading', { name: 'Daily Ledger for ' + owner })).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Open navigation' }))
  fireEvent.click(screen.getByRole('button', { name: /Help & Tutorials/ }))
  fireEvent.click(screen.getByRole('switch', { name: 'Tutorials' }))
  fireEvent.click(screen.getByRole('button', { name: 'Daily Ledger guide' }))
  expect(await screen.findByRole('complementary', { name: 'Daily Ledger guide' })).toBeVisible()
})

it.each(['bn', 'hi', 'en'] as const)('persists %s through sign-in, workspace and intentional module guidance', async language => {
  const owner = '01234567-89ab-7def-8123-456789abcdef'
  vi.stubEnv('VITE_KHATA_DAILY_LEDGER_WEB', 'enabled')
  state.session = null
  const app = render(<App />)
  fireEvent.change(screen.getByRole('combobox'), { target: { value: language } })
  expect(localStorage.getItem(LANGUAGE_KEY)).toBe(language)
  fireEvent.click(screen.getByRole('button', { name: translations[language].start }))
  expect(screen.getByRole('button', { name: 'Account form' })).toBeVisible()
  expect(screen.getByRole('heading', { name: translations[language].back })).toBeVisible()
  expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
  state.session = { user: { id: owner } }
  app.rerender(<App />)
  expect(screen.getByRole('combobox')).toHaveValue(language)
  expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
  const help = () => {
    fireEvent.click(screen.getByLabelText(/আরও বিকল্প|अन्य विकल्प|More options/))
    fireEvent.click(screen.getByRole('button', { name: /সহায়তা ও টিউটোরিয়াল|सहायता और ट्यूटोरियल|Help & Tutorials/ }))
  }
  help()
  const toggle = screen.getByRole('switch', { name: /^(টিউটোরিয়াল|ट्यूटोरियल|Tutorials)$/ })
  expect(toggle).not.toBeChecked()
  fireEvent.click(toggle)
  expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: guideTitles.daily[language] }))
  const daily = await screen.findByRole('complementary', { name: guideTitles.daily[language] })
  expect(daily.querySelector('h2')).toHaveFocus()
  fireEvent.click(within(daily).getByRole('button', { name: tourCopy[language].skip }))
  expect(screen.queryByRole('complementary')).toBeNull()
  app.unmount()
  render(<App />)
  expect(document.documentElement.lang).toBe(language)
  act(() => window.dispatchEvent(new PopStateEvent('popstate', { state: { khataView: 'workspace' } })))
  fireEvent.click(screen.getByRole('button', { name: /দৈনিক হিসাব|दैनिक हिसाब|Daily Ledger/ }))
  expect(screen.queryByRole('complementary')).toBeNull()
  act(() => window.dispatchEvent(new PopStateEvent('popstate', { state: { khataView: 'workspace' } })))
  fireEvent.click(screen.getByRole('button', { name: new RegExp(language === "hi" ? "खाता बही" : translations[language].khata) }))
  expect(screen.getByText('Books for ' + owner)).toBeVisible()
  expect(screen.queryByRole('complementary')).not.toBeInTheDocument()
  help()
  expect(screen.getByRole('switch', { name: /^(টিউটোরিয়াল|ट्यूटोरियल|Tutorials)$/ })).toBeChecked()
  fireEvent.click(screen.getByRole('button', { name: guideTitles.khata[language] }))
  expect(screen.getByRole('complementary', { name: guideTitles.khata[language] })).toBeVisible()
})
