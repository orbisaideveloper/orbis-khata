import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TicketSearch } from './TicketSearch'
import { LotteryResults } from './LotteryResults'
vi.mock('./useResultFeed', () => import('./result-feed.fixture'))
import { checkTicket } from './ticket-client'
const qr = vi.hoisted(() => ({ decode: vi.fn(), stop: vi.fn() }))
vi.mock('@zxing/browser', () => ({ BrowserQRCodeReader: class { decodeFromConstraints = qr.decode } }))
vi.mock('./ticket-client', () => ({ checkTicket: vi.fn() }))
const ticket = { date: '2026-11-20', slot: '8pm' as const, series: '35B', number: '00220' }
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-21T05:00:00Z')); vi.clearAllMocks(); qr.decode.mockResolvedValue({ stop: qr.stop }) })
afterEach(() => { cleanup(); vi.useRealTimers() })
async function openScanner() {
  fireEvent.click(screen.getByRole('button', { name: 'Scan QR' }))
  await waitFor(() => expect(qr.decode).toHaveBeenCalled())
  await act(async () => {})
  return qr.decode.mock.calls[0][2]
}
const view = () => render(<TicketSearch date={ticket.date} slot={ticket.slot} language="en"/>)
const fill = () => { fireEvent.change(screen.getByRole('textbox', { name: 'Ticket series' }), { target: { value: ticket.series } }); fireEvent.change(screen.getByRole('textbox', { name: 'Ticket number' }), { target: { value: ticket.number } }) }
it('checks one selected ticket explicitly and never turns a missing result into no prize', async () => {
  vi.mocked(checkTicket).mockResolvedValueOnce({ ...ticket, status: 'win', prize: { tier: '5th', amount: 120 } })
  view(); fill()
  fireEvent.click(screen.getByRole('button', { name: 'Check number' }))
  await act(async () => {})
  expect(screen.getByText('Prize match found')).toBeVisible()
  fireEvent.change(screen.getByRole('textbox', { name: 'Ticket number' }), { target: { value: '00221' } })
  expect(screen.queryByText('Prize match found')).not.toBeInTheDocument()
  vi.mocked(checkTicket).mockRejectedValueOnce(new Error('TICKET_UNAVAILABLE'))
  fireEvent.click(screen.getByRole('button', { name: 'Check number' }))
  await act(async () => {})
  expect(screen.getByText(/Could not check now/)).toBeVisible()
  expect(screen.queryByText('No prize match in this draw')).not.toBeInTheDocument()
})
it('blocks malformed tickets and cancels stale results after an edit or unmount', async () => {
  const rendered = view()
  fireEvent.click(screen.getByRole('button', { name: 'Check number' }))
  expect(checkTicket).not.toHaveBeenCalled()
  fill()
  let resolve: (value: unknown) => void = () => {}
  vi.mocked(checkTicket).mockImplementationOnce(() => new Promise(done => { resolve = done as typeof resolve }))
  fireEvent.click(screen.getByRole('button', { name: 'Check number' }))
  const signal = vi.mocked(checkTicket).mock.calls[0][1]
  fireEvent.change(screen.getByRole('textbox', { name: 'Ticket number' }), { target: { value: '00221' } })
  expect(signal.aborted).toBe(true)
  await act(async () => { resolve({ ...ticket, status: 'no_prize', prize: null }) })
  expect(screen.queryByText('No prize match in this draw')).not.toBeInTheDocument()
  rendered.unmount()
})
it('reads QR text locally, requires explicit draw confirmation and stops camera on exit', async () => {
  const rendered = view()
  const callback = await openScanner()
  act(() => callback({ getText: () => '35B00220' }, null, { stop: qr.stop }))
  expect(screen.getByRole('textbox', { name: 'Ticket series' })).toHaveValue('35B')
  expect(screen.getByRole('textbox', { name: 'Ticket number' })).toHaveValue('00220')
  expect(checkTicket).not.toHaveBeenCalled()
  expect(qr.stop).toHaveBeenCalled()
  rendered.unmount()
})
it('handles permission denial and unrecognized QR without following embedded links', async () => {
  qr.decode.mockRejectedValueOnce(new Error('NotAllowedError'))
  view()
  fireEvent.click(screen.getByRole('button', { name: 'Scan QR' }))
  await waitFor(() => expect(qr.decode).toHaveBeenCalled())
  await act(async () => {})
  expect(screen.getByText(/Camera unavailable/)).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Scan QR' }))
  await waitFor(() => expect(qr.decode).toHaveBeenCalled())
  await act(async () => {})
  act(() => qr.decode.mock.calls[1][2]({ getText: () => 'https://evil.test/' }, null, { stop: qr.stop }))
  expect(screen.getByText(/Unrecognized QR format/)).toBeVisible()
  expect(checkTicket).not.toHaveBeenCalled()
})

