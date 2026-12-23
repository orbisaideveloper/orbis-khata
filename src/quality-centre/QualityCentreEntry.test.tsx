import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import QualityCentreEntry from './QualityCentreEntry'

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
  expect(report.limit).toContain('Not device')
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
 expect(report.result).toMatchObject({status:'INCOMPLETE',reason:'CANCELLED'})
})
