import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PartyLedger } from './PartyLedger'
import type { Report, Voucher } from './model'

const exported = vi.hoisted(() => vi.fn())
vi.mock('./ledger-export', () => ({ exportLedger: exported }))
type DetailProps = { id: string; mode: string; company: string; onClose: () => void; onChanged: () => void }
vi.mock('./RecordDetail', () => ({ RecordDetail: ({ id, mode, company, onClose, onChanged }: DetailProps) =>
  <section aria-label="Voucher detail">{company} / {id} / {mode}<button onClick={onClose}>Close detail</button><button onClick={onChanged}>Changed detail</button></section> }))
vi.mock('./ExpenseRecordDetail', () => ({ ExpenseRecordDetail: ({ id, mode, company, onClose, onChanged }: DetailProps) =>
  <section aria-label="Expense detail">{company} / {id} / {mode}<button onClick={onClose}>Close detail</button><button onClick={onChanged}>Changed detail</button></section> }))

const day = '2026-10-20'
const sale: Voucher = { id: 'sale', party_id: 'customer', party_name: 'Buyer', kind: 'sale', effective_date: day,
  amount_minor: '10000', debit_account: 'receivable', credit_account: 'sales', reference: 'SALE-1', note: 'Selected sale', reversed: false }
const payment: Voucher = { ...sale, id: 'receipt', kind: 'receipt', reference: 'RECEIPT-1', note: 'Partial payment', amount_minor: '2500', debit_account: 'cash', credit_account: 'receivable' }
const cancelled: Voucher = { ...sale, id: 'cancelled', reference: 'OLD-1', note: 'Cancelled sale', reversed: true }
const reversal: Voucher = { ...sale, id: 'reversal', kind: 'reversal', reference: 'REV-1', note: '', amount_minor: '10000', debit_account: 'sales', credit_account: 'receivable', reverses_id: cancelled.id }
const data: Report = { as_of: day, balances: {}, ledger_balances: { receivable: { opening: '5000', closing: '12500' } },
  parties: [{ id: 'customer', name: 'Buyer', kind: 'customer', receivable: '12500', payable: '0' }], entries: [sale, payment, cancelled, reversal], count: 4 }
function mount(report = data, source: 'voucher' | 'expense' = 'voucher') {
  const onChanged = vi.fn()
  render(<PartyLedger data={report} language="en" company="company-fixture" from={day} to={day} name="Buyer" source={source} onChanged={onChanged}/>)
  return onChanged
}
beforeEach(() => { exported.mockReset(); exported.mockResolvedValue(undefined) })
afterEach(() => { cleanup(); vi.restoreAllMocks() })

it('exports the same selected effective ledger, opening and closing for each document action', async () => {
  vi.spyOn(window, 'open').mockReturnValue(null)
  mount()
  expect(screen.getByText('Opening balance: ₹50.00')).toBeVisible()
  const expected = {
    name: 'Buyer', from: day, to: day, headings: ['Date', 'Bill no.', 'Type', 'Description', 'Bill', 'Received/paid', 'Balance'],
    rows: [[day, 'RECEIPT-1', 'Receipt', 'Partial payment', '₹0.00', '₹25.00', '₹25.00'],
      [day, 'SALE-1', 'Sale', 'Selected sale', '₹100.00', '₹0.00', '₹125.00']],
    opening: '₹50.00', totals: ['Total', '₹100.00', '₹25.00', '₹125.00'],
    workbookTotals: ['Total', '', '', '', '₹100.00', '₹25.00', '₹125.00'],
  }
  for (const [label, kind] of [['PDF', 'pdf'], ['Excel', 'xlsx'], ['Share', 'share'], ['Print', 'print']]) {
    fireEvent.click(screen.getByRole('button', { name: label }))
    await waitFor(() => expect(exported).toHaveBeenLastCalledWith(expected, kind, null))
    await waitFor(() => expect(screen.getByRole('button', { name: label })).toBeEnabled())
  }
  expect(screen.getByRole('table')).not.toHaveTextContent('OLD-1')
  expect(screen.getByRole('table')).not.toHaveTextContent('REV-1')
})