it('centers scanning in a modal, consumes Android back and restores page scrolling', async () => {
  document.body.style.overflow = 'auto'
  view()
  const opener = screen.getByRole('button', { name: 'Scan QR' })
  opener.focus()
  fireEvent.click(opener)
  await act(async () => {})
  expect(screen.getByRole('dialog', { name: 'Scan your ticket' })).toHaveAttribute('open')
  expect(document.body.style.overflow).toBe('hidden')
  const stopTrack = vi.fn()
  const camera = screen.getByLabelText('QR camera') as HTMLVideoElement
  camera.srcObject = { getTracks: () => [{ stop: stopTrack }] } as unknown as MediaStream
  const back = new Event('orbis-native-back', { cancelable: true })
  act(() => { expect(window.dispatchEvent(back)).toBe(false) })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(document.body.style.overflow).toBe('auto')
  expect(qr.stop).toHaveBeenCalled()
  expect(checkTicket).not.toHaveBeenCalled()
  expect(opener).toHaveFocus()
  expect(stopTrack).toHaveBeenCalledOnce()
})
it('closes camera with the dialog cancel action without changing typed ticket values', async () => {
  view(); fill()
  fireEvent.click(screen.getByRole('button', { name: 'Scan QR' }))
  await waitFor(() => expect(qr.decode).toHaveBeenCalled())
  await act(async () => {})
  fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByRole('textbox', { name: 'Ticket number' })).toHaveValue('00220')
  expect(checkTicket).not.toHaveBeenCalled()
})

it('translates a current failure after a language change without losing the typed ticket', async () => {
  vi.mocked(checkTicket).mockRejectedValueOnce(new Error('TICKET_BUSY'))
  const rendered = view(); fill()
  fireEvent.click(screen.getByRole('button', { name: 'Check number' }))
  await act(async () => {})
  expect(screen.getByText('Checks are busy. Please try again shortly.')).toBeVisible()
  rendered.rerender(<TicketSearch date={ticket.date} slot={ticket.slot} language="bn"/>)
  expect(screen.getByText('যাচাই ব্যস্ত আছে। একটু পরে আবার চেষ্টা করুন।')).toBeVisible()
  expect(screen.getByRole('textbox', { name: 'টিকিট নম্বর' })).toHaveValue('00220')
  expect(checkTicket).toHaveBeenCalledOnce()
})


it.each([
  [true, 'Could not check now'],
  [false, 'You are offline'],
])('keeps an interrupted online check unverified when connection-after-request=%s', async (onlineAfterRequest, title) => {
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
  vi.mocked(checkTicket).mockImplementationOnce(async () => {
    online.mockReturnValue(onlineAfterRequest)
    throw new Error('NETWORK_FAILED')
  })
  try {
    view(); fill()
    fireEvent.click(screen.getByRole('button', { name: 'Check number' }))
    const result = await screen.findByRole('dialog', { name: title })
    expect(result).toHaveTextContent('This does not mean no prize.')
    expect(checkTicket).toHaveBeenCalledOnce()
  } finally { online.mockRestore() }
})

