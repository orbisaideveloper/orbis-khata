import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { LotteryStatementHome } from './LotteryStatementHome'
import { RecentLotteryStatement } from './RecentLotteryStatement'
import type { PartyStatement } from './statement'
import { reservePdfWindow } from '../native/open-document'
import { exportLedger } from '../accounting/ledger-export'

vi.mock('../native/open-document', () => ({ reservePdfWindow: vi.fn(() => null) }))
vi.mock('../accounting/ledger-export', () => ({ exportLedger: vi.fn(async () => 'downloaded') }))

const sale: PartyStatement['rows'][number] = {
  id: 'sale', kind: 'POSTED', date: '2026-12-15', reference: 'SALE', quantity: '100', returned: '40',
  netQuantity: '60', rate: '166', gross: '10000', commission: '1000', tds: '20',
  business: '9020', money: '0', balance: '9020',
}
const payment: PartyStatement['rows'][number] = {
  id: 'payment', kind: 'payment', date: '2026-12-16', reference: 'PAYMENT', business: '0',
  money: '4000', balance: '5020',
  split: { cashPaise: '1000', bankPaise: '1000', pwtPaise: '1000', upiPaise: '1000', chequePaise: '0' },
}
const statement: PartyStatement = {
  party: 'সেলার', source: 'মহাজন', sourceRole: 'Stockist', direction: 'pay',
  from: sale.date, to: payment.date, opening: '0', balance: '5020', rows: [sale, payment], total: 2, next: null,
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
  vi.mocked(exportLedger).mockReset()
})

it('renders compact Bengali digits, exact bill details, and only actual nonzero payment methods', () => {
  const show = vi.fn(function (this: HTMLDialogElement) { this.setAttribute('open', '') })
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: show })
  render(<RecentLotteryStatement statement={statement} language="bn"/>)
  const tables = screen.getAllByRole('table')
  expect(within(tables[0]).getAllByRole('columnheader')).toHaveLength(5)
  expect(within(tables[1]).getAllByRole('columnheader')).toHaveLength(15)
  fireEvent.click(within(tables[0]).getByRole('button', { name: '১৫/১২/২৬' }))
  expect(show).toHaveBeenCalledTimes(1)
  const dialog = screen.getByRole('dialog')
  expect(within(dialog).getByText('₹০.২')).toBeVisible()
  fireEvent.click(within(tables[0]).getByRole('button', { name: '১৬/১২/২৬' }))
  for (const name of ['Cash', 'Bank', 'PWD', 'UPI']) expect(within(dialog).getByText(name)).toBeVisible()
  expect(within(dialog).queryByText('Cheque')).not.toBeInTheDocument()
  expect(within(dialog).getByText('₹৫০.২')).toBeVisible()
})

it('exports genuine 15-column landscape data and preserves separately recorded UPI', async () => {
  vi.mocked(exportLedger).mockResolvedValueOnce('downloaded')
  render(<RecentLotteryStatement statement={statement} language="bn"/>)
  fireEvent.click(screen.getByRole('button', { name: 'PDF সংরক্ষণ করুন' }))
  await waitFor(() => expect(exportLedger).toHaveBeenCalledOnce())
  const [document, type] = vi.mocked(exportLedger).mock.calls[0]
  expect(type).toBe('pdf')
  expect(document).toMatchObject({ landscape: true, numberedA4: true })
  expect(document.headings).toHaveLength(15)
  expect(document.rows[1].slice(-5)).toEqual(['₹১০', '₹১০', '₹১০', '₹৪০', '₹৫০.২'])
  expect(document.totals.join(' ')).toContain('UPI ₹১০')
})

it('reports missing native viewer or PDF failure and releases the reserved window', async () => {
  const close = vi.fn()
  vi.mocked(reservePdfWindow).mockReturnValueOnce({ close } as unknown as Window)
  vi.mocked(exportLedger).mockRejectedValueOnce(new Error('test PDF failure')).mockResolvedValueOnce('no-viewer')
  render(<RecentLotteryStatement statement={statement} language="en"/>)
  fireEvent.click(screen.getByRole('button', { name: 'Save PDF' }))
  await screen.findByRole('alert')
  expect(close).toHaveBeenCalledOnce()
  fireEvent.click(screen.getByRole('button', { name: 'Save PDF' }))
  await waitFor(() => expect(exportLedger).toHaveBeenCalledTimes(2))
  expect(screen.getByRole('alert')).toHaveTextContent('PDF could not be opened.')
})

it('switches between received statements and the honest Sent empty state', () => {
  render(<LotteryStatementHome language="en" incoming={{links:[], language:'en', outgoing:false, busy:false, showEmpty:true, onOpen:vi.fn(), onCommand:vi.fn(), onRemove:vi.fn()}}/>)
  expect(screen.getByText('No statements yet.')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Sent by me' }))
  expect(screen.queryByText('No statements yet.')).not.toBeInTheDocument()
  expect(screen.getByText(/No outgoing Lottery statements/)).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Sent to me' }))
  expect(screen.getByText('No statements yet.')).toBeVisible()
})

it.each([
  ['bn', 'bn-IN', 'PDF সংরক্ষণ করুন'],
  ['hi', 'hi-IN', 'PDF सहेजें'],
  ['en', 'en-IN', 'Save PDF'],
] as const)('uses the same regional PDF timestamp for %s', async (language, locale, button) => {
  const date = vi.spyOn(Date.prototype, 'toLocaleString').mockReturnValue('fixed timestamp')
  vi.mocked(exportLedger).mockResolvedValueOnce('downloaded')
  render(<RecentLotteryStatement statement={statement} language={language}/>)
  fireEvent.click(screen.getByRole('button', { name: button }))
  await waitFor(() => expect(exportLedger).toHaveBeenCalledOnce())
  expect(date).toHaveBeenCalledWith(locale, { timeZone: 'Asia/Kolkata' })
  expect(vi.mocked(exportLedger).mock.calls[0][0].exportNote).toContain('fixed timestamp IST')
})

it.each(['opened','downloaded'] as const)('returns to the list only when PDF result is %s and a viewer opened', async result => {
  const onPdfOpened=vi.fn()
  vi.mocked(exportLedger).mockResolvedValueOnce(result)
  render(<RecentLotteryStatement statement={statement} language="en" onPdfOpened={onPdfOpened}/>)
  fireEvent.click(screen.getByRole('button',{name:'Save PDF'}))
  await waitFor(()=>expect(exportLedger).toHaveBeenCalledOnce())
  expect(onPdfOpened).toHaveBeenCalledTimes(result==='opened'?1:0)
})
