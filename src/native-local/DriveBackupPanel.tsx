import { Check, ChevronRight, Cloud, History, LockKeyhole, RotateCcw } from 'lucide-react'
import { useSettingsChildBack } from '../settings-child-back'
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { money } from '../accounting/model'
import { requestDriveRecovery } from '../accounting/api'
import { isAccountRecovery, recoveryKeyBytes, type AccountRecovery } from '../sync/account-recovery'
import { authClient } from '../auth/client'
import type { Language } from '../i18n'
import { inLanguage } from '../localize'
import { connectBackupDrive, type DriveBackupVersion } from '../sync/drive-backup'
import { recordDriveBackupConsent, recordVerifiedDriveBackup, useDriveAutoBackupSetting, withDriveBackupUpload } from './auto-drive-backup'
import { dailyLedgerEnabled } from '../daily-ledger/availability'
import { backUpArchiveSet } from './backup-set'
import { generateFinancialBackupKey } from '../sync/financial-backup'
import { nativeDailyDriveWorkflow } from './daily-drive-workflow'
import { createDriveViewLifecycle } from './drive-view-lifecycle'
import { unifiedBackupHistory, type HistoryRow } from './unified-backup-history'

const LocalRecovery = lazy(() => import('../daily-ledger/AndroidLedgerLocalBackup'))