it('does not open Share automatically when the spreadsheet viewer is unavailable', async () => {
  exported.mockResolvedValueOnce('no-viewer')
  mount()
  fireEvent.click(screen.getByRole('button', { name: 'Excel' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Install a spreadsheet app')
  expect(exported.mock.calls.map(([, kind]) => kind)).toEqual(['xlsx'])
  fireEvent.click(screen.getByRole('button', { name: 'Share' }))
  await waitFor(() => expect(exported.mock.calls.map(([, kind]) => kind)).toEqual(['xlsx', 'share']))
})

it('allows only the selected voucher to be reviewed, edited or deleted, and reports a completed change', () => {
  const changed = mount()
  const row = screen.getByRole('row', { name: /SALE-1/ })
  fireEvent.click(within(row).getByRole('button', { name: 'SALE-1' }))
  expect(screen.getByRole('region', { name: 'Voucher detail' })).toHaveTextContent('company-fixture / sale / view')
  fireEvent.click(screen.getByRole('button', { name: 'Close detail' }))
  fireEvent.click(within(row).getByRole('button', { name: 'Edit: SALE-1' }))
  expect(screen.getByRole('region', { name: 'Voucher detail' })).toHaveTextContent('company-fixture / sale / edit')
  fireEvent.click(screen.getByRole('button', { name: 'Close detail' }))
  fireEvent.click(within(row).getByRole('button', { name: 'Delete: SALE-1' }))
  expect(screen.getByRole('region', { name: 'Voucher detail' })).toHaveTextContent('company-fixture / sale / delete')
  fireEvent.click(screen.getByRole('button', { name: 'Changed detail' }))
  expect(changed).toHaveBeenCalledOnce()
  expect(screen.queryByRole('region', { name: 'Voucher detail' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByText('Ledger settings'))
  fireEvent.click(screen.getByRole('checkbox', { name: 'Description' }))
  expect(row).not.toHaveTextContent('Selected sale')
})

it('keeps an expense ledger in its correct source scope and allows retry after an export failure', async () => {
  const expense: Voucher = { ...sale, id: 'expense', kind: 'purchase', reference: 'EXP-1', debit_account: 'expenses', credit_account: 'payable' }
  const changed = mount({ ...data, entries: [expense], count: 1 }, 'expense')
  expect(screen.getByRole('row', { name: /EXP-1/ })).toHaveTextContent('Expense')
  fireEvent.click(screen.getByRole('button', { name: 'EXP-1' }))
  expect(screen.getByRole('region', { name: 'Expense detail' })).toHaveTextContent('company-fixture / expense / view')
  fireEvent.click(screen.getByRole('button', { name: 'Close detail' }))
  fireEvent.click(screen.getByRole('button', { name: 'Edit: EXP-1' }))
  fireEvent.click(screen.getByRole('button', { name: 'Changed detail' }))
  expect(changed).toHaveBeenCalledOnce()
  exported.mockRejectedValueOnce(new Error('print failed'))
  fireEvent.click(screen.getByRole('button', { name: 'Print' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not prepare download. Retry.')
  fireEvent.click(screen.getByRole('button', { name: 'Print' }))
  await waitFor(() => expect(exported).toHaveBeenCalledTimes(2))
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
})

it('R7 shows the correction only in its history disclosure and toggles descriptions without posting',()=>{
 const changed=mount()
 const settings=screen.getByText('Ledger settings',{selector:'summary'})
 const correction=screen.getByText('Correction history',{selector:'summary'})
 expect(correction.closest('details')).not.toHaveAttribute('open')
 fireEvent.click(correction)
 expect(correction.closest('details')).toHaveAttribute('open')
 expect(correction.closest('details')).toHaveTextContent('REV-1')
 expect(screen.getByRole('table')).not.toHaveTextContent('REV-1')
 fireEvent.click(settings)
 expect(settings.closest('details')).toHaveAttribute('open')
 const box=within(settings.closest('details')!).getByRole('checkbox')
 const checked=(box as HTMLInputElement).checked
 fireEvent.click(box)
 expect((box as HTMLInputElement).checked).toBe(!checked)
 expect(screen.getByRole('table')).toHaveTextContent('₹125.00')
 expect(changed).not.toHaveBeenCalled()
})
