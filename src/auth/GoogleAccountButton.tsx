import { registerPlugin } from '@capacitor/core'
import { useEffect, useRef, useState } from 'react'
import type { Language } from '../i18n'
import { inLanguage } from '../localize'
import { isNativeApp } from '../native/platform'
import { authClient } from './client'

interface IdentityServices {
  initialize(input: { client_id: string; nonce: string; callback: (response: { credential?: string }) => void }): void
  renderButton(target: HTMLElement, options: { theme: 'outline'; text: 'continue_with'; width?: number }): void
}

function identityServices() {
  return (window as Window & { google?: { accounts?: { id?: IdentityServices } } }).google?.accounts?.id
}

let script: Promise<IdentityServices> | undefined
function loadGoogle() {
  if (identityServices()) return Promise.resolve(identityServices()!)
  script ??= new Promise<IdentityServices>((resolve, reject) => {
    const tag = document.createElement('script')
    tag.src = 'https://accounts.google.com/gsi/client'
    tag.async = true
    tag.onload = () => {
      const api = identityServices()
      if (api) resolve(api)
      else reject(new Error('Google Identity Services unavailable'))
    }
    tag.onerror = () => { tag.remove(); reject(new Error('Google Identity Services unavailable')) }
    document.head.append(tag)
  }).catch(error => { script = undefined; throw error })
  return script
}

const nativeGoogle = registerPlugin<{
  choose(input: { clientId: string; nonce: string }): Promise<{ idToken: string }>
}>('OrbisGoogleIdentity')

function GoogleButton({ language, linking }: Readonly<{ language: Language; linking: boolean }>) {
  const button = useRef<HTMLDivElement>(null)
  const saving = useRef(false)
  const [attempt, setAttempt] = useState(0)
  const [active, setActive] = useState(!linking)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<'failed' | 'linked'>()
  const native = isNativeApp()

  useEffect(() => {
    if (!active || native || !authClient) return
    const client = authClient
    const target = button.current
    let mounted = true
    void (async () => {
      try {
        const challenge = await client.central.googleChallenge(linking)
        const google = await loadGoogle()
        if (!mounted || !target) return
        google.initialize({ client_id: challenge.clientId, nonce: challenge.nonceDigest, callback: response => {
          if (!mounted || saving.current || !response.credential) return
          saving.current = true
          setBusy(true)
          void client.auth.authenticateGoogle({ nonce: challenge.nonce, idToken: response.credential }, linking)
            .then(() => { if (mounted && linking) { setStatus('linked'); setActive(false) } })
            .catch(() => { if (mounted) setStatus('failed') })
            .finally(() => { saving.current = false; if (mounted) setBusy(false) })
        } })
        google.renderButton(target, { theme: 'outline', text: 'continue_with', width: Math.min(400, Math.floor(target.clientWidth)) || 400 })
      } catch { if (mounted) setStatus('failed') }
    })()
    return () => { mounted = false; target?.replaceChildren() }
  }, [active, attempt, native, linking])

  async function chooseNative() {
    if (!authClient || saving.current) return
    saving.current = true
    setBusy(true)
    setStatus(undefined)
    try {
      const { clientId, nonce, nonceDigest } = await authClient.central.googleChallenge(linking)
      const { idToken } = await nativeGoogle.choose({ clientId, nonce: nonceDigest })
      await authClient.auth.authenticateGoogle({ nonce, idToken }, linking)
      if (linking) setStatus('linked')
    } catch { setStatus('failed') }
    finally { saving.current = false; setBusy(false) }
  }

  const action = linking
    ? inLanguage(language, 'Google অ্যাকাউন্ট লিঙ্ক করুন', 'Google खाता लिंक करें', 'Link Google account')
    : inLanguage(language, 'Google দিয়ে চালিয়ে যান', 'Google से जारी रखें', 'Continue with Google')
  return <div className={linking ? undefined : 'google-login'} aria-busy={busy}>
    {!linking && <div className="divider">{inLanguage(language, 'অথবা', 'या', 'OR')}</div>}
    {native && <button className={linking ? undefined : 'google-login-button'} type="button" disabled={busy} onClick={() => { void chooseNative() }}>{action}</button>}
    {!native && linking && !active && <button type="button" onClick={() => { setStatus(undefined); setActive(true) }}>{action}</button>}
    {!native && active && <div ref={button}/>}
    {status === 'linked' && <p><output>{inLanguage(language, 'Google অ্যাকাউন্ট লিঙ্ক হয়েছে।', 'Google खाता लिंक हो गया।', 'Google account linked.')}</output></p>}
    {status === 'failed' && <>
      <p><output>{inLanguage(language, 'Google দিয়ে চালিয়ে যাওয়া গেল না। আগে থেকেই ORBIS অ্যাকাউন্ট থাকলে সেই অ্যাকাউন্টে ঢুকে Google লিঙ্ক করুন।',
        'Google से जारी नहीं रख सके। पहले से ORBIS खाता है तो उसमें साइन इन करके Google लिंक करें।',
        'Could not continue with Google. If you already have an ORBIS account, sign in to it and link Google.')}</output></p>
      {!native && <button type="button" disabled={busy} onClick={() => { setStatus(undefined); setAttempt(value => value + 1) }}>
        {inLanguage(language, 'আবার চেষ্টা করুন', 'फिर से कोशिश करें', 'Try again')}
      </button>}
    </>}
  </div>
}

export function GoogleAccountButton({ language, linking = false }: Readonly<{ language: Language; linking?: boolean }>) {
  return import.meta.env.VITE_KHATA_GOOGLE_SIGN_IN === 'enabled' && authClient
    ? <GoogleButton language={language} linking={linking}/>
    : null
}
