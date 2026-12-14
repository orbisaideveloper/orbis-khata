import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { BillReviewNotice } from './BillReviewNotice'
import { billReviewIssues } from './bill-review'
import { post, type Command } from './journal'
import { effectiveLedgerEntries } from './ledger-rows'

afterEach(cleanup)
const date = '2026-12-12'
const head = { version: 1, date, note: '' } as const
const bill = post({ ...head, id: 'a', kind: 'bill', amountMinor: '95000', dueDate: date,
  billType: 'electricity', category: 'monthlyBillBudget' })
const payment: Command = { ...head, id: 'b', kind: 'billPay', obligationId: 'a', wallet: 'bank', amountMinor: '10000' }
const paid = post(payment, bill)
const wrong = { ...paid, postings: paid.postings.map(row => ({ ...row, delta: row.delta.replace('10000', '9000') })) }

it('does not flag a valid partial payment, future payment, or reversed payment', () => {
  expect(billReviewIssues([paid, bill], date)).toEqual([])
  expect(billReviewIssues([wrong, bill], '2026-12-11')).toEqual([])
  const reversed = post({ ...head, id: 'c', kind: 'reversal', originalId: 'b' }, paid)
  expect(billReviewIssues(effectiveLedgerEntries([reversed, wrong, bill]), date)).toEqual([])
})

it('distinguishes verified posting drift from a missing or wrong bill link', () => {
  expect(billReviewIssues([wrong, bill], date)).toEqual([
    { id: 'b', date, billType: 'electricity', kind: 'billReviewAmount' },
  ])
  expect(billReviewIssues([paid], date)).toEqual([
    { id: 'b', date, billType: undefined, kind: 'billReviewLink' },
  ])
  const otherWallet = { ...paid, postings: paid.postings.map(row => row.account === 'bank' ? { ...row, account: 'cash' as const } : row) }
  expect(billReviewIssues([otherWallet, bill], date)[0]?.kind).toBe('billReviewAmount')
})

it('validates recurring bill links without inventing a replacement record', () => {
  const series = post({ ...head, id: 's', kind: 'billSeries', amountMinor: '95000',
    dueDate: date, billType: 'internet', category: 'monthlyBillBudget' })
  const occurrence = post({ ...head, id: 'o', kind: 'billOccurrence', seriesId: 's' })
  const settled = post({ ...payment, obligationId: 'o' }, occurrence)
  expect(billReviewIssues([settled, occurrence, series], date)).toEqual([])
  expect(billReviewIssues([settled, occurrence], date)[0]?.kind).toBe('billReviewLink')
})

it('renders nothing on matching data and explains a protected mismatch in the active language', () => {
  const view = render(<BillReviewNotice issues={[]} language="en"/>)
  expect(view.container).toBeEmptyDOMElement()
  const issues = billReviewIssues([wrong, bill], date)
  view.rerender(<BillReviewNotice issues={issues} language="en"/>)
  fireEvent.click(screen.getByText(/Bill discrepancies/))
  expect(screen.getByText(/does not match the ledger posting/)).toBeInTheDocument()
  view.rerender(<BillReviewNotice issues={issues} language="bn"/>)
  expect(screen.getByText(/খাতায় লেখা অঙ্ক মিলছে না/)).toBeInTheDocument()
  view.rerender(<BillReviewNotice issues={issues} language="hi"/>)
  expect(screen.getByText(/खाते में दर्ज रकम से नहीं मिलती/)).toBeInTheDocument()
  expect(screen.queryByRole('button')).toBeNull()
})
