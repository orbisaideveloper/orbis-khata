import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Language } from '../i18n'
import { inLanguage } from '../localize'
import { nativeDailyDriveWorkflow } from '../native-local/daily-drive-workflow'
import { createDriveViewLifecycle } from '../native-local/drive-view-lifecycle'


export default function AndroidLedgerDrive({ owner, language, onRestored }: Readonly<{
  owner: string; language: Language; onRestored(): void
}>) {
  const t = useCallback((bn: string, hi: string, en: string) => inLanguage(language, bn, hi, en), [language])
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [lifecycle] = useState(createDriveViewLifecycle)
  const running = useRef(false)
  const workflow = useMemo(() => nativeDailyDriveWorkflow(owner, () => lifecycle.live() && navigator.onLine), [owner, lifecycle])
  const [history, setHistory] = useState<Awaited<ReturnType<typeof workflow.history>>>()
  const [staged, setStaged] = useState<Awaited<ReturnType<typeof workflow.preview>>>()

  useEffect(() => {
    lifecycle.start()
    return () => { lifecycle.stop() }
  }, [lifecycle])

  const run = useCallback(async (action: () => Promise<void>) => {
    if (running.current) return
    running.current = true
    setBusy(true)
    setMessage('')
    try { await action() }
    catch (error) {
      if (!lifecycle.live()) return
      const code = error instanceof Error ? error.message : ''
      if (code === 'BACKUP_NEEDS_RECOVERY_LINK') {
        setMessage(t('প্রথমে Khata Backup-এ বিদ্যমান recovery সংযোগ নিশ্চিত করুন।', 'पहले Khata Backup में मौजूदा रिकवरी लिंक की पुष्टि करें।', 'Confirm the existing recovery link in Khata Backup first.'))
      } else if (code === 'DAILY_DRIVE_RESTORE_NEEDED') {
        setMessage(t('Drive-এ নতুন হিসাব আছে। আগে তার প্রিভিউ দেখুন।', 'Drive में नए रिकॉर्ड हैं। पहले उनका पूर्वावलोकन देखें।', 'Drive has newer records. Preview them before backing up.'))
      } else if (code === 'ANDROID_DEVICE_CREDENTIAL_REQUIRED') {
        setMessage(t('ডিভাইসের সুরক্ষিত স্ক্রিন লক দিয়ে যাচাই করুন।', 'डिवाइस के सुरक्षित स्क्रीन लॉक से पुष्टि करें।', 'Verify with the secure device screen lock.'))
      } else if (code === 'DAILY_BACKUP_VERSION_UNSUPPORTED') {
        setMessage(t(
          'অ্যাপের এই সংস্করণে ব্যাকআপের ফরম্যাটটি সমর্থিত নয়। অ্যাপ আপডেট করুন বা সামঞ্জস্যপূর্ণ ব্যাকআপ বেছে নিন।',
          'ऐप के इस संस्करण में यह बैकअप फ़ॉर्मैट समर्थित नहीं है। ऐप अपडेट करें या संगत बैकअप चुनें।',
          'This backup format is not supported by this app version. Update the app or choose a compatible backup.',
        ))
      } else if (code === 'DAILY_BACKUP_HISTORY_CONFLICT' || code === 'DAILY_DRIVE_PREVIEW_CHANGED') {
        setMessage(t('হিসাবের কপি আলাদা বা বদলে গেছে। আবার প্রিভিউ দেখুন।', 'रिकॉर्ड की कॉपी अलग है या बदल गई है। फिर से पूर्वावलोकन देखें।', 'The copies differ or have changed. Open a fresh preview.'))
      } else {
        setMessage(t('কাজটি নিশ্চিত হয়নি। সংযোগ ও অ্যাকাউন্ট পরীক্ষা করে আবার চেষ্টা করুন।', 'कार्रवाई की पुष्टि नहीं हुई। कनेक्शन और खाता जाँचकर फिर प्रयास करें।', 'Not verified. Check your connection and account, then try again.'))
      }
    } finally {
      running.current = false
      if (lifecycle.live()) setBusy(false)
    }
  }, [lifecycle, t])

  const date = new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' })
  return <details className="daily-panel">
    <summary>{t('দৈনিক হিসাব · Google Drive ব্যাকআপ', 'दैनिक हिसाब · Google Drive बैकअप', 'Daily Ledger · Drive history and restore')}</summary>
    <fieldset disabled={busy}>
      <button type="button" onClick={() => void run(async () => { workflow.cancelRestore(); setStaged(undefined); setHistory(await workflow.history()) })}>
        {t('ব্যাকআপ ইতিহাস', 'बैकअप का इतिहास', 'Backup history')}
      </button>
      {history && <ul className="daily-history">{history.files.map(file => <li key={file.id}>
        <button type="button" onClick={() => void run(async () => {
          setStaged(undefined)
          setStaged(await workflow.preview(file.id, history.email))
        })}>{date.format(new Date(file.createdTime))}</button>
      </li>)}</ul>}
      {staged && <div>
        <p>{staged.email} · {date.format(new Date(staged.version.createdTime))}</p>
        <p>{t('ফেরত আসবে', 'वापस आएँगे', 'Records to restore')} · {staged.preview.toRestore}</p>
        <p>{t('ডিভাইসের পরের রেকর্ড অক্ষত থাকবে', 'डिवाइस के नए रिकॉर्ड सुरक्षित रहेंगे', 'Newer records on the device will be kept')} · {staged.preview.newerLocalRows}</p>
        <button type="button" onClick={() => void run(async () => {
          setStaged(undefined)
          await workflow.confirmRestore()
          onRestored()
        })}>{t('নিশ্চিত করে ফিরিয়ে আনুন', 'पुष्टि करके वापस लाएँ', 'Confirm restore')}</button>
        <button type="button" onClick={() => { workflow.cancelRestore(); setStaged(undefined) }}>{t('বাতিল', 'रद्द करें', 'Cancel')}</button>
      </div>}
    </fieldset>
    {message && <output>{message}</output>}
  </details>
}