export function DriveBackupPanel({ actor, language, onDailyRestored }: Readonly<{ actor: string; language: Language; onDailyRestored?:()=>void }>) {
  const t = (bn: string, hi: string, en: string) => inLanguage(language, bn, hi, en)
  const autoBackup = useDriveAutoBackupSetting(actor)
  const [copy, setCopy] = useState<Awaited<ReturnType<typeof import('./runtime').openNativeFinancialBackupCopy>>>()
  const [page,setPage] = useState<'overview'|'restore'|'history'|'legacy'>('overview')
  const [selected, setSelected] = useState<string[]>([])
  const selectedIds = useMemo(() => new Set(selected), [selected])
  const recoveredCompanies = useMemo(() => copy?.map(company => ({
    ...company, eligibleIds: new Set(company.selectable),
  })), [copy])
  const [versions, setVersions] = useState<{ email: string; rows: HistoryRow[]; partial: boolean }>()
  const [dailyPreview,setDailyPreview]=useState<Awaited<ReturnType<ReturnType<typeof nativeDailyDriveWorkflow>['preview']>>>()
  const lifecycle = useMemo(createDriveViewLifecycle, [actor])
  const daily=useMemo(()=>nativeDailyDriveWorkflow(actor,()=>lifecycle.live()&&navigator.onLine),[actor,lifecycle])
  useEffect(()=>{lifecycle.start();return()=>{lifecycle.stop();daily.cancelRestore()}},[daily,lifecycle])
  const [authorizedEmail, setAuthorizedEmail] = useState<string>()
  const [confirmEmail, setConfirmEmail] = useState<string>()
  const [key, setKey] = useState('')
  const [legacySelection, setLegacySelection] = useState<{ version: DriveBackupVersion; email: string }>()
  const [legacyKeyNeeded, setLegacyKeyNeeded] = useState(false)
  const [preview, setPreview] = useState<{ archive: Uint8Array<ArrayBuffer>; record: AccountRecovery; companies: number; entries: number; version?: DriveBackupVersion }>()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const pending = useRef(false)
  async function run(action: () => Promise<void>) {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setMessage('')
    setCopy(undefined)
    try {
      const session = await authClient?.auth.getSession()
      if (session?.error || session?.data.session?.user.id !== actor) {
        setMessage(t('আগে অনলাইনে ORBIS-এ সাইন ইন করুন।', 'पहले ऑनलाइन ORBIS में साइन इन करें।', 'Sign in to ORBIS online first.'))
        return
      }
      await action()
    } catch (error) {
      if (error instanceof Error && error.message === 'BACKUP_DAILY_INCOMPLETE') {
        setMessage(t('খাতা ও লটারি যাচাই হয়েছে। দৈনিক হিসাব বাকি। আবার চেষ্টা করুন।', 'खाता और लॉटरी सत्यापित हैं। दैनिक हिसाब बाकी है। फिर कोशिश करें।', 'Khata and Lottery verified. Daily Ledger backup is incomplete. Retry or review its Drive history.'))
      } else if (error instanceof Error && error.message === 'FINANCIAL_RESTORE_SELECTION_CONFLICT') {
        setMessage(t('বাছাই করা হিসাব আর নিরাপদে যোগ করা যাচ্ছে না। কপি আবার খুলুন।', 'चुना गया हिसाब अब सुरक्षित रूप से नहीं जोड़ा जा सकता। कॉपी फिर से खोलें।', 'The selection can no longer be restored safely. Reopen the recovered copy.'))
      } else if (error instanceof Error && error.message === 'FINANCIAL_RESTORE_COMPANY_CONFLICT') {
        setMessage(t('একই কোম্পানির হিসাব দুই কপিতে আলাদা। পুরোনো হিসাব আলাদা করে খুলে দেখুন।', 'एक ही कंपनी का हिसाब दोनों कॉपियों में अलग है। पुरानी कॉपी अलग से देखें।', 'The same company differs between copies. Open the recovered copy to review it.'))
      } else if (error instanceof Error && error.message === 'FINANCIAL_RESTORE_PENDING_CHANGES') {
        setMessage(t('ফোনে অসম্পূর্ণ পরিবর্তন আছে। রিস্টোর থামানো হয়েছে।', 'फ़ोन पर कुछ बदलाव अभी बाकी हैं। बहाली रोक दी गई है।', 'Pending changes on this phone prevented restore.'))
      } else if (error instanceof Error && error.message === 'FINANCIAL_RESTORE_DELETED_MASTER_CONFLICT') {
        setMessage(t('এই ব্যাকআপে পরে মোছা পার্টি বা আইটেম আছে। চলতি খাতায় কোনো পরিবর্তন হয়নি।', 'इस बैकअप में बाद में हटाई गई पार्टी या आइटम हैं। मौजूदा खाते में कोई बदलाव नहीं हुआ।', 'This backup contains a party or item deleted later. Your current books were not changed.'))
      } else {
        setMessage(t('কাজটি নিশ্চিত হয়নি। Google অ্যাকাউন্ট, সংযোগ ও চাবি পরীক্ষা করুন।', 'कार्रवाई की पुष्टि नहीं हुई। Google खाता, कनेक्शन और कुंजी जाँचें।', 'Action not confirmed. Check the Google account, connection and key.'))
      }
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  async function openDrive(preferred?: string) {
    const linked = await requestDriveRecovery(actor)
    if (linked !== null && !isAccountRecovery(linked)) throw new Error('KHATA_RECOVERY_RECORD_INVALID')
    const emailHint = linked?.email || preferred || autoBackup.authorizedEmail || undefined
    const drive = emailHint ? await connectBackupDrive(actor, emailHint) : await connectBackupDrive(actor)
    const email = await drive.accountEmail()
    setAuthorizedEmail(email)
    return { linked, drive, email }
  }

  async function connect() {
    const { email } = await openDrive()
    recordDriveBackupConsent(actor, email)
  }

  function closePage() {
    setPage('overview')
    setPreview(undefined)
    setLegacySelection(undefined)
    setLegacyKeyNeeded(false)
    setKey('')
    setConfirmEmail(undefined)
    setVersions(undefined)
    daily.cancelRestore();setDailyPreview(undefined)
    setCopy(undefined)
    setSelected([])
    setMessage('')
  }

  useSettingsChildBack(page!=='overview', busy, closePage)

  async function link(record: AccountRecovery) {
    const saved = await requestDriveRecovery(actor, record)
    if (saved?.key !== record.key || saved.email !== record.email) throw new Error('KHATA_RECOVERY_LINK_CONFLICT')
  }

  function askForLegacyKey() {
    setLegacyKeyNeeded(true)
    setMessage(t('পুরোনো ব্যাকআপ খুলতে তার রিকভারি চাবি একবার দিন।', 'पुराना बैकअप खोलने के लिए उसकी रिकवरी कुंजी एक बार दें।', 'Enter the recovery key for this older backup once.'))
  }

  async function backup() {
    const local = await import('./runtime')
    const deviceKey = await local.readNativeDriveRecoveryKey(actor)
    const { linked, drive, email } = await openDrive(confirmEmail)
    const hasBackup = await drive.hasBackup()
    if (hasBackup && !linked && !deviceKey) {
      setMessage(t('আগের ব্যাকআপ পেয়েছি। আগে ব্যাকআপ দেখুন।', 'पुराना बैकअप मिला। पहले उसका पूर्वावलोकन देखें।', 'An existing backup was found. Preview it first.'))
      setConfirmEmail(undefined)
      return
    }
    if (!linked && confirmEmail !== email) {
      setConfirmEmail(email)
      return
    }
    const code = linked?.key || deviceKey || Array.from(generateFinancialBackupKey(), byte => byte.toString(16).padStart(2, '0')).join('')
    const secret = recoveryKeyBytes(code)
    const previous = hasBackup ? await drive.latest() : undefined
    if (previous) await local.previewNativeFinancialBackup(previous, actor, secret)
    const includeDaily = dailyLedgerEnabled()
    const available = () => lifecycle.live() && local.nativeLocalActor() === actor && (!includeDaily || navigator.onLine)
    if (!available()) throw new Error('BACKUP_INTERRUPTED')
    if (!linked) await link({ email, key: code })
    await local.saveNativeDriveRecoveryKey(actor, code)
    await backUpArchiveSet({ actor, record: { email, key: code }, drive, runtime: local, previous, includeDaily,
      silent: false, available })
    if (!available()) throw new Error('BACKUP_INTERRUPTED')
    const verifiedAt = Date.now()
    recordVerifiedDriveBackup(actor, verifiedAt, verifiedAt, email)
    setPreview(undefined)
    setVersions(undefined)
    setConfirmEmail(undefined)
    setLegacyKeyNeeded(false)
    setKey('')
    setMessage(t('Drive-এ ব্যাকআপ সেভ হয়েছে।', 'Drive में बैकअप सहेजा गया।', 'Backup saved to Drive.') + ' ' + email)
  }
  async function history() {
    setVersions(undefined)
    daily.cancelRestore();setDailyPreview(undefined)
    const { drive, email } = await openDrive()
    const [financial,ledger] = await Promise.allSettled([drive.history(),dailyLedgerEnabled()?nativeDailyDriveWorkflow(actor,()=>lifecycle.live()&&navigator.onLine,undefined,true).history():Promise.resolve(null)])
    if(!lifecycle.live())return
    const other=ledger.status==='fulfilled'&&ledger.value?.email===email ? ledger.value.files : []
    setVersions({email,
      rows:unifiedBackupHistory(financial.status==='fulfilled'?financial.value:[],other),
      partial:financial.status==='rejected'||(dailyLedgerEnabled()&&(ledger.status==='rejected'||ledger.value?.email!==email)),
    })
  }
  async function openHistoryRow(row:HistoryRow,email:string){
    setPreview(undefined);setDailyPreview(undefined)
    daily.cancelRestore()
    if(row.source==='financial'){
      setLegacySelection({version:row.file,email})
      setPage('restore')
      await inspect(row.file,email)
    }else{
      setLegacyKeyNeeded(false);setKey('');setLegacySelection(undefined)
      const next=await daily.preview(row.file.id,email)
      if(lifecycle.live()){setDailyPreview(next);setPage('restore')}
    }
  }
  async function previewLatestLedger() {
    const { email, files } = await daily.history()
    const latest = unifiedBackupHistory([], files)[0]
    if (email !== accountEmail) throw new Error('DRIVE_ACCOUNT_CHANGED')
    if (latest) {
      await openHistoryRow(latest,email)
    } else {
      setMessage(t('দৈনিক হিসাবের ব্যাকআপ পাওয়া যায়নি।','दैनिक हिसाब का बैकअप नहीं मिला।','No Daily Ledger backup found.'))
    }
  }

  async function confirmDailyRestore(){
    if(!dailyPreview)return
    setDailyPreview(undefined)
    await daily.confirmRestore()
    if(!lifecycle.live())return
    setMessage(t('দৈনিক হিসাব ফিরেছে।','दैनिक हिसाब बहाल हुआ।','Daily Ledger restored.'))
    onDailyRestored?.()
  }

  async function inspect(version?: DriveBackupVersion, expectedEmail?: string) {
    const local = await import('./runtime')
    const deviceKey = await local.readNativeDriveRecoveryKey(actor)
    const { linked, drive, email } = await openDrive()
    if (expectedEmail && expectedEmail !== email) throw new Error('DRIVE_ACCOUNT_CHANGED')
    const archive = version ? await drive.latest(version) : await drive.latest()
    const code = linked?.key || key.trim().toLowerCase() || deviceKey
    if (!code) {
      setLegacySelection(version ? { version, email } : undefined)
      askForLegacyKey()
      return
    }
    const details = await local.previewNativeFinancialBackup(archive, actor, recoveryKeyBytes(code))
    setPreview({ archive, record: { email, key: code }, version, ...details })
    setLegacySelection(undefined)
    setLegacyKeyNeeded(false)
    setKey('')
  }
  async function linkPreview() {
    if (!preview) return
    const local = await import('./runtime')
    const { linked, drive, email } = await openDrive(preview.record.email)
    if (email !== preview.record.email || (linked && linked.key !== preview.record.key)) throw new Error('KHATA_RECOVERY_LINK_CONFLICT')
    await local.previewNativeFinancialBackup(await drive.latest(), actor, recoveryKeyBytes(preview.record.key))
    await link(preview.record)
    await local.saveNativeDriveRecoveryKey(actor, preview.record.key)
    setMessage(t('ব্যাকআপ সংযোগ প্রস্তুত। এখন ব্যাকআপ নিন বা অটো ব্যাকআপ চালু করুন।', 'बैकअप कनेक्शन तैयार है। अब बैकअप लें या ऑटो बैकअप चालू करें।', 'Backup recovery linked. Back up now or enable auto backup.'))
  }

  async function openCopy() {
    if (!preview) return
    const local = await import('./runtime')
    setSelected([])
    setCopy(await local.openNativeFinancialBackupCopy(preview.archive, actor, recoveryKeyBytes(preview.record.key)))
  }

  function toggleSelectedPosting(id: string, checked: boolean) {
    setSelected(previous => checked ? [...previous, id] : previous.filter(posting => posting !== id))
  }

  async function restoreSelection() {
    if (!preview || !selected.length) return
    const local = await import('./runtime')
    await local.restoreNativeBackupSelection(preview.archive, actor, recoveryKeyBytes(preview.record.key), selected)
    setSelected([])
    setMessage(t('বাছাই করা হিসাব যোগ হয়েছে।', 'चुना गया हिसाब जोड़ दिया गया।', 'Selected records were restored.'))
    window.dispatchEvent(new Event('khata-refresh'))
  }

  async function restore() {
    if (!preview) return
    const local = await import('./runtime')
    await link(preview.record)
    await local.restoreNativeFinancialBackup(preview.archive, actor, recoveryKeyBytes(preview.record.key))
    await local.saveNativeDriveRecoveryKey(actor, preview.record.key)
    setPreview(undefined)
    setMessage(t('হিসাব ফিরেছে। খাতায় ফিরে দেখুন।', 'खाते वापस आ गए। खाता खोलकर देखें।', 'Accounts restored. Open Khata to review them.'))
    window.dispatchEvent(new Event('khata-refresh'))
  }
  const accountEmail = authorizedEmail || autoBackup.authorizedEmail || autoBackup.verifiedEmail
  const verifiedAt = autoBackup.verifiedEmail && autoBackup.verifiedEmail !== accountEmail ? 0 : autoBackup.verifiedAt
  const backupDate = verifiedAt > 0 ? new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' }).format(verifiedAt)
    : t('যাচাইকৃত ব্যাকআপ নেই', 'कोई सत्यापित बैकअप नहीं', 'No verified backup')
  const connected = Boolean(accountEmail)
  const restoreTitle = t('ব্যাকআপ ফিরিয়ে আনুন', 'बैकअप बहाल करें', 'Restore backup')
  const historyTitle = t('ব্যাকআপ ইতিহাস', 'बैकअप इतिहास', 'Backup history')
  const legacyTitle = t('পুরোনো লোকাল ফাইল রিকভারি','पुरानी स्थानीय फ़ाइल की रिकवरी','Legacy local-file recovery')
  const titles = {history:historyTitle,restore:restoreTitle,legacy:legacyTitle}
  return <section className="settings-drive profile-batch" data-backup-view={page}>
    {page==='overview' ? <><div className="drive-account-block"><h2 className="drive-brand">
      <svg width="23" height="20" viewBox="0 0 24 21" aria-hidden="true">
        <path fill="#34a853" d="M0 15 8.5 0h7L7 15 3.5 21z"/>
        <path fill="#fbbc04" d="M8.5 0h7L24 15h-7z"/>
        <path fill="#4285f4" d="M3.5 21 7 15h17l-3.5 6z"/>
      </svg>
      Google Drive
    </h2>
    {!connected && <button className="settings-row" type="button" disabled={busy} onClick={()=>void run(connect)}>{t('Google Drive সংযুক্ত করুন','Google Drive जोड़ें','Connect Google Drive')}</button>}
    <p>{accountEmail || t('Drive অ্যাকাউন্ট যাচাই হয়নি', 'Drive अकाउंट सत्यापित नहीं है', 'Drive account not verified')}</p>
    {accountEmail && <p>{authorizedEmail ? t('Drive অনুমতি যাচাই হয়েছে', 'Drive अनुमति सत्यापित', 'Drive authorization verified')
      : t('শেষ যাচাইকৃত Drive অ্যাকাউন্ট', 'अंतिम सत्यापित Drive अकाउंट', 'Last verified Drive account')}</p>}
    </div>
    <div className="backup-status"><h3>{t('শেষ সফল ব্যাকআপ', 'आखिरी सफल बैकअप', 'Last successful backup')}</h3><p>{backupDate}</p></div>
    <fieldset disabled={busy}>
      <div className="settings-switch-line">
        <span id="drive-auto-label">{t('অটো ব্যাকআপ', 'ऑटो बैकअप', 'Automatic backup')}</span>
        <label className="orbis-guide-switch">
          <span aria-hidden="true">{autoBackup.on ? t('চালু','चालू','On') : t('বন্ধ','बंद','Off')}</span>
          <input type="checkbox" role="switch" aria-labelledby="drive-auto-label" checked={autoBackup.on} onChange={event => autoBackup.toggle(event.target.checked)}/>
        </label>
      </div>
      {autoBackup.on && !connected && <p>{t('Drive অনুমতির অপেক্ষায়।','Drive की अनुमति का इंतज़ार है।','Waiting for Drive permission.')}</p>}
      {autoBackup.on && connected && <p>{t('নির্ধারিত সময় মিস হলে অ্যাপ খোলা ও ইন্টারনেট চালু হলেই ব্যাকআপের চেষ্টা হবে।', 'समय छूटने पर ऐप खुला और इंटरनेट चालू होने पर बैकअप की कोशिश होगी।', 'If a scheduled time is missed, backup will retry when the app is open and online.')}</p>}
      {autoBackup.on && autoBackup.issue && <output>{autoBackup.issue === 'BACKUP_NEEDS_RECOVERY_LINK'
        ? t('অটো ব্যাকআপের জন্য আগের ব্যাকআপ দেখে অ্যাকাউন্টের সংযোগ নিশ্চিত করুন।', 'ऑटो बैकअप के लिए पुराने बैकअप का पूर्वावलोकन करके खाता जोड़ें।', 'Preview your existing backup and confirm its recovery link to enable automatic uploads.')
        : t('অটো ব্যাকআপ অপেক্ষায় আছে। অনলাইনে সাইন ইন ও Google Drive সংযোগ পরীক্ষা করুন। আবার চেষ্টা হবে।', 'ऑटो बैकअप रुका है। ऑनलाइन साइन इन और Google Drive कनेक्शन जाँचें। फिर कोशिश होगी।', 'Automatic backup is waiting. Check online sign-in and Google Drive access. It will retry.')}</output>}
      </fieldset>
      <h3>{t('ব্যাকআপে যা থাকে','बैकअप में शामिल','Included in backup')}</h3>
      <ul className="backup-modules">
        <li><Check size={18} aria-hidden="true"/>{t('খাতাবই','खाताबही','Khata Boi')}</li>
        <li><Check size={18} aria-hidden="true"/>{t('লটারি অ্যাকাউন্ট','लॉटरी खाता','Lottery Account')}</li>
        {dailyLedgerEnabled()&&<li><Check size={18} aria-hidden="true"/>{t('দৈনিক হিসাব','दैनिक हिसाब','Daily Ledger')}</li>}
      </ul>
    </> : <header className="backup-subpage"><button className="back" type="button" disabled={busy} aria-label={t('ফিরুন','वापस','Back to Backup & Restore')} onClick={closePage}>←</button><h2>{titles[page]}</h2></header>}
    {page==='legacy'&&<Suspense fallback={null}><LocalRecovery owner={actor} language={language} onRestored={()=>onDailyRestored?.()}/></Suspense>}
    <fieldset disabled={busy || !connected} hidden={page==='legacy'}>
      {legacyKeyNeeded && <label className="field">
        {t('পুরোনো রিকভারি চাবি', 'पुरानी रिकवरी कुंजी', 'Previous recovery key')}
        <input className="input" type="password" value={key} onChange={event => setKey(event.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={64}/>
      </label>}
      {page==='overview' && (confirmEmail ? <div>
        <p>{confirmEmail}</p>
        <button className="settings-primary" type="button" onClick={() => void run(() => withDriveBackupUpload(backup))}>{t('নিশ্চিত করে ব্যাকআপ নিন', 'पुष्टि करके बैकअप लें', 'Confirm and back up')}</button>
        <button type="button" onClick={() => setConfirmEmail(undefined)}>{t('বাতিল', 'रद्द करें', 'Cancel')}</button>
      </div> : <button className="settings-primary" type="button" onClick={() => void run(() => withDriveBackupUpload(backup))}>{t('ব্যাকআপ নিন', 'बैकअप लें', 'Back up now')}</button>)}
      {page==='overview' && <>
        <button className="settings-row" type="button" onClick={() => { setPage('restore'); setConfirmEmail(undefined); setPreview(undefined); void run(() => inspect()) }}><RotateCcw size={18} aria-hidden="true"/>{restoreTitle}<ChevronRight size={18} aria-hidden="true"/></button>
        <button className="settings-row" type="button" onClick={() => { setPage('history'); setPreview(undefined); void run(history) }}><History size={18} aria-hidden="true"/>{historyTitle}<ChevronRight size={18} aria-hidden="true"/></button>
      </>}
      {page==='restore' && <>
        <div className="backup-status">
          <h3>{t('শেষ যাচাইকৃত ব্যাকআপ','आखिरी सत्यापित बैकअप','Last verified backup')}</h3><p>{backupDate}</p><p>{accountEmail}</p>
        </div>
        <p>{t('ফিরিয়ে আনার আগে ব্যাকআপ দেখে নিন।','बहाली से पहले बैकअप का पूर्वावलोकन करें।','Review the backup before restoring.')}</p>
        <p>{t('খাতা ও লটারি একই সুরক্ষিত কপি থেকে ফেরে।','खाता और लॉटरी एक ही सुरक्षित कॉपी से बहाल होते हैं।','Khata and Lottery restore from the same protected archive.')}</p>
        {!preview && !dailyPreview && <button type="button" onClick={()=>void run(()=>inspect(legacySelection?.version,legacySelection?.email))}>{t('ব্যাকআপ দেখুন','बैकअप देखें','Preview backup')}</button>}
        {dailyLedgerEnabled()&&!dailyPreview&&<button className="settings-row" type="button" onClick={()=>void run(previewLatestLedger)}>{t('শেষ দৈনিক হিসাবের কপি দেখুন','दैनिक हिसाब की आखिरी कॉपी देखें','Preview latest Daily Ledger backup')}<ChevronRight size={18} aria-hidden="true"/></button>}
        <button className="settings-row" type="button" onClick={()=>{setPreview(undefined);setKey('');setLegacyKeyNeeded(false);setLegacySelection(undefined);setPage('history');void run(history)}}>{t('পুরোনো ব্যাকআপ বেছে নিন','पुराना बैकअप चुनें','Choose an older backup')}<ChevronRight size={18} aria-hidden="true"/></button>
      </>}
      {page==='history' && !versions && <button type="button" onClick={()=>void run(history)}>{t('ইতিহাস পড়ুন','इतिहास पढ़ें','Load backup history')}</button>}
      {page==='history' && versions && <div>
        <p className="backup-history-account"><small>{t('Google Drive অ্যাকাউন্ট','Google Drive अकाउंट','Google Drive account')}</small>{versions.email}</p>
        <h3>{t('আগের ব্যাকআপ','पिछले बैकअप','Previous backups')}</h3>
        {versions.partial&&<><output>{t('পুরো ইতিহাস পড়া যায়নি। যা পাওয়া গেছে তা দেখানো হচ্ছে।','पूरा इतिहास नहीं पढ़ा जा सका। उपलब्ध इतिहास दिखाया गया है।','Some backup history could not be read. Showing available versions.')}</output>
         <button type="button" onClick={()=>void run(history)}>{t('ইতিহাস আবার পড়ুন','इतिहास फिर पढ़ें','Retry backup history')}</button></>}
        {versions.rows.length===0&&!versions.partial&&<p>{t('কোনো ব্যাকআপ পাওয়া যায়নি।','कोई बैकअप नहीं मिला।','No backup found.')}</p>}
        {versions.rows.length>0&&<ul className="backup-history-list">{versions.rows.map((row,index)=><li key={row.source+':'+row.file.id}>
          <button className="settings-row" type="button" onClick={()=>void run(()=>openHistoryRow(row,versions.email))}>
            <Cloud size={18} aria-hidden="true"/>
            <span className="backup-history-details">
              <strong>{new Intl.DateTimeFormat(language,{dateStyle:'medium'}).format(new Date(row.file.createdTime))}</strong>
              {index===0&&!versions.partial&&<span className="backup-latest">{t('সর্বশেষ','नवीनतम','Latest')}</span>}
              <small>{new Intl.DateTimeFormat(language,{timeStyle:'short'}).format(new Date(row.file.createdTime))}
                {' · '}{new Intl.NumberFormat(language,{style:'unit',unit:'kilobyte',maximumFractionDigits:1}).format(Number(row.file.size)/1000)}</small>
              <small>{row.source==='daily'?t('দৈনিক হিসাব','दैनिक हिसाब','Daily Ledger'):t('খাতা ও লটারি','खाता और लॉटरी','Khata and Lottery')}</small>
            </span>
            <span aria-hidden="true">›</span>
          </button>
        </li>)}</ul>}
        <p className="backup-history-hint">{t('ব্যাকআপ বেছে নিলে রিস্টোরের আগে প্রিভিউ দেখাবে।','बैकअप चुनें और बहाल करने से पहले उसका पूर्वावलोकन देखें।','Select a backup to preview it before restoring.')}</p>
      </div>}
      {dailyPreview&&page==='restore'&&<div>
        <h3>{t('দৈনিক হিসাব','दैनिक हिसाब','Daily Ledger')}</h3>
        <p>{dailyPreview.email}</p>
        <p>{t('ফিরবে','वापस आएँगे','Records to restore')} · {dailyPreview.preview.toRestore}</p>
        <p>{t('নতুন স্থানীয় রেকর্ড অক্ষত থাকবে','नए स्थानीय रिकॉर्ड सुरक्षित रहेंगे','Newer local records will be kept')} · {dailyPreview.preview.newerLocalRows}</p>
        <p>{t('বিভাগ ও লিঙ্ক ফিরবে','श्रेणियाँ और लिंक बहाल होंगे','Categories and links to restore')} · {dailyPreview.preview.toRestoreCategories??0} / {dailyPreview.preview.toRestoreCategoryLinks??0}</p>
        <button type="button" onClick={()=>void run(confirmDailyRestore)}>{t('দৈনিক হিসাব ফিরিয়ে আনুন','दैनिक हिसाब बहाल करें','Restore Daily Ledger')}</button>
        <button type="button" onClick={()=>{daily.cancelRestore();setDailyPreview(undefined);setPage('history')}}>{t('বাতিল','रद्द करें','Cancel')}</button>
      </div>}
      {preview && <div>
        <p>{preview.record.email} · {new Intl.NumberFormat(language, { style: 'unit', unit: 'kilobyte', maximumFractionDigits: 1 }).format(preview.archive.byteLength / 1000)}</p>
        {preview.version && <p>{new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(preview.version.createdTime))}</p>}
        <p>{t('কোম্পানি', 'कंपनियाँ', 'Companies')} {preview.companies} · {t('লেজার এন্ট্রি', 'लेजर प्रविष्टियाँ', 'Ledger entries')} {preview.entries}</p>
        <button type="button" onClick={() => void run(() => withDriveBackupUpload(linkPreview))}>{t('এই অ্যাকাউন্টে ব্যাকআপ সংযোগ নিশ্চিত করুন', 'इस खाते का बैकअप कनेक्शन पुष्ट करें', 'Confirm backup recovery link')}</button>
        <button type="button" onClick={() => void run(openCopy)}>{t('রিকভার করা কপি দেখুন', 'रिकवरी कॉपी देखें', 'Open recovered copy')}</button>
        <button type="button" onClick={() => void run(restore)}>{t('হিসাব ফিরিয়ে আনুন', 'हिसाब वापस लाएँ', 'Restore data')}</button>
      </div>}
    </fieldset>
    {page==='overview'&&<>
      <p className="backup-note"><LockKeyhole size={15} aria-hidden="true"/> {t('ব্যাকআপ এনক্রিপ্ট হয়ে আপনার Google Drive-এ থাকে।','बैकअप एन्क्रिप्ट होकर आपके Google Drive में रहता है।','Your backup is encrypted and stored in your Google Drive.')}</p>
      <details className="settings-backup-advanced"><summary>{t('উন্নত রিকভারি','उन्नत रिकवरी','Advanced recovery')}</summary>
        <button className="settings-row" type="button" disabled={busy} onClick={()=>setPage('legacy')}>{legacyTitle}<ChevronRight size={18} aria-hidden="true"/></button>
      </details>
    </>}
    {recoveredCompanies && <section aria-label={t('রিকভার করা কপি', 'रिकवरी कॉपी', 'Recovered copy')}>
      <h3>{t('রিকভার করা কপি', 'रिकवरी कॉपी', 'Recovered copy')}</h3>
      <button type="button" onClick={() => setCopy(undefined)}>{t('বন্ধ করুন', 'बंद करें', 'Close copy')}</button>
      {recoveredCompanies.map(company => <details key={company.id}>
        <summary>{company.name} · {company.entries.length} {t('লেজার এন্ট্রি', 'लेजर प्रविष्टियाँ', 'ledger entries')}</summary>
        <ul>{company.entries.map(row => <li key={row.id}>
          <label>
            {company.eligibleIds.has(row.id) && <input type="checkbox" checked={selectedIds.has(row.id)}
              onChange={event => toggleSelectedPosting(row.id, event.target.checked)}/>}
            {row.effective_date} · {row.party_name} · {money(row.amount_minor)}
          </label>
        </li>)}</ul>
      </details>)}
      {selected.length > 0 && <button type="button" onClick={() => void run(restoreSelection)}>
        {t('বাছাই করা হিসাব যোগ করুন', 'चुना हुआ हिसाब जोड़ें', 'Restore selected records')} ({selected.length})
      </button>}
    </section>}
    {busy && <output>{t('অপেক্ষা করুন…', 'प्रतीक्षा करें…', 'Please wait…')}</output>}
    {message && <output>{message}</output>}
  </section>
}
