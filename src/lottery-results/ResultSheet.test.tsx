import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ResultSheet } from './ResultSheet'
import { recoverDocument } from './ticket-client'
import { openNativeLotteryPdf } from './native-pdf'
vi.mock('./ticket-client', () => ({ recoverDocument: vi.fn() }))
vi.mock('./native-pdf', () => ({ openNativeLotteryPdf: vi.fn() }))
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-21T12:00:00Z')); vi.resetAllMocks() })
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks() })
it('recovers an absent selected PDF, opens the validated link on click and stops further polling', async () => {
  vi.mocked(recoverDocument).mockResolvedValueOnce(null).mockResolvedValue({ date: '2026-11-21', slot: '6pm', sambadUrl: 'https://sambad.com/draw.pdf' })
  const popup = { opener: {}, close: vi.fn(), location: { href: 'about:blank' } }
  vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window)
  render(<ResultSheet date="2026-11-21" slot="6pm" language="en"/>)
  await act(async () => {})
  expect(recoverDocument).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByRole('button', { name: 'Sambad PDF' }))
  await act(async () => {})
  expect(popup.opener).toBeNull()
  expect(popup.location.href).toBe('https://sambad.com/draw.pdf')
  expect(screen.getByRole('link', { name: 'Lottery Sambad PDF for this draw' })).toHaveAttribute('href', 'https://sambad.com/draw.pdf')
  await act(async () => { vi.advanceTimersByTime(60000) })
  expect(recoverDocument).toHaveBeenCalledTimes(2)
})
it('cancels stale draw recovery on navigation and never starts another collection for a known link', async () => {
  vi.mocked(recoverDocument).mockImplementationOnce(() => new Promise(() => {}))
  const view = render(<ResultSheet date="2026-11-21" slot="6pm" language="en"/>)
  const signal = vi.mocked(recoverDocument).mock.calls[0][2]
  view.unmount()
  expect(signal.aborted).toBe(true)
  vi.clearAllMocks()
  render(<ResultSheet date="2026-11-21" slot="6pm" language="en" document={{ date: '2026-11-21', slot: '6pm', sambadUrl: 'https://sambad.com/existing.pdf' }}/>)
  await act(async () => { vi.advanceTimersByTime(60000) })
  expect(recoverDocument).not.toHaveBeenCalled()
})

