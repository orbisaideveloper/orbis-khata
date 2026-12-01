import { useEffect, useRef, useState } from 'react'
import type { Language } from '../i18n'
import { inLanguage } from '../localize'
import { shareCancelled, shareFile } from '../native/share-file'
import * as native from '../native-local/runtime'
import { recoveryKeyBytes } from '../sync/account-recovery'

const MAX_ARCHIVE_BYTES = 32 * 1024 * 1024 + 2048
const archiveName = () => `orbis-daily-ledger-${new Date().toISOString().slice(0, 10)}.orbisdaily`
const newRecoveryCode = () => Array.from(crypto.getRandomValues(new Uint8Array(32)),
  value => value.toString(16).padStart(2, '0')).join('')

type RestorePreview = Awaited<ReturnType<typeof native.previewNativeDailyLedgerRestore>>
type Pending = { archive: Uint8Array<ArrayBuffer>; key: string; preview: RestorePreview }

/** Single-device backup. No cloud upload and no second-device data transport. */
export default function AndroidLedgerLocalBackup({ owner, language, onRestored }: Readonly<{
  owner: string; language: Language; onRestored(): void
}>) {
  const t = (bn: string, hi: string, en: string) => inLanguage(language, bn, hi, en)
  const [exportCode, setExportCode] = useState('')
  const [restoreCode, setRestoreCode] = useState('')
  const [keyAcknowledged, setKeyAcknowledged] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [pending, setPending] = useState<Pending | null>(null)
  const [confirmed, setConfirmed] = useState(false)
  const live = useRef(true)
  const lock = useRef(false)
  useEffect(() => {
    live.current = true
    return () => { live.current = false }
  }, [owner])

  const run = async (action: () => Promise<void>) => {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setMessage('')
    try { await action() }
    catch (error) {
      if (live.current && !shareCancelled(error)) setMessage(t(
        'ব্যাকআপ বা রিস্টোর যাচাই হয়নি। ফাইল, রিকভারি কোড ও অ্যাকাউন্ট পরীক্ষা করুন।',
        'बैकअप या रिस्टोर सत्यापित नहीं हुआ। फ़ाइल, रिकवरी कोड और अकाउंट जाँचें।',
        'Backup or restore was not verified. Check the file, recovery code and account.',
      ))
    } finally {
      lock.current = false
      if (live.current) setBusy(false)
    }
  }

  const generate = () => {
    setExportCode(newRecoveryCode())
    setKeyAcknowledged(false)
    setPending(null)
    setConfirmed(false)
    setMessage('')
  }

  const exportBackup = () => run(async () => {
    if (!keyAcknowledged) throw new Error('RECOVERY_CODE_NOT_SAVED')
    const secret = recoveryKeyBytes(exportCode)
    const archive = await native.exportNativeDailyLedgerBackup(owner, secret)
    await native.verifyNativeDailyLedgerBackup(owner, archive, secret)
    if (!live.current) return
    await shareFile(new File([archive], archiveName(), { type: 'application/octet-stream' }),
      t('এনক্রিপ্ট করা দৈনিক হিসাব', 'एन्क्रिप्टेड दैनिक हिसाब', 'Encrypted Daily Ledger'))
    if (live.current) setMessage(t(
      'শেয়ার মেনু খোলা হয়েছে। ফাইলটি Files-এ সংরক্ষিত হয়েছে কি না নিজে নিশ্চিত করুন।',
      'शेयर मेनू खुला है। सुनिश्चित करें कि फ़ाइल Files में सेव हुई है।',
      'Share was opened. Confirm the backup file was saved in Files.',
    ))
  })

  const preview = () => run(async () => {
    setPending(null)
    setConfirmed(false)
    if (!file || !file.size || file.size > MAX_ARCHIVE_BYTES) throw new Error('DAILY_BACKUP_ARCHIVE_INVALID')
    const recoveryKey = restoreCode.trim()
    const secret = recoveryKeyBytes(recoveryKey)
    const archive = new Uint8Array(await file.arrayBuffer())
    const result = await native.previewNativeDailyLedgerRestore(owner, archive, secret)
    if (live.current) setPending({ archive, key: recoveryKey, preview: result })
  })

  const restore = () => run(async () => {
    const accepted = pending
    setPending(null)
    setConfirmed(false)
    if (!accepted || !confirmed || restoreCode.trim() !== accepted.key || !file) throw new Error('DAILY_BACKUP_CONFIRM_REQUIRED')
    const secret = recoveryKeyBytes(accepted.key)
    const current = await native.previewNativeDailyLedgerRestore(owner, accepted.archive, secret)
    if (JSON.stringify(current) !== JSON.stringify(accepted.preview)) throw new Error('DAILY_BACKUP_PREVIEW_CHANGED')
    if (!live.current) return
    await native.restoreNativeDailyLedgerBackup(owner, accepted.archive, secret, () => {
      if (!live.current) throw new Error('ANDROID_LOCAL_ACTOR_CHANGED')
    })
    if (live.current) onRestored()
  })

  return <details className="daily-panel">
    <summary>{t('এই ফোনের এনক্রিপ্টেড ব্যাকআপ ও রিস্টোর', 'इस फ़ोन का एन्क्रिप्टेड बैकअप और रिस्टोर', 'Encrypted phone backup and restore')}</summary>
    <p>{t('হিসাব এই ফোনেই থাকবে। ব্যাকআপ ফাইলটি Files-এ বা নিরাপদ অন্য জায়গায় আলাদা করে রাখুন। এখানে কোনো স্বয়ংক্রিয় সিঙ্ক হয় না।',
      'रिकॉर्ड इस फ़ोन पर रहते हैं। बैकअप फ़ाइल Files या किसी सुरक्षित जगह पर रखें। यहाँ ऑटो सिंक नहीं होता।',
      'Records stay on this phone. Save the backup file separately in Files or a secure location. No automatic sync is performed.')}</p>
    <fieldset disabled={busy}>
      <legend>{t('ব্যাকআপ রিকভারি কোড', 'बैकअप रिकवरी कोड', 'Backup recovery code')}</legend>
      <button type="button" onClick={generate}>{t('নতুন সুরক্ষিত কোড তৈরি', 'नया सुरक्षित कोड बनाएँ', 'Generate secure code')}</button>
      <label>{t('রিকভারি কোড (৬৪টি অক্ষর)', 'रिकवरी कोड (64 अक्षर)', 'Recovery code (64 characters)')}
        <input aria-label="Daily Ledger recovery code" type="text" autoComplete="off" spellCheck={false}
          value={exportCode} readOnly />
      </label>
      <p role="note">{t('এই কোড হারালে এনক্রিপ্টেড ব্যাকআপ ফেরত আনা যাবে না। কোডটি আলাদা নিরাপদ জায়গায় রাখুন; অ্যাপ এটি সংরক্ষণ করে না।',
        'यह कोड खोने पर एन्क्रिप्टेड बैकअप वापस नहीं मिलेगा। इसे अलग सुरक्षित जगह रखें; ऐप इसे सेव नहीं करता।',
        'If you lose this code, the encrypted backup cannot be restored. Keep it separately and securely; the app does not save it.')}</p>
      <label><input type="checkbox" checked={keyAcknowledged} onChange={event => setKeyAcknowledged(event.target.checked)} />
        {t('রিকভারি কোড নিরাপদে আলাদা করে রেখেছি', 'रिकवरी कोड अलग सुरक्षित रख लिया है', 'I saved the recovery code separately')}</label>
      <button type="button" disabled={!keyAcknowledged || !/^[0-9a-f]{64}$/u.test(exportCode)} onClick={() => void exportBackup()}>
        {t('এনক্রিপ্টেড ব্যাকআপ ফাইল সংরক্ষণ', 'एन्क्रिप्टेड बैकअप फ़ाइल सहेजें', 'Save encrypted backup file')}
      </button>
    </fieldset>
    <fieldset disabled={busy}>
      <legend>{t('ফাইল থেকে রিস্টোর', 'फ़ाइल से रिस्टोर', 'Restore from file')}</legend>
      <label>{t('রিস্টোরের রিকভারি কোড', 'रिस्टोर रिकवरी कोड', 'Restore recovery code')}
        <input aria-label="Daily Ledger restore recovery code" type="text" autoComplete="off" spellCheck={false}
          value={restoreCode} onChange={event => { setRestoreCode(event.target.value); setPending(null); setConfirmed(false) }} />
      </label>
      <label>{t('এনক্রিপ্টেড ব্যাকআপ ফাইল', 'एन्क्रिप्टेड बैकअप फ़ाइल', 'Encrypted backup file')}
        <input type="file" accept=".orbisdaily,application/octet-stream" onChange={event => {
          setFile(event.target.files?.[0] ?? null); setPending(null); setConfirmed(false)
        }} />
      </label>
      <button type="button" disabled={!file || !/^[0-9a-f]{64}$/u.test(restoreCode.trim())} onClick={() => void preview()}>
        {t('রিস্টোরের আগে পরীক্ষা', 'रिस्टोर से पहले जाँचें', 'Preview restore')}
      </button>
      {pending && <>
        <p>{t('যোগ হবে', 'जोड़े जाएँगे', 'To restore')}: {pending.preview.toRestore} · {t('ক্যাটাগরি', 'श्रेणियाँ', 'Categories')}: {pending.preview.toRestoreCategories ?? 0} · {t('লিঙ্ক', 'लिंक', 'Links')}: {pending.preview.toRestoreCategoryLinks ?? 0}</p>
        <p>{t('ফোনে অতিরিক্ত রেকর্ড', 'फ़ोन में अतिरिक्त रिकॉर्ड', 'Additional local records')}: {pending.preview.newerLocalRows}</p>
        <label><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />
          {t('রিস্টোরের ফল দেখে নিশ্চিত করছি', 'रिस्टोर पूर्वावलोकन देखकर पुष्टि करता हूँ', 'I reviewed the restore preview and confirm')}
        </label>
        <button type="button" disabled={!confirmed} onClick={() => void restore()}>{t('রিস্টোর নিশ্চিত করুন', 'रिस्टोर की पुष्टि करें', 'Confirm restore')}</button>
      </>}
    </fieldset>
    {message && <output role="status">{message}</output>}
  </details>
}
