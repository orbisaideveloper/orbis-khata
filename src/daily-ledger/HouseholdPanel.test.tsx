import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { HouseholdPanel, type BillGroup } from './HouseholdPanel'
import { useState } from 'react'
import { post, type Entry } from './journal'
import { postHousehold } from './household'

const exportStatement = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
vi.mock('../accounting/ledger-export', () => ({ exportLedger: exportStatement }))

const date = '2026-11-30'
function fixture() {
  const anna = post({ kind: 'person', version: 1, id: crypto.randomUUID(), name: 'Anna Seller', date: '2026-10-01', note: '' })
  const bob = post({ kind: 'person', version: 1, id: crypto.randomUUID(), name: 'Bob Buyer', date: '2026-10-01', note: '' })
  const oldLoan = postHousehold({ kind: 'lend', version: 1, id: crypto.randomUUID(), personId: anna.command.id,
    wallet: 'cash', amountMinor: '2500', date: '2026-10-15', note: 'October principal' }, [anna, bob], date)
  const newLoan = postHousehold({ kind: 'lend', version: 1, id: crypto.randomUUID(), personId: anna.command.id,
    wallet: 'cash', amountMinor: '1200', date: '2026-11-20', note: 'November principal' }, [oldLoan, anna, bob], date)
  return [newLoan, oldLoan, anna, bob] satisfies Entry[]
}
function show(entries: readonly Entry[]) {
  render(<HouseholdPanel entries={entries} day={date} language="en" screen="people"
    onAction={vi.fn()} onGroup={vi.fn()}/>)
}
function openAnna(entries = fixture()) {
  show(entries)
  fireEvent.click(screen.getByRole('button', { name: /Anna Seller/ }))
}
afterEach(cleanup)

it('filters people by case-insensitive name without changing their balances', () => {
  show(fixture())
  expect(screen.getByRole('button', { name: /Anna Seller/ })).toBeVisible()
  expect(screen.getByRole('button', { name: /Bob Buyer/ })).toBeVisible()
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'aNnA' } })
  expect(screen.getByRole('button', { name: /To receive/, pressed: false })).toHaveTextContent('₹37.00')
  expect(screen.queryByRole('button', { name: /Bob Buyer/ })).not.toBeInTheDocument()
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'missing' } })
  expect(screen.queryByRole('button', { name: /Anna Seller/ })).not.toBeInTheDocument()
})

it('filters by balance direction and restores the selection after opening a person', () => {
  const entries = fixture()
  const borrow = postHousehold({ kind: 'borrow', version: 1, id: crypto.randomUUID(),
    personId: entries[3].command.id, wallet: 'cash', amountMinor: '23900000', date, note: '' }, entries, date)
  show([borrow, ...entries])
  const receive = screen.getByRole('button', { name: /To receive.*37[.]00.*People.*1/ })
  const pay = screen.getByRole('button', { name: /To pay.*2,39,000[.]00.*People.*1/ })
  fireEvent.click(receive)
  expect(screen.getByRole('button', { name: /Anna Seller.*37[.]00/ })).toBeVisible()
  expect(screen.queryByRole('button', { name: /Bob Buyer/ })).not.toBeInTheDocument()
  fireEvent.click(pay)
  expect(screen.queryByRole('button', { name: /Anna Seller/ })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /Bob Buyer.*2,39,000[.]00/ }))
  expect(screen.getByRole('heading', { name: 'Bob Buyer' })).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'People' }))
  expect(screen.getByRole('button', { name: /To pay/, pressed: true })).toHaveAttribute('aria-pressed', 'true')
})