it('shows the selected paper-ticket draw and sends exactly that date and slot', async () => {
  vi.mocked(checkTicket).mockResolvedValue({ ...ticket, status: 'no_prize', prize: null })
  view(); fill()
  expect(screen.getByText('2026-11-20 · 8PM IST')).toBeVisible()
  expect(screen.getByText(/Numbers are checked only against this selected draw/)).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Check number' }))
  await act(async () => {})
  expect(vi.mocked(checkTicket).mock.calls[0][0]).toEqual(ticket)
  expect(screen.getByText('No prize match in this draw')).toBeVisible()
})

it('automatically checks a full decoded paper-ticket draw exactly once without a button press', async () => {
  const onDrawChange = vi.fn()
  const expected = { date: ticket.date, slot: '6pm' as const, series: '94B', number: '00340' }
  vi.mocked(checkTicket).mockResolvedValueOnce({ ...expected, status: 'pending', prize: null })
  render(<TicketSearch date={ticket.date} slot="1pm" language="en" onDrawChange={onDrawChange}/> )
  const callback = await openScanner()
  act(() => {
    const result = { getText: () => 'SK DR EMPIRE 6PM 60 201126 TKT NO: 94B 00340' }
    callback(result, null, { stop: qr.stop })
    callback(result, null, { stop: qr.stop })
  })
  expect(onDrawChange).toHaveBeenCalledExactlyOnceWith(expected)
  expect(screen.getByText(/2026-11-20 · 6PM IST · 94B 00340/)).toBeVisible()
  expect(await screen.findByRole('dialog', { name: 'Awaiting draw publication' })).toHaveTextContent('94B 00340')
  expect(checkTicket).toHaveBeenCalledExactlyOnceWith(expected, expect.any(AbortSignal))
  expect(qr.stop).toHaveBeenCalled()
})

it('keeps scanning after an unrelated QR and rejects an out-of-window ticket', async () => {
  view()
  const callback = await openScanner()
  act(() => callback({ getText: () => 'https://untrusted.test/' }, null, { stop: qr.stop }))
  expect(qr.stop).not.toHaveBeenCalled()
  expect(screen.getByRole('dialog')).toBeVisible()
  act(() => callback({ getText: () => 'SK DR EMPIRE 6PM 60 201025 TKT NO: 94B 00340' }, null, { stop: qr.stop }))
  expect(checkTicket).not.toHaveBeenCalled()
  expect(screen.getByRole('textbox', { name: 'Ticket number' })).toHaveValue('')
})

it('updates the selected draw without interrupting a full QR check and cancels it on a manual draw change', async () => {
  let resolveResult: (result: Awaited<ReturnType<typeof checkTicket>>) => void = () => {}
  const expected = { date: ticket.date, slot: '6pm' as const, series: '94B', number: '00340' }
  vi.mocked(checkTicket).mockImplementationOnce(() => new Promise(resolve => { resolveResult = resolve }))
  render(<LotteryResults language="en" onBack={vi.fn()}/>)
  const callback = await openScanner()
  act(() => callback({ getText: () => 'SK DR EMPIRE 6PM 60 201126 TKT NO: 94B 00340' }, null, { stop: qr.stop }))
  expect(screen.getByLabelText('Draw date')).toHaveValue('2026-11-20')
  expect(screen.getByLabelText('Draw time (IST)')).toHaveValue('6pm')
  expect(screen.getByRole('textbox', { name: 'Ticket number' })).toHaveValue('00340')
  expect(screen.getByRole('textbox', { name: 'Ticket series' })).toHaveValue('94B')
  expect(checkTicket).toHaveBeenCalledExactlyOnceWith(expected, expect.any(AbortSignal))
  const signal = vi.mocked(checkTicket).mock.calls[0][1]
  expect(signal.aborted).toBe(false)
  fireEvent.change(screen.getByLabelText('Draw time (IST)'), { target: { value: '8pm' } })
  expect(signal.aborted).toBe(true)
  expect(screen.getByRole('textbox', { name: 'Ticket number' })).toHaveValue('')
  await act(async () => { resolveResult({ ...expected, status: 'no_prize', prize: null }) })
  expect(screen.queryByRole('dialog', { name: 'No prize match in this draw' })).not.toBeInTheDocument()
})