it.each(['1pm','6pm','8pm'] as const)('opens the original %s source on Android without external navigation', async slot => {
  const date = '2026-11-21'
  const url = `https://sambad.com/api-files/lottery-sambad-${slot}-21-11-2026-g446Rz.pdf`
  const browser = vi.spyOn(window, 'open')
  vi.mocked(openNativeLotteryPdf).mockResolvedValue(undefined)
  render(<ResultSheet date={date} slot={slot} language="en" nativePdf document={{ date, slot, sambadUrl: url }}/>)
  fireEvent.click(screen.getByRole('button', { name: 'Lottery Sambad PDF for this draw' }))
  await act(async () => {})
  expect(openNativeLotteryPdf).toHaveBeenCalledExactlyOnceWith({ date, slot, source: 'sambad', url, language: 'en' })
  expect(screen.queryByRole('link')).toBeNull()
  expect(browser).not.toHaveBeenCalled()
})
it('dispatches distinct native official GET/POST requests; the web still submits the original POST form', async () => {
  const date = '2026-11-21'
  const title = 'Original official gazette for this draw'
  const url = 'https://nagalandlotteries.com/old_results/MN211126.PDF'
  vi.mocked(recoverDocument).mockResolvedValue(null)
  const native = render(<ResultSheet date={date} slot="1pm" language="en" nativePdf document={{ date, slot: '1pm', officialUrl: url }}/>)
  fireEvent.click(screen.getByRole('button', { name: title }))
  await act(async () => {})
  expect(openNativeLotteryPdf).toHaveBeenLastCalledWith({date, slot: '1pm', source: 'gazette', url, language: 'en'})
  native.unmount()
  const gazette = {date, slot: '6pm', officialSource: 'sikkim-6pm' as const}
  const post = render(<ResultSheet date={date} slot="6pm" language="en" nativePdf document={gazette}/>)
  const button = screen.getByRole('button', { name: title })
  expect(button.closest('form')).toBeNull()
  fireEvent.click(button)
  await act(async () => {})
  expect(openNativeLotteryPdf).toHaveBeenLastCalledWith({date, slot: '6pm', source: 'sikkim-gazette', url: undefined, language: 'en'})
  post.unmount()
  render(<ResultSheet date={date} slot="6pm" language="en" document={gazette}/>)
  const form = screen.getByRole('button', { name: title }).closest('form')!
  expect(form).toHaveAttribute('target','_blank')
  expect(form).toHaveAttribute('method','post')
  expect(new FormData(form).get('deardbpdf')).toBe('21/11/2026')
  await act(async () => {})
})
it('keeps native pending recovery bounded, opens a click-driven recovery, and prefers a corrected publisher URL', async () => {
  const date = '2026-11-21', slot = '6pm'
  const first = 'https://sambad.com/first.pdf'
  const corrected = 'https://sambad.com/corrected.pdf'
  vi.mocked(recoverDocument).mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValue({ date, slot, sambadUrl: first })
  const browser = vi.spyOn(window,'open')
  const view = render(<ResultSheet date={date} slot={slot} language="en" nativePdf/>)
  await act(async () => {})
  expect(screen.getByText(/Waiting for publication/)).toBeVisible()
  await act(async () => {vi.advanceTimersByTime(29999)})
  expect(recoverDocument).toHaveBeenCalledTimes(1)
  await act(async () => {vi.advanceTimersByTime(1)})
  expect(recoverDocument).toHaveBeenCalledTimes(2)
  fireEvent.click(screen.getByRole('button', { name: 'Sambad PDF' }))
  await act(async () => {})
  expect(openNativeLotteryPdf).toHaveBeenLastCalledWith({date, slot, source: 'sambad', url: first, language: 'en'})
  view.rerender(<ResultSheet date={date} slot={slot} language="en" nativePdf document={{date,slot,sambadUrl: corrected}}/>)
  fireEvent.click(screen.getByRole('button', { name: 'Lottery Sambad PDF for this draw' }))
  await act(async () => {})
  expect(openNativeLotteryPdf).toHaveBeenLastCalledWith({date, slot, source: 'sambad', url: corrected, language: 'en'})
  await act(async () => {vi.advanceTimersByTime(60000)})
  expect(recoverDocument).toHaveBeenCalledTimes(3)
  expect(browser).not.toHaveBeenCalled()
})
it('ignores late recovery after the selected draw leaves and reports failure without a native bridge', async () => {
  const date = '2026-11-21', slot = '6pm', sambadUrl = 'https://sambad.com/draw.pdf'
  vi.mocked(recoverDocument).mockResolvedValueOnce(null)
  let resolve!: (value: {date: string; slot: string; sambadUrl: string}) => void
  vi.mocked(recoverDocument).mockReturnValueOnce(new Promise(done => {resolve = done}))
  const view = render(<ResultSheet date={date} slot={slot} language="en" nativePdf/>)
  await act(async () => {})
  fireEvent.click(screen.getByRole('button', { name: 'Sambad PDF' }))
  view.unmount()
  await act(async () => resolve({date,slot,sambadUrl}))
  expect(openNativeLotteryPdf).not.toHaveBeenCalled()
  vi.mocked(openNativeLotteryPdf).mockRejectedValueOnce(new Error('unavailable'))
  render(<ResultSheet date={date} slot={slot} language="en" nativePdf document={{date,slot,sambadUrl}}/>)
  fireEvent.click(screen.getByRole('button', { name: 'Lottery Sambad PDF for this draw' }))
  await act(async () => {})
  expect(screen.getByText('Could not open the in-app PDF. Please retry.')).toBeVisible()
  expect(screen.queryByRole('link')).toBeNull()
})
it('turns an aborted recovery deadline into a retriable result state', async () => {
  vi.mocked(recoverDocument).mockImplementationOnce((_date,_slot,signal) => new Promise((_resolve,reject) => signal.addEventListener('abort',() => reject(new Error('aborted')))))
  render(<ResultSheet date="2026-11-21" slot="6pm" language="en" nativePdf/>)
  await act(async () => {vi.advanceTimersByTime(25000)})
  expect(screen.getByText('Could not collect now. Please retry.')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Sambad PDF' })).toBeEnabled()
})

it('R7 exposes the official web Gazette as its own safe link, not a Sambad substitute',async()=>{
 const date='2026-11-21',slot='1pm',officialUrl='https://nagalandlotteries.com/old_results/MN211126.PDF'
 render(<ResultSheet date={date} slot={slot} language="en" document={{date,slot,officialUrl,sambadUrl:'https://sambad.com/draw.pdf'}}/>)
 const official=screen.getByRole('link',{name:'Original official gazette for this draw'})
 expect(official).toHaveAttribute('href',officialUrl)
 expect(official).toHaveAttribute('target','_blank')
 expect(official).toHaveAttribute('rel','noopener noreferrer')
 expect(screen.getByRole('link',{name:'Lottery Sambad PDF for this draw'})).not.toHaveAttribute('href',officialUrl)
 expect(openNativeLotteryPdf).not.toHaveBeenCalled()
})
