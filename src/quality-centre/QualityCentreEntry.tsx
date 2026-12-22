import "./quality-centre.css"
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Language } from '../i18n'
import { inLanguage } from '../localize'
import { readQualityBuildInfo } from './build-info'
import { runKhataFullSynthetic } from './khata-full-synthetic'
import { reserveFixtureSeed, readFixtureHistory, resetFixtureHistory, saveFixtureRun } from './fixture-history'

type Build = NonNullable<Awaited<ReturnType<typeof readQualityBuildInfo>>>
type PanelProps = Readonly<{ build: Build; language: Language; onClose: () => void }>

function QualityPanel({ build, language, onClose }: PanelProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const running = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState('')
  const [ report, setReport ] = useState('')
  const [copyState, setCopyState] = useState('')
  const [summary, setSummary] = useState('')
  const l = (bn: string, hi: string, en: string) => inLanguage(language, bn, hi, en)
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => { running.current?.abort(); running.current = null; element?.close() }
  }, [])

  useEffect(() => {
    const dismiss = (event: Event) => {
      event.preventDefault()
      onClose()
    }
    window.addEventListener('orbis-native-back', dismiss)
    return () => window.removeEventListener('orbis-native-back', dismiss)
  }, [onClose])

  async function run() {
    if (running.current) return
    const controller = new AbortController()
    running.current = controller
    const startedAt = new Date()
    const start = performance.now()
    setBusy(true)
    setReport('')
    setCopyState('')
    setSummary('')
    setProgress('')
    const evidence = {
      id: crypto.randomUUID(), build, release: import.meta.env.VITE_KHATA_ANDROID_RELEASE || "Unverified local build",
      source: import.meta.env.VITE_KHATA_WEB_RELEASE,
      startedAtIST: startedAt.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour12: false }) + ' IST',
      limit: 'Khata, Lottery and Daily Ledger synthetic fixtures; separate native isolated Daily Ledger evidence when supported. Not device-wide, real account, server sync, or release acceptance.',
    }
    try {
      const archive = readFixtureHistory(localStorage)
      const last = archive.at(-1)
      for (const prior of archive) {
        const replay = await runKhataFullSynthetic(controller.signal, undefined, prior.seed, prior.records)
        controller.signal.throwIfAborted()
        if (replay.fixtureStatus !== 'PASS' || JSON.stringify(replay.results) !== prior.expected) {
          if (running.current === controller) {
            setReport(JSON.stringify({ ...evidence, result: { status: 'FAIL', reason: 'PREVIOUS_FIXTURE_CHANGED', previousBuild: prior.build, previousSeed: prior.seed, details: replay.results } }, null, 2))
            setSummary(l('পুরোনো টেস্ট হিসাব মিলল না। কিছু মুছিনি।','पुराने टेस्ट का हिसाब नहीं मिला। कुछ नहीं हटाया।','Previous test records differ. Nothing was deleted.'))
          }
          return
        }
      }
      const seed = reserveFixtureSeed(localStorage, archive)
      const { records, ...result } = await runKhataFullSynthetic(controller.signal, (count, total) => {
        if (running.current === controller) setProgress(count + '/' + total)
      }, seed)
      if (running.current !== controller) return
      let nativeLedger: Record<string,unknown>={status:'NOT_RUN',reason:'NATIVE_QA_BUILD_REQUIRED'}
      if (result.fixtureStatus==='PASS' && !controller.signal.aborted && import.meta.env.VITE_KHATA_QA_CENTRE==='true') {
        try {
          setProgress(l('নেটিভ ডেটাবেস পরীক্ষা…','नेटिव डेटाबेस जाँच…','Native database checks…'))
          const {runQualityNativeLedger}=await import('../native-local/runtime')
          nativeLedger=await runQualityNativeLedger(seed,controller.signal)
        } catch(error) {
          nativeLedger={status:controller.signal.aborted?'INCOMPLETE':'FAIL',
            reason:error instanceof Error && /^QA_[A-Z_]+$/u.test(error.message)?error.message:'NATIVE_LEDGER_TEST_UNAVAILABLE'}
        }
      }
      if (running.current !== controller) return
      const nativeCase='KH-AND-OQE-NATIVE-01'
      nativeLedger={...nativeLedger,id:nativeCase}
      if(result.coverage){
        const verified = nativeLedger.status==='PASS' && nativeLedger.scope==='NATIVE_SQLCIPHER_ISOLATED_DAILY_LEDGER'
        result.coverage.cases=result.coverage.cases.map(row=>row.id!==nativeCase?row:{
          ...row,verdict:verified?'PASS':nativeLedger.status==='FAIL'?'FAIL':'NOT_RUN',
          actual:verified?'Passed actual isolated SQLCipher Daily Ledger repository checks':'No accepted native proof'})
      }
      const stored = result.fixtureStatus === 'PASS' && !controller.signal.aborted
      if (stored) saveFixtureRun(localStorage, archive, { seed, build: evidence.release, records, expected: JSON.stringify(result.results) })
      const history = {
        previous: last ? { status: 'PASS', build: last.build, seed: last.seed } : { status: 'NOT_RUN', reason: 'NO_PREVIOUS_TEST_RUN' },
        verifiedPriorRuns: archive.length, retainedRuns: archive.length + Number(stored), currentSaved: stored, storage: 'TEST_PACKAGE_WEBVIEW_ONLY',
      }
      setReport(JSON.stringify({ ...evidence, durationMs: Math.round(performance.now() - start), history, result, nativeLedger }, null, 2))
      setSummary(result.fixtureStatus === 'PASS'
        ? l('নমুনা পরীক্ষা পাস। বাস্তব যাচাই বাকি।','नमूना जाँच पास। वास्तविक जाँच बाकी।','Fixture checks passed. Real acceptance is pending.')
        : l('নমুনা পরীক্ষা অসম্পূর্ণ বা ব্যর্থ। রিপোর্ট দেখুন।','नमूना जाँच अधूरी या असफल। रिपोर्ट देखें।','Fixture checks did not pass or were interrupted. See the report.'))
    } catch {
      if (running.current === controller) setReport(JSON.stringify({
        ...evidence, durationMs: Math.round(performance.now() - start),
        result: { status: 'INCOMPLETE', reason: controller.signal.aborted ? 'CANCELLED' : 'TEST_HISTORY_OR_RUNNER_UNAVAILABLE' },
      }, null, 2))
    } finally {
      if (running.current === controller) {
        running.current = null
        setBusy(false)
      }
    }
  }

  function resetHistory() {
    if (running.current || !window.confirm(l('শুধু নমুনা টেস্টের ইতিহাস মুছবেন? আসল হিসাব বদলাবে না।',
      'सिर्फ़ नमूना टेस्ट का इतिहास मिटाएँ? असली हिसाब नहीं बदलेगा।', 'Delete only saved test fixtures? Real accounting is not affected.'))) return
    try {
      resetFixtureHistory(localStorage)
      setReport('')
      setProgress('')
      setCopyState('')
      setSummary(l('শুধু টেস্ট ইতিহাস মুছেছি।','सिर्फ़ टेस्ट इतिहास हटाया गया।','Only test history was reset.'))
    } catch {
      setSummary(l('টেস্ট ইতিহাস মোছা যায়নি।','टेस्ट इतिहास हटाया नहीं जा सका।','Could not reset test history.'))
    }
  }

  async function copyReport() {
    try {
      await navigator.clipboard.writeText(report)
      setCopyState(l('রিপোর্ট কপি হয়েছে।', 'रिपोर्ट कॉपी हुई।', 'Report copied.'))
    } catch {
      setCopyState(l('কপি হয়নি। নিচের লেখাটি নির্বাচন করে কপি করুন।', 'कॉपी नहीं हुई। नीचे का पाठ चुनकर कॉपी करें।', 'Could not copy. Select the report text below to copy manually.'))
    }
  }

  return createPortal(<dialog ref={dialog} onCancel={event => { event.preventDefault(); onClose() }}
    aria-labelledby="quality-centre-title" className="quality-centre">
    <h2 id="quality-centre-title">{l('কোয়ালিটি সেন্টার','क्वालिटी सेंटर','Quality Centre')}</h2>
    <p>{l('শুধু নমুনা খাতা, লটারি ও ডেইলি লেজারের পরীক্ষা। আসল অ্যাকাউন্ট বা ডেটা ব্যবহার হয় না।',
      'सिर्फ़ नमूना खाता, लॉटरी और डेली लेजर की जाँच। असली खाते या डेटा का उपयोग नहीं होता।',
      'Runs Khata, Lottery and Daily Ledger fixture checks. No real account or data is used. The report lists real-device checks not run.')}</p>
    <div className="quality-centre-actions">
      <button type="button" disabled={busy} onClick={() => void run()}>{l('সব নমুনা টেস্ট চালান','सभी नमूना जाँच चलाएँ','Run all fixture checks')}</button>
      {busy && <button type="button" onClick={() => running.current?.abort()}>{l('থামান','रोकें','Cancel')}</button>}
      <button type="button" disabled={busy} onClick={resetHistory}>{l('শুধু টেস্ট ইতিহাস মুছুন','सिर्फ़ टेस्ट इतिहास मिटाएँ','Reset test history only')}</button>
      <button type="button" onClick={onClose}>{l('বন্ধ করুন','बंद करें','Close')}</button>
    </div>
    {progress && <output aria-live="polite">{progress}</output>}
    {summary && <p role="status">{summary}</p>}
    {report && <>
      <button type="button" onClick={() => void copyReport()}>{l('রিপোর্ট কপি করুন','रिपोर्ट कॉपी करें','Copy full report')}</button>
      <textarea readOnly rows={13} aria-label="Diagnostic report" value={report} />
    </>}
    {copyState && <output aria-live="polite">{copyState}</output>}
  </dialog>, document.body)
}

export default function QualityCentreEntry({ language }: Readonly<{ language: Language }>) {
  const [build, setBuild] = useState<Build | null>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    let active = true
    void readQualityBuildInfo().then(info => { if (active) setBuild(info) })
    return () => { active = false }
  }, [])
  if (!build) return null
  return <>
    <button type="button" onClick={event => {
      event.currentTarget.closest('details')?.removeAttribute('open')
      setOpen(true)
    }}>{inLanguage(language,'কোয়ালিটি সেন্টার','क्वालिटी सेंटर','Quality Centre')}</button>
    {open && <QualityPanel build={build} language={language} onClose={() => setOpen(false)} />}
  </>
}
