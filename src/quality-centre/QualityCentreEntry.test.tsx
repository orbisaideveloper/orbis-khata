import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import QualityCentreEntry, {controlEvidence} from './QualityCentreEntry'

const mock = vi.hoisted(() => ({ platform: vi.fn(), build: vi.fn(), run: vi.fn() }))
vi.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: mock.platform },
  registerPlugin: () => ({ qualityCentreBuildInfo: mock.build }),
}))
vi.mock('./khata-full-synthetic', () => ({ runKhataFullSynthetic: mock.run }))

beforeEach(() => {
  vi.resetAllMocks()
  localStorage.clear()
  mock.platform.mockReturnValue('android')
  mock.build.mockResolvedValue({ packageId: 'com.orbisaideveloper.khata.tablettest', apiLevel: 35 })
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable:true, value:function (this: HTMLDialogElement) { this.open = true } })
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable:true, value:function (this: HTMLDialogElement) { this.open = false } })
})
afterEach(() => {
  cleanup()
  Reflect.deleteProperty(HTMLDialogElement.prototype,'showModal')
  Reflect.deleteProperty(HTMLDialogElement.prototype,'close')
  vi.restoreAllMocks()
})

it('does not ask for diagnostic permissions or render a menu on Web', async () => {
  mock.platform.mockReturnValue('web')
  render(<QualityCentreEntry language="en"/>)
  expect(mock.build).not.toHaveBeenCalled()
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
})

it('fails closed on Android with the public package', async () => {
  mock.build.mockResolvedValue({ packageId: 'com.orbisaideveloper.khata', apiLevel: 35 })
  const { findAllByRole } = render(<><button type="button">Existing item</button><QualityCentreEntry language="en"/></>)
  await mock.build.mock.results[0].value
  expect(await findAllByRole('button')).toHaveLength(1)
})

