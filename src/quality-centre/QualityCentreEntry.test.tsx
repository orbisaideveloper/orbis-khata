import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import QualityCentreEntry from './QualityCentreEntry'

const mock = vi.hoisted(() => ({ platform: vi.fn(), build: vi.fn(), run: vi.fn() }))
vi.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: mock.platform },
  registerPlugin: () => ({ qualityCentreBuildInfo: mock.build }),
}))
vi.mock('./lottery-synthetic', () => ({ runLotterySyntheticQuality: mock.run }))

beforeEach(() => {
  vi.resetAllMocks()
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
    return { status: 'PASS', results: [{ id: 'fixture.test', checks: [{ expected: '1', actual: '1' }] }] }
  })
  render(<QualityCentreEntry language="en"/>)
  fireEvent.click(await screen.findByRole('button', { name: 'Quality Centre' }))
  expect(screen.getByRole('dialog')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Run all Lottery checks' }))
  await screen.findByRole('button', { name: 'Copy full report' })
  const report = JSON.parse((screen.getByLabelText('Diagnostic report') as HTMLTextAreaElement).value)
  expect(report.build).toMatchObject({ apiLevel: 35, packageId: 'com.orbisaideveloper.khata.tablettest' })
  expect(report.limit).toContain('Not device')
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