it('shows a full QR result automatically for the page-selected same draw', async () => {
  vi.mocked(checkTicket).mockResolvedValueOnce({ ...ticket, status: 'no_prize', prize: null })
  view()
  const callback = await openScanner()
  act(() => callback({ getText: () => 'NL DR DEAR 8PM 60 201126 TKT NO: 35B 00220' }, null, { stop: qr.stop }))
  expect(await screen.findByRole('dialog', { name: 'No prize match in this draw' })).toHaveTextContent('35B 00220')
  expect(checkTicket).toHaveBeenCalledExactlyOnceWith(ticket, expect.any(AbortSignal))
})

it('reports offline full QR as unconfirmed without a result request', async () => {
  const offline = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  try {
    view()
    const callback = await openScanner()
    act(() => callback({ getText: () => 'NL DR DEAR 8PM 60 201126 TKT NO: 35B 00220' }, null, { stop: qr.stop }))
    expect(await screen.findByRole('dialog', { name: 'You are offline' })).toHaveTextContent('This does not mean no prize.')
    expect(checkTicket).not.toHaveBeenCalled()
  } finally { offline.mockRestore() }
})

it('ignores late camera callbacks after closing and blocks an unapplied decoded draw', async () => {
  view()
  fireEvent.click(screen.getByRole('button', { name: 'Scan QR' }))
  await waitFor(() => expect(qr.decode).toHaveBeenCalled())
  const callback = qr.decode.mock.calls[0][2]
  fireEvent.click(screen.getByRole('button', { name: 'Stop camera' }))
  act(() => callback({ getText: () => '35B00220' }, null, { stop: qr.stop }))
  expect(screen.getByRole('textbox', { name: 'Ticket number' })).toHaveValue('')
  fireEvent.click(screen.getByRole('button', { name: 'Scan QR' }))
  await waitFor(() => expect(qr.decode).toHaveBeenCalledTimes(2))
  act(() => qr.decode.mock.calls[1][2]({ getText: () => 'SK DR EMPIRE 6PM 60 201126 TKT NO: 94B 00340' }, null, { stop: qr.stop }))
  fireEvent.click(screen.getByRole('button', { name: 'Check number' }))
  expect(checkTicket).not.toHaveBeenCalled()
})

it('decodes the ticket locally while offline without making a result request', async () => {
  const offline = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  try {
    view()
    const decoded = await openScanner()
    act(() => decoded({ getText: () => '35B00220' }, null, { stop: qr.stop }))
    expect(screen.getByRole('textbox', { name: 'Ticket number' })).toHaveValue('00220')
    expect(checkTicket).not.toHaveBeenCalled()
  } finally { offline.mockRestore() }
})