it('shows the corrected statement without cancelled repayments or entry controls', () => {
  const entries = fixture()
  const paid = postHousehold({ kind: 'loanRepay', version: 1, id: crypto.randomUUID(),
    obligationId: entries[0].command.id, wallet: 'cash', amountMinor: '500', date: '2026-11-21', note: 'Partial' }, entries, date)
  const reversed = post({ kind: 'reversal', version: 1, id: crypto.randomUUID(),
    originalId: paid.command.id, date: '2026-11-22', note: 'Cancelled payment' }, paid)
  openAnna([reversed, paid, ...entries])
  expect(screen.queryByRole('row', { name: /Partial/ })).not.toBeInTheDocument()
  expect(screen.queryByRole('row', { name: /Cancelled payment/ })).not.toBeInTheDocument()
  expect(screen.getByRole('row', { name: /November principal.*37[.]00/ })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Add person' })).not.toBeInTheDocument()
  expect(screen.queryByText('Loan action')).not.toBeInTheDocument()
})

it('prints only the selected person’s statement', async () => {
  openAnna()
  expect(screen.getByRole('table')).not.toHaveTextContent('Bob Buyer')
  fireEvent.click(screen.getByRole('button', { name: 'Print' }))
  await waitFor(() => expect(exportStatement).toHaveBeenLastCalledWith(expect.objectContaining({ name: expect.stringContaining('Anna Seller') }), 'print'))
})

it('disables output controls for a person without entries', () => {
  show(fixture())
  fireEvent.click(screen.getByRole('button', { name: /Bob Buyer/ }))
  expect(screen.getByRole('button', { name: 'Print' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Download PDF' })).toBeDisabled()
})

it('prints only the selected bill with its payments, excluding another bill', async () => {
  const first = postHousehold({ kind: 'bill', version: 1, id: crypto.randomUUID(), note: 'Electricity A',
    date: '2026-11-01', dueDate: '2026-11-25', amountMinor: '3500', billType: 'electricity', category: 'home' }, [], date)
  const second = postHousehold({ kind: 'bill', version: 1, id: crypto.randomUUID(), note: 'Electricity B',
    date: '2026-11-02', dueDate: '2026-11-26', amountMinor: '2000', billType: 'electricity', category: 'home' }, [first], date)
  const paid = postHousehold({ kind: 'billPay', version: 1, id: crypto.randomUUID(), note: 'Partial payment',
    date: '2026-11-20', obligationId: first.command.id, wallet: 'cash', amountMinor: '1000' }, [second, first], date)
  function BillsUnderTest() {
    const [group, setGroup] = useState<BillGroup>()
    return <HouseholdPanel entries={[paid, second, first]} day={date} language="en" screen="bills"
      group={group} onAction={vi.fn()} onGroup={setGroup}/>
  }
  render(<BillsUnderTest/>)
  fireEvent.click(screen.getByRole('button', { name: 'Electricity A' }))
  const statement = document.querySelector('.daily-print-bill')
  expect(statement).not.toBeNull()
  expect(statement).toHaveTextContent('Electricity A')
  expect(statement).not.toHaveTextContent('Electricity B')
  expect(screen.getByRole('table', { name: 'Payments for this bill' })).toHaveTextContent('₹10.00')
  fireEvent.click(screen.getByRole('button', { name: 'Print this bill’s statement' }))
  await waitFor(() => expect(exportStatement).toHaveBeenLastCalledWith(expect.objectContaining({ name: expect.stringContaining('Electricity A'), rows: expect.arrayContaining([expect.arrayContaining(['₹10.00'])]) }), 'print'))
})

it('shows saved optional contact details only for the selected person', () => {
  const records = fixture()
  const anna = records.find(row => row.command.kind === 'person' && row.command.name === 'Anna Seller')!
  const person = anna.command
  if (person.kind !== 'person') throw new Error('fixture person missing')
  const withContact = records.map(row => row === anna ? post({ ...person, phone: '9876543210', address: 'Market Road' }) : row)
  show(withContact)
  expect(screen.queryByText(/Market Road/)).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /Anna Seller/ }))
  expect(screen.getByText(/9876543210/)).toBeVisible()
  expect(screen.getByText(/Market Road/)).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'People' }))
  expect(screen.queryByText(/Market Road/)).not.toBeInTheDocument()
})

it('downloads and shares the same full statement shown in print', async () => {
  openAnna()
  const statement = expect.objectContaining({
    name: 'Anna Seller', from: '2026-10-15',
    rows: expect.arrayContaining([['2026-11-20', expect.stringContaining('November principal'), '—', '₹12.00', '₹37.00']]),
  })
  fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }))
  await waitFor(() => expect(exportStatement).toHaveBeenCalledWith(statement, 'pdf'))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Share statement' })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: 'Share statement' }))
  await waitFor(() => expect(exportStatement).toHaveBeenCalledWith(statement, 'share'))
})
