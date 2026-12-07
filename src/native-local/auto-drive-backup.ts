import { useEffect, useState } from 'react'
import { requestDriveRecovery } from '../accounting/api'
import { authClient } from '../auth/client'
import { isAccountRecovery, recoveryKeyBytes } from '../sync/account-recovery'
import { connectBackupDrive } from '../sync/drive-backup'
import { dailyLedgerEnabled } from '../daily-ledger/availability'
import { backUpArchiveSet } from './backup-set'

const changed = 'khata-drive-backup-setting'
const pref = (actor: string, key: string) => 'khata.drive-backup.' + actor + '.' + key
type Receipt = Readonly<{ verifiedAt: number; slot: number; email: string | null }>
function readReceipt(actor: string): Receipt {
  if (!dailyLedgerEnabled()) return {
    verifiedAt: Number(localStorage.getItem(pref(actor, 'verified-at'))) || 0,
    slot: Number(localStorage.getItem(pref(actor, 'completed-slot'))) || 0,
    email: localStorage.getItem(pref(actor, 'verified-email')),
  }
  try {
    const saved = JSON.parse(localStorage.getItem(pref(actor, 'set-v2')) ?? 'null') as Receipt | null
    if (saved && Number.isSafeInteger(saved.verifiedAt) && Number.isSafeInteger(saved.slot) &&
      typeof saved.email === 'string') return saved
  } catch { /* Missing or unreadable metadata does not verify a backup. */ }
  return { verifiedAt: 0, slot: 0, email: null }
}

export function latestDriveBackupSlot(now: Date): number {
  const slot = new Date(now)
  slot.setHours(now.getHours() < 12 ? 0 : 12, 0, 0, 0)
  return slot.getTime()
}

function recordDriveBackupIssue(actor: string, issue: string) {
  localStorage.setItem(pref(actor, 'issue'), issue)
  window.dispatchEvent(new Event(changed))
}

function enabled(actor: string) {
  return localStorage.getItem(pref(actor, 'auto')) !== 'off'
}

function consentedEmail(actor: string) {
  return localStorage.getItem(pref(actor, 'authorized-email'))
}

export function recordDriveBackupConsent(actor: string, email: string) {
  localStorage.setItem(pref(actor, 'authorized-email'), email)
  window.dispatchEvent(new Event(changed))
}

function mayAutoConnect(actor: string, email: string | null = consentedEmail(actor)) {
  // Preserve old, explicitly enabled backup. A new ON preference alone never allows access.
  return enabled(actor) && (Boolean(email) || localStorage.getItem(pref(actor, 'auto')) === 'on')
}

export function recordVerifiedDriveBackup(actor: string, time = Date.now(), slot = time, email?: string) {
  if (dailyLedgerEnabled()) {
    if (!email) throw new Error('BACKUP_ACCOUNT_REQUIRED')
    localStorage.setItem(pref(actor, 'set-v2'), JSON.stringify({ verifiedAt: time, slot, email }))
  } else {
    if (email) localStorage.setItem(pref(actor, 'verified-email'), email)
    localStorage.setItem(pref(actor, 'verified-at'), String(time))
    localStorage.setItem(pref(actor, 'completed-slot'), String(slot))
  }
  localStorage.removeItem(pref(actor, 'issue'))
  window.dispatchEvent(new Event(changed))
}

export function useDriveAutoBackupSetting(actor: string) {
  const read = (owner: string) => {
    const receipt = readReceipt(owner)
    return { on: enabled(owner), verifiedAt: receipt.verifiedAt, verifiedEmail: receipt.email,
      authorizedEmail: consentedEmail(owner), issue: localStorage.getItem(pref(owner, 'issue')) }
  }
  const [state, setState] = useState(() => read(actor))
  useEffect(() => {
    const refresh = () => setState(read(actor))
    window.addEventListener(changed, refresh)
    return () => window.removeEventListener(changed, refresh)
  }, [actor])
  const toggle = (on: boolean) => {
    const previousVerified=readReceipt(actor).email
    if (on && previousVerified && !consentedEmail(actor)) {
      localStorage.setItem(pref(actor, 'authorized-email'), previousVerified)
    }
    localStorage.setItem(pref(actor, 'auto'), on ? 'preferred-on' : 'off')
    window.dispatchEvent(new Event(changed))
  }
  return { ...state, toggle }
}

let uploading = false

export async function withDriveBackupUpload(action: () => Promise<void>) {
  if (uploading) throw new Error('DRIVE_BACKUP_BUSY')
  uploading = true
  try {
    await action()
  } finally {
    uploading = false
  }
}

export function useForegroundDriveAutoBackup(actor: string | null | undefined) {
  useEffect(() => {
    if (!actor) return
    let disposed = false
    let retryAt = 0
    const available = () => !disposed && mayAutoConnect(actor) && navigator.onLine && document.visibilityState !== 'hidden'
    const check = async () => {
      if (uploading || !available() || Date.now() < retryAt) return
      const slot = latestDriveBackupSlot(new Date())
      if (readReceipt(actor).slot >= slot) return
      try {
        await withDriveBackupUpload(async () => {
          const session = await authClient?.auth.getSession()
          if (session?.error || session?.data.session?.user.id !== actor) throw new Error('BACKUP_NEEDS_SIGN_IN')
          const recovery = await requestDriveRecovery(actor)
          if (!isAccountRecovery(recovery)) throw new Error('BACKUP_NEEDS_RECOVERY_LINK')
          const approved = consentedEmail(actor)
          if (approved && approved.toLowerCase() !== recovery.email.toLowerCase()) throw new Error('BACKUP_NEEDS_RECOVERY_LINK')
          if (!available()) return
          const drive = await connectBackupDrive(actor, recovery.email, true)
          const email = await drive.accountEmail()
          const runtime = await import('./runtime')
          if (!available() || runtime.nativeLocalActor() !== actor) return
          const previous = await drive.hasBackup() ? await drive.latest() : undefined
          if (previous) await runtime.previewNativeFinancialBackup(previous, actor, recoveryKeyBytes(recovery.key))
          await backUpArchiveSet({ actor, record: recovery, drive, runtime, previous,
            includeDaily: dailyLedgerEnabled(), silent: true,
            available: () => available() && runtime.nativeLocalActor() === actor })
          recordVerifiedDriveBackup(actor, Date.now(), slot, email)
        })
      } catch (error) {
        retryAt = Date.now() + 5 * 60_000
        const code = error instanceof Error ? error.message : ''
        recordDriveBackupIssue(actor, ['BACKUP_NEEDS_SIGN_IN', 'BACKUP_NEEDS_RECOVERY_LINK', 'BACKUP_DAILY_INCOMPLETE'].includes(code) ? code : 'BACKUP_FAILED')
      }
    }
    const wake = () => { void check() }
    const online = () => { retryAt = 0; wake() }
    const timer = window.setInterval(wake, 30_000)
    window.addEventListener('online', online)
    window.addEventListener(changed, wake)
    document.addEventListener('visibilitychange', wake)
    wake()
    return () => {
      disposed = true
      window.clearInterval(timer)
      window.removeEventListener('online', online)
      window.removeEventListener(changed, wake)
      document.removeEventListener('visibilitychange', wake)
    }
  }, [actor])
}
