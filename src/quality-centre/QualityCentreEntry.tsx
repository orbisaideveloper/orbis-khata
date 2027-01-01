import "./quality-centre.css"
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Language } from '../i18n'
import { inLanguage } from '../localize'
import { readQualityBuildInfo } from './build-info'
import { startQualitySampling } from './metrics-sampler'
import { readExternalEvidence } from './external-evidence'
import { combinedCoverage } from './combined-coverage'
import { followupAcceptance } from './followup-evidence'
import { acquireQualityRun, createQualityRunBudget, reportGates } from './report-model'
import { runApprovedLinkReadback } from './link-readback'
import { exportQualityReport } from './export-report'
import { runKhataFullSynthetic } from './khata-full-synthetic'
import { runAdvancedOracle } from './advanced-oracle'
import { reserveFixtureSeed, readFixtureHistory, resetFixtureHistory, saveFixtureRun } from './fixture-history'

import registry from '../../tests/registry/native-ui-control-evidence.json'

const probes:Record<string,[string,string]>={
  'code-roundtrip':['true','6f6382d10b16514f'],
  'verified-preview':['5:true','64dbbe6e07f2365d'],
  'foreign-denied':['0','ade85738daa7c14a'],
  'preview-no-write':['0','04d09fa054ed0223'],
  'invalid-file-no-write':['0','6f588ae8f41297e6'],
  'invalid-key-no-write':['0','7a369f75ca46f68f'],
  'cancel-no-write':['0','4aa318f52fea8a2c'],
  'restore-and-retry':['5:0','ade85738daa7c14a'],
}

export function controlEvidence(native:Record<string,unknown>){
  const accepted=native.currentRun==='PASS'&&native.cleanup==='PASS'&&native.scope==='NATIVE_SQLCIPHER_ISOLATED_DAILY_LEDGER'
  const received=accepted&&Array.isArray(native.backupChecks)?native.backupChecks:[]
  const checks=Object.entries(probes).map(([id,[expected,relatedControl]])=>{
    const matching=received.filter(row=>row?.id===id)
    const passed=matching.length===1&&matching[0].expected===expected&&matching[0].actual===expected
    return {id,relatedControl,expected,actual:passed?expected:null,status:accepted?(passed?'PASS':'FAIL'):'NOT_RUN'}
  })
  const status=native.status==='FAIL'||checks.some(row=>row.status==='FAIL')?'FAIL':accepted?'PASS':'NOT_RUN'
  return {version:1,scope:'ISOLATED_REPOSITORY_ONLY',physicalAcceptance:'NOT_RUN',
    controls:registry.rows.map(({control,androidAcceptance,feature,assertion})=>{
      const local=control.includes('/AndroidLedgerLocalBackup.')
      const reason=local?'PHYSICAL_UI_AND_FILE_PICKER_REQUIRED':
        androidAcceptance==='KH-BAK-001'?'DRIVE_CONSENT_AND_ISOLATED_ACCOUNT_REQUIRED':'SYNC_DISABLED'
      return {control,androidAcceptance,feature,hostAssertion:assertion,status:local?'NOT_RUN':'BLOCKED',reason}
    }),
    repository:{status,checks,reason:status==='PASS'?undefined:native.reason??'NO_VALID_COMPLETED_NATIVE_RECEIPT'}}
}

const stableOracle=(rows:Awaited<ReturnType<typeof runAdvancedOracle>>)=>JSON.stringify(rows.map(({id,verdict,checks})=>({id,verdict,checks})))
type Build = NonNullable<Awaited<ReturnType<typeof readQualityBuildInfo>>>
type PanelProps = Readonly<{ build: Build; language: Language; onClose: () => void }>

