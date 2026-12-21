import "./quality-centre.css"
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Language } from '../i18n'
import { inLanguage } from '../localize'
import { readQualityBuildInfo } from './build-info'
import { runLotterySyntheticQuality } from './lottery-synthetic'

type Build = NonNullable<Awaited<ReturnType<typeof readQualityBuildInfo>>>
type PanelProps = Readonly<{ build: Build; language: Language; onClose: () => void }>

function QualityPanel({ build, language, onClose }: PanelProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const running = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState('')
  const [ report, setReport ] = useState('')
  const [copyState, setCopyState] = useState('')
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
    const evidence = {
      id: crypto.randomUUID(), build, release: import.meta.env.VITE_KHATA_ANDROID_RELEASE || "Unverified local build",
      source: import.meta.env.VITE_KHATA_WEB_RELEASE,
      startedAtIST: startedAt.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour12: false }) + ' IST',
      limit: 'Lottery in-memory accounting and simulated reconnect checks only. Not device, real account, server sync, or release acceptance.',
    }
    try {
      const result = await runLotterySyntheticQuality(controller.signal, (count, total) => {
        if (running.current === controller) setProgress(count + '/' + total)
      })
      if (running.current === controller) setReport(JSON.stringify({
        ...evidence, durationMs: Math.round(performance.now() - start), result,
      }, null, 2))
    } catch {
      if (running.current === controller) setReport(JSON.stringify({
        ...evidence, durationMs: Math.round(performance.now() - start),
        result: { status: 'INCOMPLETE', reason: 'The diagnostic runner could not finish.' },
      }, null, 2))
    } finally {
      if (running.current === controller) {
        running.current = null
        setBusy(false)
      }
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
    <p>{l('শুধু নমুনা লটারি হিসাবের পরীক্ষা। আসল অ্যাকাউন্ট বা ডেটা ব্যবহার হয় না।',
      'सिर्फ़ नमूना लॉटरी हिसाब की जाँच। असली खाते या डेटा का उपयोग नहीं होता।',
      'Runs synthetic Lottery accounting and simulated reconnect checks. No real account or data is used.')}</p>
    <div className="quality-centre-actions">
      <button type="button" disabled={busy} onClick={() => void run()}>{l('লটারির সব টেস্ট চালান','लॉटरी की सभी जाँच चलाएँ','Run all Lottery checks')}</button>
      {busy && <button type="button" onClick={() => running.current?.abort()}>{l('থামান','रोकें','Cancel')}</button>}
      <button type="button" onClick={onClose}>{l('বন্ধ করুন','बंद करें','Close')}</button>
    </div>
    {progress && <output aria-live="polite">{progress}</output>}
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
