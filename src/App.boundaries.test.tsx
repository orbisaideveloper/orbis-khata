import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from './App'
import type {ReactNode} from 'react'
import {readLocation,saveLocation} from './workspace-location'
import {saveLanguage} from './i18n'
import {shareCopy} from './customer-view/copy'
import { resolveKhataView } from './navigation-policy'
const state = vi.hoisted(() => ({ localFirst: false, account: { session: null as null | { user: { id: string; user_metadata: Record<string, string> } }, loading: false, recovery: false, unavailable: false, setRecovery: vi.fn() }, auth: { signOut: vi.fn() } }))
vi.mock('./auth/client', () => ({ authClient: { auth: state.auth } }))
vi.mock('./auth/useAccount', () => ({ useAccount: () => state.account }))
vi.mock('./auth/AccountForm', () => ({ AccountForm: ({ onRecovered }: { onRecovered: () => void }) => <button type="button" onClick={onRecovered}>Finish recovery</button> }))
vi.mock('./auth/CompanyGate', () => ({ CompanyGate: () => <p>Authorized books</p> }))
vi.mock('./native-local/route', async importOriginal=>({...await importOriginal<typeof import('./native-local/route')>(),androidLocalFirst:()=>state.localFirst}))
vi.mock('./lottery/LotteryPage',()=>({default:({controls,owner}:{controls:ReactNode;owner:string})=><section aria-label="Scoped lottery fixture" data-owner={owner}>{controls}</section>}))
vi.mock('./customer-view/CustomerView',()=>({default:({actor}:{actor:string})=><h1>Customer scope: {actor}</h1>}))
beforeEach(() => { state.localFirst=false; state.account = { session: null, loading: false, recovery: false, unavailable: false, setRecovery: vi.fn() }; localStorage.clear(); vi.resetAllMocks() })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
it('moves from public welcome to the authenticated workspace when login completes', () => {
 const view = render(<App />)
 state.account.session = { user: { id: 'u', user_metadata: { orbis_display_id: 'ORB-U-23456789' } } }
 view.rerender(<App />)
 expect(screen.getByText('ORB-U-23456789')).toBeInTheDocument()
})
it('applies the same private-view policy to requested routes and browser history', () => {
 expect(resolveKhataView('welcome', false, false, false)).toBe('welcome')
 expect(resolveKhataView('login', false, false, false)).toBe('login')
 for (const next of ['workspace', 'khata']) {
  expect(resolveKhataView(next, false, false, false)).toBe('welcome')
  expect(resolveKhataView(next, false, true, false)).toBe('welcome')
  expect(resolveKhataView(next, false, true, true)).toBe(next)
  expect(resolveKhataView(next, true, false, false)).toBe(next)
 }
 expect(resolveKhataView('unknown', true, false, false)).toBe('welcome')
})
it('initializes an already restored account directly in its workspace', () => {
  state.account.session = { user: { id: 'u', user_metadata: { orbis_display_id: 'ORB-U-23456789' } } }
  render(<App />); expect(screen.getByText('ORB-U-23456789')).toBeInTheDocument()
})
it('ends recovery only when the account form reports completion', () => {
  state.account.recovery = true; render(<App />)
  fireEvent.click(screen.getByText('Finish recovery')); expect(state.account.setRecovery).toHaveBeenCalledWith(false)
})
it('retries unavailable sessions by reloading the page', () => {
  state.account.unavailable = true; render(<App />)
  const reload = vi.fn(); vi.stubGlobal('window', { location: { reload } })
  try { fireEvent.click(screen.getByRole('button')); expect(reload).toHaveBeenCalledOnce() }
  finally { vi.unstubAllGlobals() }
})

it('requires central login for Customer view even in guest mode',()=>{expect(resolveKhataView('customer',false,true,true)).toBe('welcome');expect(resolveKhataView('customer',true,false,false)).toBe('customer');});

it('acceptance routes from the exact Lottery header shortcut to the same actor’s Customer View',async()=>{
 saveLanguage('en')
 state.account.session={user:{id:'fixture-actor',user_metadata:{}}}
 saveLocation('fixture-actor',{view:'lottery',company:'fixture-company'})
 const other='other-fixture-actor'
 saveLocation(other,{view:'khata',company:'other-fixture-company'})
 const fetch=vi.fn().mockRejectedValue(new Error('Unexpected network'))
 vi.stubGlobal('fetch',fetch)
 render(<App/>)
 const lottery=await screen.findByRole('region',{name:'Scoped lottery fixture'})
 expect(lottery).toHaveAttribute('data-owner','fixture-actor')
 const summary=within(lottery).getByLabelText('More options')
 fireEvent.click(summary)
 fireEvent.click(within(lottery).getByRole('button',{name:shareCopy('en','title')}))
 expect(await screen.findByRole('heading',{name:'Customer scope: fixture-actor'})).toBeVisible()
 expect(readLocation('fixture-actor')).toEqual({view:'customer',company:'fixture-company'})
 expect(readLocation(other)).toEqual({view:'khata',company:'other-fixture-company'})
 expect(fetch).not.toHaveBeenCalled()
})

it('acceptance offers online sign-in on simulated local storage failure without discarding the saved owner',()=>{
 saveLanguage('en')
 state.localFirst=true
 const tryOnlineLogin=vi.fn()
 state.account=Object.assign(state.account,{unavailable:true,diagnosticCode:'SYNTHETIC_STORAGE_FAILURE',tryOnlineLogin})
 saveLocation('offline-owner-fixture',{view:'khata',company:'offline-company-fixture'})
 const app=render(<App/>)
 expect(screen.getByRole('alert')).toHaveTextContent('Android sign-in or offline storage did not open.')
 expect(screen.getByTestId('native-auth-diagnostic')).toHaveTextContent('SYNTHETIC_STORAGE_FAILURE')
 fireEvent.click(screen.getByRole('button',{name:'Sign in again online'}))
 expect(tryOnlineLogin).toHaveBeenCalledOnce()
 expect(state.auth.signOut).not.toHaveBeenCalled()
 expect(readLocation('offline-owner-fixture')).toEqual({view:'khata',company:'offline-company-fixture'})
 expect(app.container.querySelector('input[type=password]')).toBeNull()
})
