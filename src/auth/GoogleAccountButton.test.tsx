import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const mocked = vi.hoisted(() => ({
  native: vi.fn(), choose: vi.fn(), challenge: vi.fn(), authenticate: vi.fn(), clientAvailable: true,
}))
vi.mock('@capacitor/core', () => ({ registerPlugin: () => ({ choose: mocked.choose }) }))
vi.mock('../native/platform', () => ({ isNativeApp: mocked.native }))
vi.mock('./client', () => ({
  get authClient() {
    return mocked.clientAvailable ? {
      central: { googleChallenge: mocked.challenge }, auth: { authenticateGoogle: mocked.authenticate },
    } : undefined
  },
}))

type GoogleInit = { client_id: string; nonce: string; callback: (response: { credential?: string }) => void }
const challenge = { clientId: 'fixture-client', nonce: 'fixture-nonce', nonceDigest: 'fixture-digest' }
const identity = { initialize: vi.fn<(input: GoogleInit) => void>(), renderButton: vi.fn() }
const gisScript = () => document.head.querySelector<HTMLScriptElement>('script[src="https://accounts.google.com/gsi/client"]')
const installIdentity = () => vi.stubGlobal('google', { accounts: { id: identity } })
const callback = () => identity.initialize.mock.calls.at(-1)![0].callback
const submit = async (credential?: string) => { await act(async () => { callback()({ credential }) }) }
async function mount(linking = false) {
  const { GoogleAccountButton } = await import('./GoogleAccountButton')
  return render(<GoogleAccountButton language="en" linking={linking}/>)
}

