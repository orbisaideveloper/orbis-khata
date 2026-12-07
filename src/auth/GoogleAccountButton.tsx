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

type GoogleProof = { challenge:()=>Promise<{clientId:string;nonce:string;nonceDigest:string}>; verify:(input:{nonce:string;idToken:string})=>Promise<void> }
function GoogleButton({ language, linking, proof, onLinked }: Readonly<{ language: Language; linking: boolean; proof?: GoogleProof; onLinked?:()=>void }>) {
  const button = useRef<HTMLDivElement>(null)
  const saving = useRef(false)
  const [attempt, setAttempt] = useState(0)
  const [active, setActive] = useState(!linking && !proof)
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
        const challenge = await (proof ? proof.challenge() : client.central.googleChallenge(linking))
        const google = await loadGoogle()
        if (!mounted || !target) return
        google.initialize({ client_id: challenge.clientId, nonce: challenge.nonceDigest, callback: response => {
          if (!mounted || saving.current || !response.credential) return
          saving.current = true
          setBusy(true)
          const input={nonce:challenge.nonce,idToken:response.credential}
          const task=proof ? proof.verify(input) : client.auth.authenticateGoogle(input,linking)
          void task.then(() => {
            if (mounted && proof) setActive(false)
            if (mounted && linking) { setStatus('linked'); setActive(false); onLinked?.() }
          })
            .catch(() => { if (mounted) setStatus('failed') })
            .finally(() => { saving.current = false; if (mounted) setBusy(false) })
        } })
        google.renderButton(target, { theme: 'outline', text: 'continue_with', width: Math.min(400, Math.floor(target.clientWidth)) || 400 })
      } catch { if (mounted) setStatus('failed') }
    })()
    return () => { mounted = false; target?.replaceChildren() }
  }, [active, attempt, native, linking, proof, onLinked])

  async function chooseNative() {
    if (!authClient || saving.current) return
    saving.current = true
    setBusy(true)
    setStatus(undefined)
    try {
      const { clientId, nonce, nonceDigest } = await (proof ? proof.challenge() : authClient.central.googleChallenge(linking))
      const { idToken } = await nativeGoogle.choose({ clientId, nonce: nonceDigest })
      if(proof)await proof.verify({nonce,idToken})
      else await authClient.auth.authenticateGoogle({ nonce, idToken }, linking)
      if (linking) { setStatus('linked'); onLinked?.() }
    } catch { setStatus('failed') }
    finally { saving.current = false; setBusy(false) }
  }

  let action = inLanguage(language, 'Google দিয়ে চালিয়ে যান', 'Google से जारी रखें', 'Continue with Google')
  if (proof) {
    action = inLanguage(language, 'Google দিয়ে পরিচয় নিশ্চিত করুন', 'Google से पहचान सत्यापित करें', 'Verify with Google')
  } else if (linking) {
    action = inLanguage(language, 'Google অ্যাকাউন্ট লিঙ্ক করুন', 'Google खाता लिंक करें', 'Link Google account')
  }
  return <div className={linking || proof ? undefined : 'google-login'} aria-busy={busy}>
    {!linking && !proof && <div className="divider">{inLanguage(language, 'অথবা', 'या', 'OR')}</div>}
    {native && <button className={linking || proof ? undefined : 'google-login-button'} type="button" disabled={busy} onClick={() => { void chooseNative() }}>{action}</button>}
    {!native && (linking || proof) && !active && <button type="button" onClick={() => { setStatus(undefined); setActive(true) }}>{action}</button>}
    {!native && active && <div ref={button}/>}
    {status === 'linked' && <p><output>{inLanguage(language, 'Google অ্যাকাউন্ট লিঙ্ক হয়েছে।', 'Google खाता लिंक हो गया।', 'Google account linked.')}</output></p>}
    {status === 'failed' && <>
      <p><output>{proof ? inLanguage(language,'Google পরিচয় নিশ্চিত হয়নি।','Google पहचान सत्यापित नहीं हुई।','Google verification was not confirmed.') : inLanguage(language, 'Google দিয়ে চালিয়ে যাওয়া গেল না। আগে থেকেই ORBIS অ্যাকাউন্ট থাকলে সেই অ্যাকাউন্টে ঢুকে Google লিঙ্ক করুন।',
        'Google से जारी नहीं रख सके। पहले से ORBIS खाता है तो उसमें साइन इन करके Google लिंक करें।',
        'Could not continue with Google. If you already have an ORBIS account, sign in to it and link Google.')}</output></p>
      {!native && <button type="button" disabled={busy} onClick={() => { setStatus(undefined); setAttempt(value => value + 1) }}>
        {inLanguage(language, 'আবার চেষ্টা করুন', 'फिर से कोशिश करें', 'Try again')}
      </button>}
    </>}
  </div>
}

export function GoogleAccountButton({ language, linking = false, onLinked }: Readonly<{ language: Language; linking?: boolean; onLinked?:()=>void }>) {
  return import.meta.env.VITE_KHATA_GOOGLE_SIGN_IN === 'enabled' && authClient
    ? <GoogleButton language={language} linking={linking} onLinked={onLinked}/>
    : null
}

export function GooglePasswordProof({language,proof}:Readonly<{language:Language;proof:GoogleProof}>){
 return import.meta.env.VITE_KHATA_GOOGLE_SIGN_IN === 'enabled' && authClient
  ? <GoogleButton language={language} linking={false} proof={proof}/>
  : <p>{inLanguage(language,'এই বিল্ডে Google যাচাই চালু নেই।','इस बिल्ड में Google सत्यापन उपलब्ध नहीं है।','Google verification is unavailable in this build.')}</p>
}