it('returns to typed ticket entry when Enter number instead is selected', async () => {
  document.body.style.overflow = 'auto'
  view(); fill()
  const opener = screen.getByRole('button', { name: 'Scan QR' })
  opener.focus()
  const lateDecode = await openScanner()
  const stopTrack = vi.fn()
  const camera = screen.getByLabelText('QR camera') as HTMLVideoElement
  camera.srcObject = { getTracks: () => [{ stop: stopTrack }] } as unknown as MediaStream
  fireEvent.click(screen.getByRole('button', { name: 'Enter number instead' }))
  act(() => lateDecode({ getText: () => '31B00888' }, null, { stop: qr.stop }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByRole('textbox', { name: 'Ticket series' })).toHaveValue(ticket.series)
  expect(screen.getByRole('textbox', { name: 'Ticket number' })).toHaveValue(ticket.number)
  expect(opener).toHaveFocus()
  expect(document.body.style.overflow).toBe('auto')
  expect(stopTrack).toHaveBeenCalledOnce()
  expect(qr.stop).toHaveBeenCalled()
  expect(checkTicket).not.toHaveBeenCalled()
})

it.each([
  ['pending', 'Awaiting draw publication'],
  ['not_found', 'This ticket result is not confirmed yet'],
] as const)('shows an accessible %s result without prize or negative wording, and permits repeat search', async (status, title) => {
  vi.mocked(checkTicket).mockResolvedValueOnce({ ...ticket, status, prize: null })
  view(); fill()
  const opener = screen.getByRole('button', { name: 'Check number' })
  fireEvent.click(opener)
  const dialog = await screen.findByRole('dialog', { name: title })
  expect(dialog).toHaveTextContent('35B 00220')
  expect(dialog).toHaveTextContent('2026-11-20 · 8PM IST')
  expect(dialog).not.toHaveTextContent(/₹0|No prize match/)
  fireEvent.click(screen.getByRole('button', { name: 'Close' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(opener).toHaveFocus()
  expect(screen.getByRole('textbox', { name: 'Ticket number' })).toHaveValue('00220')
  vi.mocked(checkTicket).mockResolvedValueOnce({ ...ticket, status: 'no_prize', prize: null })
  fireEvent.click(opener)
  expect(await screen.findByRole('dialog', { name: 'No prize match in this draw' })).toBeVisible()
  expect(checkTicket).toHaveBeenCalledTimes(2)
})

it('explains offline checks in the same result dialog without calling the gateway', async () => {
  const offline = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  try {
    view(); fill()
    fireEvent.click(screen.getByRole('button', { name: 'Check number' }))
    expect(await screen.findByRole('dialog', { name: 'You are offline' })).toHaveTextContent('This does not mean no prize.')
    expect(checkTicket).not.toHaveBeenCalled()
  } finally { offline.mockRestore() }
})

it('checks a scanned exact historical draw once and shows its winning receipt in the same dialog', async () => {
  const historical = { date: '2026-11-20', slot: '6pm' as const, series: '94B', number: '00340' }
  vi.mocked(checkTicket).mockResolvedValueOnce({ ...historical, status: 'win', prize: { tier: '5th', amount: 120 } })
  render(<LotteryResults language="en" onBack={vi.fn()}/>)
  const callback = await openScanner()
  act(() => {
    callback({ getText: () => 'SK DR EMPIRE 6PM 60 201126 TKT NO: 94B 00340' }, null, { stop: qr.stop })
    callback({ getText: () => '35B00220' }, null, { stop: qr.stop })
  })
  const dialog = await screen.findByRole('dialog', { name: 'Prize match found' })
  expect(dialog).toHaveTextContent('2026-11-20 · 6PM IST')
  expect(dialog).toHaveTextContent('94B 00340')
  expect(within(dialog).getByText('Prize · 5th', { exact: true }).tagName).toBe('STRONG')
  expect(within(dialog).getByText('₹120', { exact: true })).toHaveClass('ticket-result-amount')
  expect(checkTicket).toHaveBeenCalledExactlyOnceWith(historical, expect.any(AbortSignal))
  const back = new Event('orbis-native-back', { cancelable: true })
  act(() => { expect(window.dispatchEvent(back)).toBe(false) })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it('requests non-required focus preferences, then stops the camera only after a valid QR', async () => {
  view()
  const decoded = await openScanner()
  expect(qr.decode.mock.calls[0][0]).toMatchObject({
    audio: false,
    video: { advanced: [{ focusMode: 'continuous' }, { exposureMode: 'continuous' }] },
  })
  const before = qr.stop.mock.calls.length
  act(() => decoded({ getText: () => 'unrecognized' }, null, { stop: qr.stop }))
  expect(qr.stop).toHaveBeenCalledTimes(before)
  act(() => decoded({ getText: () => '36B12345' }, null, { stop: qr.stop }))
  expect(qr.stop).toHaveBeenCalledTimes(before + 1)
  expect(screen.getByRole('textbox', { name: 'Ticket number' })).toHaveValue('12345')
  expect(checkTicket).not.toHaveBeenCalled()
})