beforeEach(() => {
  vi.resetModules()
  vi.resetAllMocks()
  vi.stubEnv('VITE_KHATA_GOOGLE_SIGN_IN', 'enabled')
  mocked.clientAvailable = true
  mocked.native.mockReturnValue(false)
  mocked.challenge.mockResolvedValue(challenge)
  mocked.authenticate.mockResolvedValue(undefined)
  mocked.choose.mockResolvedValue({ idToken: 'fixture-native-token' })
})
afterEach(() => {
  cleanup()
  gisScript()?.remove()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

it('keeps Google disabled without an explicit feature flag or a central client', async () => {
  vi.stubEnv('VITE_KHATA_GOOGLE_SIGN_IN', 'disabled')
  const view = await mount()
  expect(view.container).toBeEmptyDOMElement()
  view.unmount()
  vi.stubEnv('VITE_KHATA_GOOGLE_SIGN_IN', 'enabled')
  mocked.clientAvailable = false
  expect((await mount()).container).toBeEmptyDOMElement()
  expect(mocked.challenge).not.toHaveBeenCalled()
  expect(gisScript()).toBeNull()
})

it('loads Web identity services and submits the server-bound proof exactly once', async () => {
  let finish!: () => void
  mocked.authenticate.mockReturnValue(new Promise<void>(resolve => { finish = resolve }))
  const view = await mount()
  await waitFor(() => expect(gisScript()).not.toBeNull())
  expect(mocked.challenge).toHaveBeenCalledExactlyOnceWith(false)
  installIdentity()
  await act(async () => { gisScript()!.dispatchEvent(new Event('load')) })
  await waitFor(() => expect(identity.renderButton).toHaveBeenCalledOnce())
  expect(identity.initialize).toHaveBeenCalledWith({ client_id: challenge.clientId, nonce: challenge.nonceDigest, callback: expect.any(Function) })
  const [target, options] = identity.renderButton.mock.calls[0]
  expect(target).toBeInstanceOf(HTMLElement)
  expect(options).toEqual({ theme: 'outline', text: 'continue_with', width: 400 })
  await submit()
  expect(mocked.authenticate).not.toHaveBeenCalled()
  await submit('fixture-web-token')
  await submit('duplicate-token')
  expect(mocked.authenticate).toHaveBeenCalledExactlyOnceWith({ nonce: challenge.nonce, idToken: 'fixture-web-token' }, false)
  expect(view.container.firstElementChild).toHaveAttribute('aria-busy', 'true')
  await act(async () => finish())
  expect(view.container.firstElementChild).toHaveAttribute('aria-busy', 'false')
  const lateCallback = callback()
  view.unmount()
  lateCallback({ credential: 'stale-token' })
  expect(mocked.authenticate).toHaveBeenCalledOnce()
})

it('requires an explicit existing-account link action and a fresh challenge after an error', async () => {
  installIdentity()
  mocked.authenticate.mockRejectedValueOnce(new Error('denied'))
  await mount(true)
  expect(mocked.challenge).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Link Google account' }))
  await waitFor(() => expect(identity.initialize).toHaveBeenCalledOnce())
  expect(mocked.challenge).toHaveBeenCalledWith(true)
  await submit('first-proof')
  expect(await screen.findByRole('status')).toHaveTextContent('Could not continue with Google')
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await waitFor(() => expect(identity.initialize).toHaveBeenCalledTimes(2))
  expect(mocked.challenge).toHaveBeenCalledTimes(2)
  await submit('replacement-proof')
  expect(await screen.findByRole('status')).toHaveTextContent('Google account linked.')
  expect(mocked.authenticate).toHaveBeenLastCalledWith({ nonce: challenge.nonce, idToken: 'replacement-proof' }, true)
})

it('recovers from failure to load the Google script without submitting any credential', async () => {
  await mount()
  await waitFor(() => expect(gisScript()).not.toBeNull())
  await act(async () => { gisScript()!.dispatchEvent(new Event('error')) })
  expect(await screen.findByRole('status')).toHaveTextContent('Could not continue with Google')
  expect(gisScript()).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await waitFor(() => expect(gisScript()).not.toBeNull())
  await act(async () => { gisScript()!.dispatchEvent(new Event('load')) })
  expect(await screen.findByRole('status')).toHaveTextContent('Could not continue with Google')
  installIdentity()
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await waitFor(() => expect(identity.renderButton).toHaveBeenCalledOnce())
  expect(mocked.authenticate).not.toHaveBeenCalled()
})

it('recovers a failed challenge and ignores the result of an unmounted Web button', async () => {
  installIdentity()
  mocked.challenge.mockRejectedValueOnce(new Error('offline'))
  const view = await mount()
  expect(await screen.findByRole('status')).toHaveTextContent('Could not continue with Google')
  let resolve!: (value: typeof challenge) => void
  mocked.challenge.mockReturnValueOnce(new Promise<typeof challenge>(done => { resolve = done }))
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  view.unmount()
  await act(async () => resolve(challenge))
  expect(identity.initialize).not.toHaveBeenCalled()
  expect(mocked.authenticate).not.toHaveBeenCalled()
})

it('uses the Android credential chooser, handles cancellation and then signs in with the same challenge contract', async () => {
  mocked.native.mockReturnValue(true)
  mocked.choose.mockRejectedValueOnce(new Error('cancelled'))
  await mount()
  const button = screen.getByRole('button', { name: 'Continue with Google' })
  fireEvent.click(button)
  expect(await screen.findByRole('status')).toHaveTextContent('Could not continue with Google')
  expect(mocked.authenticate).not.toHaveBeenCalled()
  expect(button).toBeEnabled()
  fireEvent.click(button)
  await waitFor(() => expect(mocked.authenticate).toHaveBeenCalledExactlyOnceWith({ nonce: challenge.nonce, idToken: 'fixture-native-token' }, false))
  expect(mocked.choose).toHaveBeenCalledWith({ clientId: challenge.clientId, nonce: challenge.nonceDigest })
  expect(gisScript()).toBeNull()
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

it('links an Android Google account only after the user selects the link action', async () => {
  mocked.native.mockReturnValue(true)
  await mount(true)
  expect(mocked.challenge).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Link Google account' }))
  expect(await screen.findByRole('status')).toHaveTextContent('Google account linked.')
  expect(mocked.challenge).toHaveBeenCalledExactlyOnceWith(true)
  expect(mocked.authenticate).toHaveBeenCalledExactlyOnceWith({ nonce: challenge.nonce, idToken: 'fixture-native-token' }, true)
})