function nativeProof(nativeLedger: Record<string, unknown>) {
  const currentVerified = nativeLedger.currentRun==='PASS' && nativeLedger.cleanup==='PASS' && nativeLedger.scope==='NATIVE_SQLCIPHER_ISOLATED_DAILY_LEDGER'
  if (currentVerified && nativeLedger.status==='PASS') {
    return {verdict:'PASS',actual:'Passed actual isolated SQLCipher Daily Ledger repository checks'}
  }
  const actual = currentVerified ? 'Current run PASS; earlier quarantined history remains INCOMPLETE' : 'No accepted native proof'
  if (nativeLedger.status==='FAIL') return {verdict:'FAIL',actual}
  return {verdict:currentVerified ? 'INCOMPLETE' : 'NOT_RUN',actual}
}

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

  function finishRun(controller: AbortController) {
    if (running.current !== controller) return
    running.current = null
    setBusy(false)
  }

  async function run() {
    if (running.current) return
    const releaseRun=acquireQualityRun()
    if(!releaseRun){setSummary(l('আগের পরীক্ষা নিরাপদে বন্ধ হচ্ছে।','पिछली जाँच सुरक्षित रूप से रुक रही है।','Previous test is still stopping safely.'));return}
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
      followupPlan:followupAcceptance(), nativeControls:controlEvidence({}), id: crypto.randomUUID(), build, release: import.meta.env.VITE_KHATA_ANDROID_RELEASE || "Unverified local build",
      source: import.meta.env.VITE_KHATA_WEB_RELEASE,
      sourceSha:import.meta.env.VITE_KHATA_SOURCE_SHA,
      startedAtIST: startedAt.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour12: false }) + ' IST',
      limit: 'Khata, Lottery and Daily Ledger synthetic fixtures; separate native isolated Daily Ledger evidence when supported. Not device-wide, real account, server sync, or release acceptance.',
    }
    let retainedHistory: ReturnType<typeof readFixtureHistory> | null = null
    let verifiedPriorRuns = 0
    let verifiedAdvancedRuns = 0
    const interruptedHistory = () => {
      const last = retainedHistory?.at(-1)
      return {
        previous: last && verifiedPriorRuns === retainedHistory?.length
          ? { status: 'PASS', build: last.build, seed: last.seed }
          : { status: 'NOT_RUN', reason: last ? 'PREVIOUS_TEST_RUN_NOT_VERIFIED' : 'NO_VERIFIED_PREVIOUS_TEST_RUN' },
        verifiedPriorRuns, advancedVerifiedPriorRuns: verifiedAdvancedRuns,
        retainedRuns: retainedHistory?.length ?? null, currentSaved: false, storage: 'TEST_PACKAGE_WEBVIEW_ONLY',
      }
    }
    const external=readExternalEvidence(import.meta.env.VITE_KHATA_QA_CI_EVIDENCE,evidence.sourceSha,build.versionCode)
    const linkPromise=runApprovedLinkReadback(controller.signal).catch(()=>({id:'KH-AND-OQE-LINK-READ-01',status:'BLOCKED',reason:'READBACK_UNAVAILABLE'}))
    const sampling=startQualitySampling()
    const budget=createQualityRunBudget((phase,reason)=>{
      controller.abort()
      if(running.current===controller){setReport(JSON.stringify({...evidence,result:{status:'INCOMPLETE',fixtureStatus:'CANCELLED',reason:'TIMEOUT_WAITING_FOR_SAFE_CLEANUP',phase,deadline:reason},history:interruptedHistory(),runTiming:budget.snapshot(),releaseGate:'FAIL'},null,2))
        setProgress(l('নিরাপদে পরীক্ষা বন্ধ হচ্ছে…','जाँच सुरक्षित रूप से रुक रही है…','Stopping safely; waiting for native cleanup…'))}
    })
    controller.signal.addEventListener('abort',()=>budget.stop(),{once:true})
    const diagnosticReport=async()=>({external,link:await linkPromise,metrics:await sampling.finish(),runTiming:budget.snapshot()})
    async function verifyHistory(archive: ReturnType<typeof readFixtureHistory>) {
      for (const [index,prior] of archive.entries()) {
        controller.signal.throwIfAborted()
        budget.enter('history')
        if(running.current===controller)setProgress(l('পুরোনো পরীক্ষা ','पुरानी जाँच ','Previous checks ')+(index+1)+'/'+archive.length)
        const replay = await runKhataFullSynthetic(controller.signal, undefined, prior.seed, prior.records)
        controller.signal.throwIfAborted()
        if (replay.fixtureStatus !== 'PASS' || JSON.stringify(replay.results) !== prior.expected) {
          if (running.current === controller) {
            setReport(JSON.stringify({ ...evidence, result: { status: 'FAIL', reason: 'PREVIOUS_FIXTURE_CHANGED', previousBuild: prior.build, previousSeed: prior.seed, details: replay.results }, ...await diagnosticReport(), releaseGate:'FAIL' }, null, 2))
            setSummary(l('পুরোনো টেস্ট হিসাব মিলল না। কিছু মুছিনি।','पुराने टेस्ट का हिसाब नहीं मिला। कुछ नहीं हटाया।','Previous test records differ. Nothing was deleted.'))
          }
          return null
        }
        if(prior.advancedExpected===undefined){verifiedPriorRuns++;continue}
        const priorOracle=await runAdvancedOracle(prior.seed,controller.signal,prior.advancedVersion??1)
        controller.signal.throwIfAborted()
        if(priorOracle.some(row=>row.verdict!=='PASS')||stableOracle(priorOracle)!==prior.advancedExpected){
          if(running.current===controller)setReport(JSON.stringify({...evidence,result:{status:'FAIL',reason:'PREVIOUS_ADVANCED_ORACLE_CHANGED',previousBuild:prior.build,previousSeed:prior.seed,details:priorOracle},...await diagnosticReport(),releaseGate:'FAIL'},null,2))
          return null
        }
        verifiedPriorRuns++
        verifiedAdvancedRuns++
      }
      return verifiedAdvancedRuns
    }
    async function checkNative(seed: number) {
      let nativeLedger: Record<string,unknown>={status:'NOT_RUN',reason:'NATIVE_QA_BUILD_REQUIRED'}
      if (!controller.signal.aborted && import.meta.env.VITE_KHATA_QA_CENTRE==='true') {
        try {
          setProgress(l('নেটিভ ডেটাবেস পরীক্ষা…','नेटिव डेटाबेस जाँच…','Native database checks…'))
          const {runQualityNativeLedger}=await import('../native-local/runtime')
          nativeLedger=await runQualityNativeLedger(seed,controller.signal)
        } catch(error) {
          nativeLedger={status:controller.signal.aborted?'INCOMPLETE':'FAIL',
            reason:error instanceof Error && /^QA_[A-Z_]+$/u.test(error.message)?error.message:'NATIVE_LEDGER_TEST_UNAVAILABLE'}
        }
      }
      return nativeLedger
    }
    try {
      budget.enter('history')
      const archive = readFixtureHistory(localStorage)
      retainedHistory = archive
      const last = archive.at(-1)
      const advancedVerifiedPriorRuns = await verifyHistory(archive)
      if (advancedVerifiedPriorRuns === null || running.current !== controller) return
      controller.signal.throwIfAborted()
      budget.enter('fixtures')
      const seed = reserveFixtureSeed(localStorage, archive)
      const { records, ...result } = await runKhataFullSynthetic(controller.signal, (count, total) => {
        if (running.current === controller) setProgress(count + '/' + total)
      }, seed)
      if (running.current !== controller) return
      // Keep the v8/v9 fixture replay contract identical; new oracles have their own IDs.
      controller.signal.throwIfAborted()
      budget.enter('advanced')
      const advanced=await runAdvancedOracle(seed,controller.signal)
      budget.enter('native')
      let nativeLedger = await checkNative(seed)
      if (running.current !== controller) return
      if(!controller.signal.aborted)budget.enter('controls')
      const isolatedControls=!controller.signal.aborted&&import.meta.env.VITE_KHATA_QA_CENTRE==='true'
        ? await (await import('./control-runner')).runControlJourneys(controller.signal,seed) : undefined
      if(running.current!==controller)return
      if(!controller.signal.aborted)budget.enter('links')
      const linkedFixtures=!controller.signal.aborted&&import.meta.env.VITE_KHATA_QA_CENTRE==='true'
        ? await (await import('./link-followup')).runLinkFollowup(seed,controller.signal):undefined
      if(running.current!==controller)return
      if(!controller.signal.aborted)budget.enter('report')
      const diagnostics=await diagnosticReport()
      if(running.current!==controller)return
      const nativeCase='KH-AND-OQE-NATIVE-01'
      nativeLedger={...nativeLedger,id:nativeCase}
      evidence.nativeControls=controlEvidence(nativeLedger)
      if(evidence.nativeControls.repository.status==='FAIL')nativeLedger={...nativeLedger,status:'FAIL'}
      if(result.coverage){
        const proof = nativeProof(nativeLedger)
        result.coverage.cases=result.coverage.cases.map(row=>row.id!==nativeCase?row:{...row,...proof})
        result.coverage.cases=result.coverage.cases.map(row=>row.id!==diagnostics.link.id?row:{...row,verdict:diagnostics.link.status,actual:'Read-only approved binding discovery; delivery separately unverified'})
        const oracleResults=new Map(advanced.map(row=>[row.id,row]))
        result.coverage.cases=result.coverage.cases.map(row=>{const test=oracleResults.get(row.id as typeof advanced[number]['id']);return test?{...row,verdict:test.verdict,actual:'SYNTHETIC_PRODUCT_ORACLE; see expected/actual checks'}:row})
      }
      function recordHistory() {
        const stored = result.fixtureStatus === 'PASS' && advanced.every(row=>row.verdict==='PASS') && !controller.signal.aborted
        if (stored) saveFixtureRun(localStorage, archive, { seed, build: evidence.release, records, expected: JSON.stringify(result.results),advancedExpected:stableOracle(advanced),advancedVersion:2 })
        return {
          previous: last ? { status: 'PASS', build: last.build, seed: last.seed } : { status: 'NOT_RUN', reason: 'NO_PREVIOUS_TEST_RUN' },
          verifiedPriorRuns: archive.length, advancedVerifiedPriorRuns, retainedRuns: archive.length + Number(stored), currentSaved: stored, storage: 'TEST_PACKAGE_WEBVIEW_ONLY',
        }
      }
      const history = recordHistory()
      if(controller.signal.aborted){setReport(JSON.stringify({...evidence,result:{...result,fixtureStatus:'CANCELLED',status:'INCOMPLETE'},nativeLedger,isolatedControls,linkedFixtures,...diagnostics,history,advancedOracle:advanced,releaseGate:'FAIL'},null,2));setSummary('Run interrupted; partial evidence retained.');return}
      const combined=combinedCoverage(external,result.coverage?.cases??[],isolatedControls?.logical)
      const qualityGates=reportGates(result.coverage?.mappingGate,[...result.results,...advanced],result.coverage?.groups??[],result.coverage?.cases??[],nativeLedger,diagnostics.link)
      const accountBaseline='accountBaseline' in diagnostics.link?diagnostics.link.accountBaseline:undefined
      if(accountBaseline?.status==='FAIL'){
        qualityGates.executionProblems.push('TEST_ACCOUNT_BASELINE_MISMATCH')
        qualityGates.executionGate='FAIL'
      }else if(accountBaseline?.status!=='PASS' && import.meta.env.VITE_KHATA_QA_CENTRE==='true' && qualityGates.executionGate==='PASS_SCOPED'){
        qualityGates.executionGate='INCOMPLETE'
      }
      if(isolatedControls && isolatedControls.status!=='PASS'){
        qualityGates.executionProblems.push('ISOLATED_CONTROLS_'+isolatedControls.status)
        qualityGates.executionGate='FAIL'
      }
      if(linkedFixtures?.some(row=>row.status!=='PASS')){
        qualityGates.executionProblems.push('ISOLATED_LINK_FIXTURE_INCOMPLETE_OR_FAILED')
        qualityGates.executionGate='FAIL'
      }
      setReport(JSON.stringify({ ...evidence, isolatedControls, linkedFixtures, durationMs: Math.round(performance.now() - start), history, result, advancedOracle:advanced, nativeLedger, ...diagnostics, qualityGates, combinedCoverage:combined,followupAcceptance:followupAcceptance(combined,linkedFixtures,nativeLedger) }, null, 2))
      if(accountBaseline?.status==='FAIL'){setSummary(l('পুরোনো পরীক্ষার হিসাব মেলেনি। রিপোর্ট দেখুন।','पुराने परीक्षण का हिसाब नहीं मिला। रिपोर्ट देखें।','Approved test-account baseline did not match. See the report.'));return}
      setSummary(result.fixtureStatus === 'PASS' && (!isolatedControls || isolatedControls.status==='PASS') && (!linkedFixtures || linkedFixtures.every(row=>row.status==='PASS'))
        ? l('নমুনা পরীক্ষা পাস। বাস্তব যাচাই বাকি।','नमूना जाँच पास। वास्तविक जाँच बाकी।','Fixture checks passed. Real acceptance is pending.')
        : l('নমুনা পরীক্ষা অসম্পূর্ণ বা ব্যর্থ। রিপোর্ট দেখুন।','नमूना जाँच अधूरी या असफल। रिपोर्ट देखें।','Fixture checks did not pass or were interrupted. See the report.'))
    } catch {
      if (running.current === controller) setReport(JSON.stringify({
        ...evidence, durationMs: Math.round(performance.now() - start),
        result: controller.signal.aborted
          ? { status: 'INCOMPLETE', reason: 'CANCELLED', fixtureStatus: 'CANCELLED' }
          : { status: 'INCOMPLETE', reason: 'TEST_HISTORY_OR_RUNNER_UNAVAILABLE' },
        ...(controller.signal.aborted ? { history: interruptedHistory() } : {}),
        ...await diagnosticReport(),releaseGate:'FAIL',
      }, null, 2))
    } finally {
      budget.stop();sampling.stop();releaseRun()
      finishRun(controller)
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

  async function exportReport(){
    try { await exportQualityReport(report);setCopyState(l('রিপোর্ট ফাইল প্রস্তুত।','रिपोर्ट फ़ाइल तैयार।','Report file prepared.')) }
    catch { setCopyState(l('রিপোর্ট ফাইল দেওয়া যায়নি।','रिपोर्ट फ़ाइल नहीं दी जा सकी।','Could not export report file.')) }
  }

  return createPortal(<dialog ref={dialog} onCancel={event => { event.preventDefault(); onClose() }}
    aria-labelledby="quality-centre-title" className="quality-centre">
    <h2 id="quality-centre-title">{l('কোয়ালিটি সেন্টার','क्वालिटी सेंटर','Quality Centre')}</h2>
    <p>{l('নমুনা খাতা, লটারি ও ডেইলি লেজারের পরীক্ষা। অনুমোদিত লিঙ্ক শুধু পড়ে যাচাই হতে পারে; হিসাব বদলাবে না।',
      'नमूना खाता, लॉटरी और डेली लेजर की जाँच। स्वीकृत लिंक केवल पढ़कर जाँचा जा सकता है; खाते में बदलाव नहीं होगा।',
      'Runs Khata, Lottery and Daily Ledger fixture checks. Synthetic records only; the approved existing link may be checked read-only. The report lists real-device checks not run.')}</p>
    <div className="quality-centre-actions">
      <button type="button" disabled={busy} onClick={() => void run()}>{l('সব টেস্ট চালান','सभी जाँच चलाएँ','Run all tests')}</button>
      {busy && <button type="button" onClick={() => running.current?.abort()}>{l('থামান','रोकें','Cancel')}</button>}
      <button type="button" disabled={busy} onClick={resetHistory}>{l('শুধু টেস্ট ইতিহাস মুছুন','सिर्फ़ टेस्ट इतिहास मिटाएँ','Reset test history only')}</button>
      <button type="button" onClick={onClose}>{l('বন্ধ করুন','बंद करें','Close')}</button>
    </div>
    {progress && <output aria-live="polite">{progress}</output>}
    {summary && <output style={{display: 'block', marginBlock: '.5rem'}}>{summary}</output>}
    {report && <>
      <button type="button" onClick={() => void copyReport()}>{l('রিপোর্ট কপি করুন','रिपोर्ट कॉपी करें','Copy full report')}</button>
      <button type="button" onClick={() => void exportReport()}>{l('সম্পূর্ণ রিপোর্ট ফাইল','पूर्ण रिपोर्ट फ़ाइल','Export full report')}</button>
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