it('opens only the isolated native gate and exposes scoped expected and actual results', async () => {
  mock.run.mockImplementation(async (_signal, progress) => {
    progress(1, 1)
    return { fixtureStatus: 'PASS', acceptance: 'INCOMPLETE', records: { book: { entries: [{}, {}] }, daily: Array(7).fill({}) }, results: [{ id: 'fixture.test', checks: [{ expected: '1', actual: '1' }] }] }
  })
  render(<QualityCentreEntry language="en"/>)
  fireEvent.click(await screen.findByRole('button', { name: 'Quality Centre' }))
  expect(screen.getByRole('dialog')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Run all tests' }))
  await screen.findByRole('button', { name: 'Copy full report' })
  const report = JSON.parse((screen.getByLabelText('Diagnostic report') as HTMLTextAreaElement).value)
  expect(report.build).toMatchObject({ apiLevel: 35, packageId: 'com.orbisaideveloper.khata.tablettest' })
  expect(report.combinedCoverage.counts.total).toBe(228)
  expect(report.followupAcceptance).toMatchObject({mappingValid:true,priorScoped:8,remainingBeforeCurrentRun:35})
  expect(report.followupAcceptance.rows).toHaveLength(43)
  expect(report.combinedCoverage.byLevel.browser.notRun).toBe(145)
  expect(report.combinedCoverage.byLevel.database.notRun).toBe(27)
  expect(report.nativeControls.controls).toHaveLength(30)
  expect(new Set(report.nativeControls.controls.map((r:{control:string})=>r.control)).size).toBe(30)
  expect(report.nativeControls.controls.filter((r:{status:string})=>r.status==='BLOCKED')).toHaveLength(20)
  expect(report.nativeControls.repository.status).toBe('NOT_RUN')
  expect(report.limit).toContain('Not device')
  expect(report.runTiming.timeout).toBeNull()
  expect(report.runTiming.phases.map((x:{phase:string})=>x.phase)).toEqual(['history','fixtures','advanced','native','controls','links','report'])
  expect(report.history).toMatchObject({ currentSaved: true, retainedRuns: 1, previous: { status: 'NOT_RUN' } })
  expect(screen.getByText('Fixture checks passed. Real acceptance is pending.')).toBeVisible()
  expect(report.result.results[0].checks[0]).toEqual({ expected: '1', actual: '1' })
})

it('consumes Android Back to close the synthetic report instead of closing the app', async () => {
  render(<QualityCentreEntry language="en"/>)
  fireEvent.click(await screen.findByRole('button', {name:'Quality Centre'}))
  const back = new Event('orbis-native-back', {cancelable:true})
  await act(async () => { window.dispatchEvent(back) })
  expect(back.defaultPrevented).toBe(true)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})


it('keeps the old run, checks it before using the next seed, and only resets test history with confirmation', async () => {
  const records = { book: { entries: [{}, {}] }, daily: Array(7).fill({}) }
  mock.run.mockResolvedValue({ fixtureStatus: 'PASS', acceptance: 'INCOMPLETE', records, results: [{ id: 't', verdict: 'PASS' }] })
  localStorage.setItem('real-book-test-marker','keep')
  render(<QualityCentreEntry language="en"/>)
  fireEvent.click(await screen.findByRole('button', {name:'Quality Centre'}))
  const action = screen.getByRole('button', {name:'Run all tests'})
  fireEvent.click(action)
  await screen.findByRole('button', {name:'Copy full report'})
  const seed = mock.run.mock.calls[0][2]
  fireEvent.click(action)
  await screen.findByRole('button', {name:'Copy full report'})
  expect(mock.run.mock.calls[1].slice(2)).toEqual([seed, records])
  expect(mock.run.mock.calls[2][2]).toBe(seed + 1)
  const report = JSON.parse((screen.getByLabelText('Diagnostic report') as HTMLTextAreaElement).value)
  expect(report.history).toMatchObject({ retainedRuns: 2, previous: { status: 'PASS', seed } })
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  const reset = screen.getByRole('button', {name:'Reset test history only'})
  fireEvent.click(reset)
  expect(screen.getByRole('button', {name:'Copy full report'})).toBeVisible()
  confirm.mockReturnValue(true)
  fireEvent.click(reset)
  expect(screen.queryByRole('button', {name:'Copy full report'})).toBeNull()
  expect(localStorage.getItem('real-book-test-marker')).toBe('keep')
})

it('revalidates every retained run and refuses to overwrite an older damaged receipt', async () => {
  const records = {book:{entries:[{},{}]},daily:Array(7).fill({})}
  const expected = JSON.stringify([{id:'t',verdict:'PASS'}])
  const historyKey = 'orbis.khata.test-only.fixture-history.v1'
  const original = JSON.stringify({schema:1,runs:[
    {seed:1,build:'old',records,expected:'older mismatch'},
    {seed:2,build:'old',records,expected},
  ]})
  localStorage.setItem(historyKey,original)
  mock.run.mockResolvedValue({fixtureStatus:'PASS',acceptance:'INCOMPLETE',records,results:JSON.parse(expected)})
  render(<QualityCentreEntry language="en"/>)
  fireEvent.click(await screen.findByRole('button',{name:'Quality Centre'}))
  fireEvent.click(screen.getByRole('button',{name:'Run all tests'}))
  await screen.findByRole('button',{name:'Copy full report'})
  expect(mock.run).toHaveBeenCalledTimes(1)
  const report=JSON.parse((screen.getByLabelText('Diagnostic report') as HTMLTextAreaElement).value)
  expect(report.result).toMatchObject({status:'FAIL',reason:'PREVIOUS_FIXTURE_CHANGED',previousSeed:1})
  expect(localStorage.getItem(historyKey)).toBe(original)
})

it('does not reserve a seed or begin fresh fixtures when cancelled at the empty-history handoff',async()=>{
 const seedKey='orbis.khata.test-only.fixture-history.v1.last-attempt-seed'
 render(<QualityCentreEntry language="en"/>)
 fireEvent.click(await screen.findByRole('button',{name:'Quality Centre'}))
 fireEvent.click(screen.getByRole('button',{name:'Run all tests'}))
 fireEvent.click(screen.getByRole('button',{name:'Cancel'}))
 await screen.findByRole('button',{name:'Copy full report'})
 expect(mock.run).not.toHaveBeenCalled()
 expect(localStorage.getItem(seedKey)).toBeNull()
 const report=JSON.parse((screen.getByLabelText('Diagnostic report') as HTMLTextAreaElement).value)
 expect(report.result).toMatchObject({status:'INCOMPLETE',reason:'CANCELLED',fixtureStatus:'CANCELLED'})
 expect(report.history).toMatchObject({currentSaved:false,retainedRuns:0,verifiedPriorRuns:0,advancedVerifiedPriorRuns:0})
 expect(report.releaseGate).toBe('FAIL')
})

it('cancellation during replay preserves the exact prior receipt and does not claim it was verified', async () => {
 const historyKey='orbis.khata.test-only.fixture-history.v1'
 const original=JSON.stringify({schema:1,runs:[{seed:1,build:'prior',records:{book:{entries:[{},{}]},daily:Array(7).fill({})},expected:'[]'}]})
 localStorage.setItem(historyKey,original)
 mock.run.mockImplementation(async signal=>{
   if(!signal.aborted) await new Promise<void>(resolve=>signal.addEventListener('abort',()=>resolve(),{once:true}))
   return {fixtureStatus:'CANCELLED',results:[]}
 })
 render(<QualityCentreEntry language="en"/>)
 fireEvent.click(await screen.findByRole('button',{name:'Quality Centre'}))
 fireEvent.click(screen.getByRole('button',{name:'Run all tests'}))
 expect(mock.run).toHaveBeenCalledTimes(1)
 fireEvent.click(screen.getByRole('button',{name:'Cancel'}))
 await screen.findByRole('button',{name:'Copy full report'})
 const report=JSON.parse((screen.getByLabelText('Diagnostic report') as HTMLTextAreaElement).value)
 expect(report.result).toMatchObject({status:'INCOMPLETE',fixtureStatus:'CANCELLED'})
 expect(report.history).toMatchObject({currentSaved:false,retainedRuns:1,verifiedPriorRuns:0,previous:{status:'NOT_RUN'}})
 expect(report.releaseGate).toBe('FAIL')
 expect(localStorage.getItem(historyKey)).toBe(original)
 expect(localStorage.getItem(historyKey+'.last-attempt-seed')).toBeNull()
})

it('cancellation of new fixtures reports only the prior verified receipt and preserves it', async () => {
 const historyKey='orbis.khata.test-only.fixture-history.v1'
 const records={book:{entries:[{},{}]},daily:Array(7).fill({})}
 const original=JSON.stringify({schema:1,runs:[{seed:1,build:'prior',records,expected:'[]'}]})
 localStorage.setItem(historyKey,original)
 mock.run.mockResolvedValueOnce({fixtureStatus:'PASS',results:[],records}).mockImplementationOnce(async signal=>{
   if(!signal.aborted) await new Promise<void>(resolve=>signal.addEventListener('abort',()=>resolve(),{once:true}))
   return {fixtureStatus:'CANCELLED',results:[],records}
 })
 render(<QualityCentreEntry language="en"/>)
 fireEvent.click(await screen.findByRole('button',{name:'Quality Centre'}))
 fireEvent.click(screen.getByRole('button',{name:'Run all tests'}))
 await vi.waitFor(()=>expect(mock.run).toHaveBeenCalledTimes(2))
 fireEvent.click(screen.getByRole('button',{name:'Cancel'}))
 await screen.findByRole('button',{name:'Copy full report'})
 const report=JSON.parse((screen.getByLabelText('Diagnostic report') as HTMLTextAreaElement).value)
 expect(report.result).toMatchObject({status:'INCOMPLETE',fixtureStatus:'CANCELLED'})
 expect(report.history).toMatchObject({currentSaved:false,retainedRuns:1,verifiedPriorRuns:1,previous:{status:'PASS',seed:1}})
 expect(report.releaseGate).toBe('FAIL')
 expect(localStorage.getItem(historyKey)).toBe(original)
 expect(localStorage.getItem(historyKey+'.last-attempt-seed')).toBe('2')
})

it('requires exact scoped backup evidence, cleanup and unique control references',()=>{
 const plan=controlEvidence({})
 const backupChecks=plan.repository.checks.map(({id,expected,relatedControl})=>{
   expect(plan.controls.filter(row=>row.control.endsWith('#'+relatedControl))).toHaveLength(1)
   return {id,expected,actual:expected}
 })
 const receipt={currentRun:'PASS',cleanup:'PASS',scope:'NATIVE_SQLCIPHER_ISOLATED_DAILY_LEDGER',backupChecks,status:'INCOMPLETE'}
 expect(controlEvidence(receipt).repository.status).toBe('PASS')
 expect(controlEvidence({...receipt,cleanup:'FAILED',status:'FAIL'}).repository.status).toBe('FAIL')
 expect(controlEvidence({...receipt,scope:'HOST'}).repository.status).toBe('NOT_RUN')
 expect(controlEvidence({...receipt,backupChecks:[...backupChecks,backupChecks[0]]}).repository.status).toBe('FAIL')
 expect(controlEvidence({...receipt,backupChecks:backupChecks.slice(1)}).repository.status).toBe('FAIL')
})

it('keeps eight synthetic receipts and exports isolated evidence separately from native and release gates',async()=>{
  vi.stubEnv('VITE_KHATA_QA_CENTRE','true')
  vi.doMock('../native-local/runtime',()=>({nativeLocalActor:()=>null,runQualityNativeLedger:async()=>({status:'NOT_RUN'})}))
  const records={book:{entries:[{},{}]},daily:Array(7).fill({})}
  const results=[{id:'t',verdict:'PASS'}]
  const key='orbis.khata.test-only.fixture-history.v1'
  const runs=Array.from({length:8},(_,i)=>({seed:1668+i,build:'synthetic',records,expected:JSON.stringify(results)}))
  localStorage.setItem(key,JSON.stringify({schema:1,runs}))
  mock.run.mockResolvedValue({fixtureStatus:'PASS',records,results})
  try{
    render(<QualityCentreEntry language="en"/>)
    fireEvent.click(await screen.findByRole('button',{name:'Quality Centre'}))
    fireEvent.click(screen.getByRole('button',{name:'Run all tests'}))
    await screen.findByRole('button',{name:'Export full report'},{timeout:15000})
    const report=JSON.parse((screen.getByLabelText('Diagnostic report') as HTMLTextAreaElement).value)
    expect(report.history).toMatchObject({verifiedPriorRuns:8,retainedRuns:9})
    expect(JSON.parse(localStorage.getItem(key)!).runs.slice(0,8)).toEqual(runs)
    expect(report.isolatedControls).toMatchObject({status:'PASS',external:'NOT_RUN'})
    expect(report.isolatedControls.rows).toHaveLength(30)
    expect(report.isolatedControls.logical).toHaveLength(13)
    expect(report.linkedFixtures).toHaveLength(5)
    expect(report.linkedFixtures.every((row:{status:string;physical:string})=>row.status==='PASS'&&row.physical==='NOT_RUN')).toBe(true)
    expect(report.followupAcceptance.rows.filter((row:{linkFixture:unknown})=>row.linkFixture!==null)).toHaveLength(5)
    expect(report.nativeControls.repository.status).toBe('NOT_RUN')
    expect(report.qualityGates.releaseGate).toBe('FAIL')
  }finally{vi.doUnmock('../native-local/runtime');vi.unstubAllEnvs()}
},20000)
