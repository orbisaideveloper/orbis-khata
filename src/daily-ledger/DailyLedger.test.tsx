import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { readNativeCategoryMaster, readNativeDailyLedger, saveNativeDailyLedger, saveNativePartyCorrection, saveNativePersonOpening, saveNativeCategorizedLedger, readNativeCategoryAssignments } from '../native-local/runtime'
import { resolveKhataView } from '../navigation-policy'
import DailyLedger from './AndroidDailyLedger'
import Ledger from './DailyLedger'
import type { DailyLedgerShellProps } from './DailyLedgerShell'
import type { CategoryRecord } from './category-master'
import type { LedgerStore } from './ledger-store'
import { displayAmount } from './copy'
import { post, type Entry } from './journal'
import { postHousehold } from './household'
import { budgets } from './budget'
import { shareFile } from '../native/share-file'
import { today } from '../accounting/model'

vi.mock('../native-local/runtime', () => ({
  readNativeCategoryMaster: vi.fn(), saveNativeCategoryMaster: vi.fn(), saveNativeCategorizedLedger: vi.fn(), readNativeCategoryAssignments: vi.fn(),
  readNativeDailyLedger: vi.fn(), saveNativeDailyLedger: vi.fn(), saveNativePartyCorrection: vi.fn(), saveNativePersonOpening: vi.fn(),
}))
vi.mock('../native/share-file', async importOriginal => ({ ...await importOriginal<typeof import('../native/share-file')>(), shareFile: vi.fn() }))
const owner = '11111111-1111-7111-8111-111111111111'
afterEach(() => { cleanup(); vi.resetAllMocks() })
beforeEach(() => { vi.mocked(readNativeCategoryMaster).mockResolvedValue([]); vi.mocked(readNativeCategoryAssignments).mockResolvedValue([]) })

async function openAddPersonForm() {
  const navigation = await screen.findByRole('navigation', { name: 'Daily Ledger navigation' })
  fireEvent.click(within(navigation).getByRole('button', { name: 'People' }))
  fireEvent.click(screen.getByRole('button', { name: 'Add person' }))
}

it('requires a signed-in owner and a locally enabled Android feature', () => {
  expect(resolveKhataView('daily', false, true, true, true)).toBe('workspace')
  expect(resolveKhataView('daily', true, false, false)).toBe('workspace')
  expect(resolveKhataView('daily', true, false, false, true)).toBe('daily')
})

it('shows a verified bill mismatch across journal pages without writing', async () => {
  const entry = {
    command: { version: 1, id: crypto.randomUUID(), kind: 'billPay', date: today(),
      obligationId: crypto.randomUUID(), note: '', wallet: 'cash', amountMinor: '1250' },
    postings: [],
  } satisfies Entry
  vi.mocked(readNativeDailyLedger).mockResolvedValue([entry])
  render(<DailyLedger owner={owner} language="en"/>)
  fireEvent.click(await screen.findByText(/Bill discrepancies/))
  expect(screen.getByText(/linked to this payment could not be verified/)).toBeInTheDocument()
  const navigation = screen.getByRole('navigation', { name: 'Daily Ledger navigation' })
  for (const name of ['Budget', 'Reports', 'Bills']) {
    fireEvent.click(within(navigation).getByRole('button', { name }))
    expect(screen.getByText(/Bill discrepancies/)).toBeInTheDocument()
  }
  expect(saveNativeDailyLedger).not.toHaveBeenCalled()
  expect(saveNativePartyCorrection).not.toHaveBeenCalled()
})

it('sorts saved custom categories by the selected language', async () => {
  const entries = ['Zebra', 'Åland', 'Zebra'].map(categoryLabel => post({
    version: 1, id: crypto.randomUUID(), date: today(), note: '',
    kind: 'income', wallet: 'cash', amountMinor: '100', categoryLabel,
  }))
  vi.mocked(readNativeDailyLedger).mockResolvedValue(entries)
  render(<DailyLedger owner={owner} language="en"/>)

  fireEvent.click(await screen.findByRole('button', { name: 'Money paid' }))
  const options = within(screen.getByRole('combobox', { name: 'Custom category' })).getAllByRole('option')
  expect(options.map(option => option.textContent)).toEqual(['No category', 'Åland', 'Zebra'])
})

it('saves a localized amount and retains the draft while changing languages', async () => {
  vi.mocked(readNativeDailyLedger).mockResolvedValue([])
  vi.mocked(saveNativeDailyLedger).mockImplementation(async (_owner, input) => post(input))
  const view = render(<DailyLedger owner={owner} language="bn"/>)
  fireEvent.click(await screen.findByRole('button', { name: 'টাকা পেলাম' }))
  expect(screen.getByRole('heading', { name: 'টাকা পেলাম' })).toHaveFocus()
  fireEvent.change(screen.getByLabelText('টাকার পরিমাণ'), { target: { value: '১২০.১৫' } })
  view.rerender(<DailyLedger owner={owner} language="hi"/>)
  expect(screen.getByLabelText('राशि')).toHaveValue('১২০.১৫')
  fireEvent.click(screen.getByRole('button', { name: 'सहेजें' }))
  expect(await screen.findByText('इस फ़ोन पर सहेजा गया')).toBeVisible()
  expect(saveNativeDailyLedger).toHaveBeenCalledWith(owner, expect.objectContaining({ amountMinor: '12015', kind: 'income' }))
  expect(displayAmount(12015n, 'en')).toBe('₹120.15')
  expect(displayAmount(12015n, 'bn')).toBe('₹১২০.১৫')
  expect(displayAmount(12015n, 'bn', 'document')).toBe('₹120.15')
  expect(displayAmount(12015n, 'hi')).toBe('₹120.15')
})

it('locks the command on uncertain save and retries the same operation', async () => {
  vi.mocked(readNativeDailyLedger).mockResolvedValue([])
  vi.mocked(saveNativeDailyLedger).mockRejectedValueOnce(new Error('uncertain'))
    .mockImplementation(async (_owner, input) => post(input))
  render(<DailyLedger owner={owner} language="en"/>)
  fireEvent.click(await screen.findByRole('button', { name: 'Money paid' }))
  fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '5' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Save could not be confirmed')
  expect(screen.getByLabelText('Amount')).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByText('Saved on this phone')).toBeVisible()
  const calls = vi.mocked(saveNativeDailyLedger).mock.calls
  expect(calls).toHaveLength(2)
  expect(calls[0]).toEqual(calls[1])
})

it('discards a prior owner result when the signed-in view is replaced', async () => {
  const old = post({ version: 1, id: crypto.randomUUID(), kind: 'income', amountMinor: '100', wallet: 'cash',
    date: '2026-11-01', note: 'Previous owner note' })
  let finish: (entries: typeof old[]) => void = () => {}
  vi.mocked(readNativeDailyLedger).mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    .mockResolvedValueOnce([])
  const view = render(<DailyLedger key="a" owner={owner} language="en"/>)
  view.rerender(<DailyLedger key="b" owner={crypto.randomUUID()} language="en"/>)
  await screen.findByText('No transactions found.')
  await act(async () => { finish([old]) })
  expect(screen.queryByText('Previous owner note')).not.toBeInTheDocument()
})

async function openEditableBudget(entries: Entry[]) {
  vi.mocked(readNativeDailyLedger).mockResolvedValue(entries)
  vi.mocked(saveNativeDailyLedger).mockImplementation(async (_owner, input) => post(input))
  render(<DailyLedger owner={owner} language="en"/>)
  const nav = await screen.findByRole('navigation', { name: 'Daily Ledger navigation' })
  fireEvent.click(within(nav).getByRole('button', { name: 'Budget' }))
}

it('saves a budget without showing it as a transaction', async () => {
  await openEditableBudget([])
  fireEvent.click(screen.getByRole('button', { name: /^Food$/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Set budget · Food' }))
  fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '500' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByText('Saved on this phone')).toBeVisible()
  expect(saveNativeDailyLedger).toHaveBeenCalledWith(owner, expect.objectContaining({ kind: 'budget', category: 'food', amountMinor: '50000' }))
  fireEvent.click(within(screen.getByRole('navigation')).getByRole('button', { name: 'Reports' }))
  fireEvent.click(screen.getByRole('button', { name: 'All transactions' }))
  expect(screen.getByText('No transactions found.')).toBeVisible()
})

it('records opening balance without increasing income and shares a redacted exact monthly report', async () => {
  vi.mocked(readNativeDailyLedger).mockResolvedValue([])
  vi.mocked(saveNativeDailyLedger).mockImplementation(async (_owner, input) => post(input))
  vi.mocked(shareFile).mockRejectedValueOnce(new Error('unavailable')).mockRejectedValueOnce({ name: 'AbortError' })
    .mockResolvedValueOnce(undefined)
  render(<DailyLedger owner={owner} language="en"/>)
  const panel = (await screen.findByText('Opening balance')).closest('details')!
  expect(panel).not.toHaveAttribute('open')
  fireEvent.click(within(panel).getByText('Opening balance',{selector:'summary'}))
  expect(panel).toHaveAttribute('open')
  fireEvent.click(within(panel).getByRole('button', { name: 'Bank' }))
  fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '483.09' } })
  fireEvent.change(screen.getByLabelText('Enter the source of the opening balance'), { target: { value: '  ' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Enter the source')
  fireEvent.change(screen.getByLabelText('Enter the source of the opening balance'), { target: { value: '=PRIVATE()' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByText('Saved on this phone')).toBeVisible()
  expect(screen.getByText('Income this month').nextElementSibling).toHaveTextContent('₹0.00')
  expect(screen.getByText('₹483.09', { selector: '.daily-balance' })).toBeVisible()
  fireEvent.click(within(screen.getByRole('navigation')).getByRole('button', { name: 'Reports' }))
  const reportPanel = screen.getByText('This month’s ledger report').closest('section')!
  const share = within(reportPanel).getByRole('button', { name: 'Share CSV report' })
  fireEvent.click(share)
  expect(await within(reportPanel).findByRole('alert')).toHaveTextContent('Could not share')
  fireEvent.click(share)
  await vi.waitFor(() => expect(share).toBeEnabled())
  expect(within(reportPanel).queryByRole('alert')).toBeNull()
  fireEvent.click(share)
  await vi.waitFor(() => expect(share).toBeEnabled())
  const file = vi.mocked(shareFile).mock.calls[2][0]
  expect(file.name).toBe('daily-ledger-' + today().slice(0, 7) + '.csv')
  const content = await new Promise(resolve => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.readAsText(file)
  })
  expect(content).toBe('date,cash_change_paise,bank_change_paise,income_paise,expense_paise\r\n' + today() + ',0,48309,0,0\r\n')
})

it('distinguishes due today and overdue balances from a paid bill without making a payment', async () => {
  vi.setSystemTime(new Date('2027-03-15T12:00:00Z'))
  const current = today()
  const bill = (day: string) => post({ version: 1, id: crypto.randomUUID(), kind: 'bill',
    billType: 'gas', category: 'home', date: '2027-03-01', note: '', dueDate: day, amountMinor: '725' })
  const overdue = bill('2027-03-14')
  const due = bill(current)
  const settled = bill('2027-03-13')
  const paid = post({ version: 1, id: crypto.randomUUID(), kind: 'billPay', date: '2027-03-13',
    note: '', obligationId: settled.command.id, wallet: 'cash', amountMinor: '725' }, settled)
  vi.mocked(readNativeDailyLedger).mockResolvedValue([paid, overdue, due, settled])
  try {
    render(<DailyLedger owner={owner} language="en"/>)
    fireEvent.click(await screen.findByRole('button', { name: /^Bills$/ }))
    fireEvent.click(screen.getByRole('button', { name: /^Gas & water/ }))
    const panel = screen.getByRole('heading', { name: 'Household bills' }).closest('section')!
    expect(within(panel).getByText('Overdue')).toBeVisible()
    expect(within(panel).getByText('Due today')).toBeVisible()
    expect(within(panel).getByText('Paid · Outstanding · ₹0.00')).toBeVisible()
    expect(saveNativeDailyLedger).not.toHaveBeenCalled()
  } finally { vi.useRealTimers() }
})


async function openBillPayment(entries: Entry[], day = today()) {
  vi.mocked(readNativeDailyLedger).mockResolvedValue(entries)
  vi.mocked(saveNativeDailyLedger).mockImplementation(async (_owner, input) => {
    const entry = postHousehold(input, entries, day)
    entries.unshift(entry)
    return entry
  })
  render(<DailyLedger owner={owner} language="en"/>)
  fireEvent.click(await screen.findByRole('button', { name: 'Money paid' }))
  fireEvent.change(screen.getByLabelText('Payment category'), { target: { value: 'bills' } })
}

it('posts a partial electricity payment once and shows half of the bill paid', async () => {
  const day = today()
  const bill = post({ version: 1, id: crypto.randomUUID(), date: day, dueDate: day,
    kind: 'bill', billType: 'electricity', category: 'home', note: 'Home meter', amountMinor: '1000000' })
  const entries: Entry[] = [bill]
  await openBillPayment(entries, day)
  fireEvent.change(screen.getByLabelText('Bill type'), { target: { value: 'electricity' } })
  fireEvent.change(screen.getByLabelText('Choose a bill'), { target: { value: bill.command.id } })
  fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '5000' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await screen.findByText('Saved on this phone')
  fireEvent.click(screen.getByRole('button', { name: /^Bills$/ }))
  const billRow = screen.getByRole('button', { name: 'Electricity' })
  expect(within(billRow).getByText('₹5,000.00')).toBeVisible()
  expect(within(billRow).getByLabelText('Electricity · Paid')).toHaveAttribute('value', '500000')
  expect(within(screen.getByRole('button', { name: 'Internet' })).queryByRole('progressbar')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Home meter' })).toBeVisible()
  fireEvent.click(billRow)
  const progress = screen.getByLabelText(/Electricity · Paid/i)
  expect(progress).toHaveAttribute('value', '500000')
  expect(progress).toHaveAttribute('max', '1000000')
  expect(vi.mocked(saveNativeDailyLedger)).toHaveBeenCalledOnce()
  expect(budgets(entries, day).find(row => row.category === 'home')?.actual).toBe(500000n)
})

it('selects a specific mobile recharge and requires confirmation before recording it', async () => {
  const day = today()
  const bills = ['Home •••• 1234', 'Maa •••• 6789'].map(note =>
    post({ version: 1, id: crypto.randomUUID(), date: day, dueDate: day, kind: 'bill',
      billType: 'mobileRecharge', category: 'home', note, amountMinor: '29900' }))
  vi.mocked(readNativeDailyLedger).mockResolvedValue(bills)
  vi.mocked(saveNativeDailyLedger).mockImplementation(async (_owner, input) => postHousehold(input, bills, day))
  render(<DailyLedger owner={owner} language="en"/>)
  fireEvent.click(await screen.findByRole('button', { name: 'Money paid' }))
  fireEvent.change(screen.getByLabelText('Payment category'), { target: { value: 'bills' } })
  fireEvent.change(screen.getByLabelText('Bill type'), { target: { value: 'mobileRecharge' } })
  expect(within(screen.getByLabelText('Choose a bill')).getAllByRole('option')).toHaveLength(3)
  fireEvent.change(screen.getByLabelText('Choose a bill'), { target: { value: bills[1].command.id } })
  expect(vi.mocked(saveNativeDailyLedger)).not.toHaveBeenCalled()
  expect(screen.queryByLabelText('Amount', { exact: true })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Record recharge payment' }))
  await screen.findByText('Saved on this phone')
  expect(saveNativeDailyLedger).toHaveBeenCalledExactlyOnceWith(owner, expect.objectContaining({
    kind: 'billPay', obligationId: bills[1].command.id, amountMinor: '29900',
  }))
})

it('opens a budget card with its saved custom categories and the exact amounts spent', async () => {
  const entry = post({
    version: 1, id: crypto.randomUUID(), date: today(), note: '',
    kind: 'expense', wallet: 'cash', amountMinor: '7250', category: 'food', categoryLabel: 'Groceries',
  })
  vi.mocked(readNativeDailyLedger).mockResolvedValue([entry])
  render(<DailyLedger owner={owner} language="en"/>)
  const nav = await screen.findByRole('navigation', { name: 'Daily Ledger navigation' })
  fireEvent.click(within(nav).getByRole('button', { name: 'Budget' }))
  fireEvent.click(screen.getByRole('button', { name: 'Food' }))
  const details = screen.getByRole('dialog', { name: 'Food' })
  expect(within(details).getAllByText('Groceries')[0]).toBeVisible()
  expect(within(details).getAllByText('₹72.50', { exact: true })).toHaveLength(2)
  fireEvent.click(within(details).getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})


it('keeps each month’s spending and historical budget while inheriting the latest limit', () => {
  const base = { version: 1 as const, note: '' }
  const janPlan = post({ ...base, id: crypto.randomUUID(), kind: 'budget', date: '2026-01-01', category: 'food', amountMinor: '1000000' })
  const janSpend = post({ ...base, id: crypto.randomUUID(), kind: 'expense', date: '2026-01-20', wallet: 'cash', category: 'food', amountMinor: '300000' })
  const febPlan = post({ ...base, id: crypto.randomUUID(), kind: 'budget', date: '2026-02-01', category: 'food', amountMinor: '100000000' })
  expect(budgets([janSpend, janPlan], '2026-02-01')[0]).toMatchObject({ limit: 1000000n, actual: 0n, remaining: 1000000n })
  expect(budgets([febPlan, janSpend, janPlan], '2026-02-28')[0]).toMatchObject({ limit: 100000000n, actual: 0n })
  expect(budgets([febPlan, janSpend, janPlan], '2026-01-31')[0]).toMatchObject({ limit: 1000000n, actual: 300000n, remaining: 700000n })
})

it('adds a budget-only category, then includes its linked expense exactly once in the year', async () => {
  const date = today()
  const month = date.slice(0, 7)
  const out = post({ version: 1, id: crypto.randomUUID(), date, note: 'Bank instalment',
    kind: 'expense', wallet: 'cash', category: 'other', categoryLabel: 'EMI', amountMinor: '30000' })
  await openEditableBudget([out])
  fireEvent.click(screen.getByRole('button', { name: 'Add category' }))
  fireEvent.change(screen.getByLabelText('Category name'), { target: { value: 'EMI' } })
  fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '500' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  const row = await screen.findByRole('button', { name: 'EMI' })
  expect(row).toHaveTextContent('₹300.00 / ₹500.00')
  expect(screen.getByRole('button', { name: 'Other' })).toHaveTextContent('₹0.00 / ₹0.00')
  fireEvent.click(screen.getByRole('button', { name: 'Year' }))
  const planned = 500 * (13 - Number(month.slice(5)))
  expect(screen.getByRole('button', { name: 'EMI' })).toHaveTextContent('₹300.00 / ' + displayAmount(BigInt(planned) * 100n, 'en'))
  expect(screen.queryByRole('button', { name: 'Add category' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'EMI' }))
  const details = screen.getByRole('dialog', { name: 'EMI' })
  const monthName = new Intl.DateTimeFormat('en-IN', { month: 'long', timeZone: 'UTC' }).format(new Date(date))
  fireEvent.click(within(details).getByRole('button', { name: monthName }))
  expect(within(details).getByText(/Bank instalment/)).toBeVisible()
})

it('keeps the receiving draft when adding a person and records borrowing as a loan', async () => {
  const entries: Entry[] = []
  vi.mocked(readNativeDailyLedger).mockResolvedValue(entries)
  vi.mocked(saveNativeDailyLedger).mockImplementation(async (_owner, command) => {
    const entry = postHousehold(command, entries, today())
    entries.push(entry)
    return entry
  })
  render(<DailyLedger owner={owner} language="en"/>)
  fireEvent.click(await screen.findByRole('button', { name: 'Money received' }))
  fireEvent.change(screen.getByLabelText('Payment category'), { target: { value: 'loans' } })
  fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '40' } })
  fireEvent.click(screen.getByRole('button', { name: 'Add person' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Add person' }))
  fireEvent.change(dialog.getByRole('textbox', { name: /name/i }), { target: { value: 'Sample person' } })
  fireEvent.click(dialog.getByRole('button', { name: 'Save' }))
  await screen.findByRole('option', { name: 'Sample person' })
  expect(screen.getByLabelText('Amount')).toHaveValue('40')
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByText('Saved on this phone')).toBeVisible()
  expect(entries.map(({ command }) => command.kind)).toEqual(['person', 'borrow'])
  expect(entries[1]?.command).toMatchObject({ personId: entries[0]?.command.id, amountMinor: '4000' })
})

it.each([
  ['Money received', 'lend', 'Borrowed', 'Repayment received'],
  ['Money paid', 'borrow', 'Lent', 'Repayment paid'],
] as const)('settles an outstanding loan through %s', async (button, kind, newAction, repayAction) => {
  const day = today()
  const person = post({ version: 1, id: crypto.randomUUID(), date: day, note: '', kind: 'person', name: 'Asha' })
  const loan = post({ version: 1, id: crypto.randomUUID(), date: day, note: '', kind, personId: person.command.id,
    wallet: 'cash', amountMinor: '400000' })
  const entries = [loan, person]
  vi.mocked(readNativeDailyLedger).mockResolvedValue(entries)
  vi.mocked(saveNativeDailyLedger).mockImplementation(async (_owner, input) => postHousehold(input, entries, day))
  render(<DailyLedger owner={owner} language="en"/>)

  fireEvent.click(await screen.findByRole('button', { name: button }))
  fireEvent.change(screen.getByLabelText('Payment category'), { target: { value: 'loans' } })
  fireEvent.change(screen.getByLabelText('Person’s name'), { target: { value: person.command.id } })
  const action = screen.getByLabelText('Loan action')
  expect(within(action).getByRole('option', { name: newAction })).toBeVisible()
  expect(within(action).getByRole('option', { name: repayAction })).toBeVisible()
  fireEvent.change(action, { target: { value: 'repay' } })
  fireEvent.change(screen.getByLabelText('Outstanding'), { target: { value: loan.command.id } })
  fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '1000' } })
  fireEvent.change(screen.getByLabelText('Account'), { target: { value: 'bank' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))

  expect(await screen.findByText('Saved on this phone')).toBeVisible()
  expect(saveNativeDailyLedger).toHaveBeenCalledExactlyOnceWith(owner,
    expect.objectContaining({ kind: 'loanRepay', obligationId: loan.command.id, amountMinor: '100000', wallet: 'bank' }))
})

it('returns to the same payment after dismissing or creating a bill', async () => {
  const entries: Entry[] = []
  await openBillPayment(entries)
  fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '25' } })
  const record = screen.getByRole('button', { name: 'Record bill' })
  fireEvent.click(record)
  const back = new Event('orbis-daily-back', { cancelable: true })
  act(() => { window.dispatchEvent(back) })
  expect(back.defaultPrevented).toBe(true)
  const cancel = new Event('cancel', { cancelable: true })
  act(() => {
    screen.getByRole('dialog', { name: 'Record bill' }).dispatchEvent(cancel)
    window.dispatchEvent(new CustomEvent('orbis-daily-navigate', { detail: 'home' }))
  })
  expect(cancel.defaultPrevented).toBe(true)
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Record bill' })).getByRole('button', { name: 'Cancel' }))

  fireEvent.click(record)
  const billDialog = screen.getByRole('dialog', { name: 'Record bill' })
  const form = within(billDialog)
  const futureDue = `${Number(today().slice(0,4))+1}-01-03`
  fireEvent.change(form.getByLabelText('Amount'), { target: { value: '50' } })
  fireEvent.change(form.getByLabelText('Bill type'), { target: { value: 'electricity' } })
  fireEvent.change(billDialog.querySelector('[name="category"]')!, { target: { value: 'monthlyBillBudget' } })
  fireEvent.change(billDialog.querySelector('[name="dueDate"]')!, { target: { value: futureDue } })
  fireEvent.click(form.getByRole('button', { name: 'Save' }))
  await screen.findByText(/Outstanding · ₹50.00/)
  expect(screen.getByLabelText('Amount')).toHaveValue('25')
  expect(screen.getByLabelText('Choose a bill')).toHaveValue(entries[0]?.command.id)
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByText('Saved on this phone')).toBeVisible()
  expect(entries.map(({ command }) => command.kind)).toEqual(['billPay', 'bill'])
  expect(entries[1]?.command).toMatchObject({kind:'bill',billType:'electricity',category:'monthlyBillBudget',dueDate:futureDue,amountMinor:'5000'})
  expect(entries[0]?.command).toMatchObject({kind:'billPay',obligationId:entries[1]?.command.id,amountMinor:'2500'})
})

it('opens the correct same-named party from the transaction description or amount', async () => {
  const day = today()
  const base = { version: 1 as const, date: day, note: '' }
  const first = post({ ...base, id: crypto.randomUUID(), kind: 'person', name: 'Asha', phone: '9876543210' })
  const second = post({ ...base, id: crypto.randomUUID(), kind: 'person', name: 'Asha', phone: '9876543211' })
  const loan = post({ ...base, id: crypto.randomUUID(), kind: 'lend', personId: second.command.id,
    wallet: 'cash', amountMinor: '25914000', note: 'Unique loan note' })
  vi.mocked(readNativeDailyLedger).mockResolvedValue([loan, second, first])
  render(<DailyLedger owner={owner} language="en"/>)
  fireEvent.click(await screen.findByRole('button', { name: /All transactions/ }))
  for (const target of ['Asha', '₹2,59,140.00']) {
    const row = screen.getByRole('row', { name: /Asha/ })
    expect(within(row).queryByText('Unique loan note', { exact: true, selector: '.daily-history-description > span' })).toBeNull()
    fireEvent.click(within(row).getByRole('button', { name: target }))
    expect(await screen.findByRole('heading', { name: 'Asha' })).toBeVisible()
    expect(screen.getByText(/9876543211/)).toBeVisible()
    expect(screen.queryByText(/9876543210/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Back to history' }))
  }
})

it('cancels a party delete without writing, then confirms a single authoritative reversal', async () => {
  const day = today()
  const base = { version: 1 as const, date: day, note: '' }
  const person = post({ ...base, id: crypto.randomUUID(), kind: 'person', date: '2025-10-01', name: 'Asha' })
  const loan = post({ ...base, id: crypto.randomUUID(), kind: 'lend', date: '2025-10-01', personId: person.command.id,
    wallet: 'cash', amountMinor: '25914000' })
  vi.mocked(readNativeDailyLedger).mockResolvedValue([loan, person])
  vi.mocked(saveNativeDailyLedger).mockImplementation(async (_owner, command) => post(command, loan))
  render(<DailyLedger owner={owner} language="en"/>)
  fireEvent.click(await screen.findByRole('button', { name: /All transactions/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Asha' }))
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
  const dialog = screen.getByRole('dialog', { name: 'Cancel this transaction?' })
  const dateField=dialog.querySelector('input[type=hidden][name=date]')
  expect(dateField).toHaveValue(day)
  expect(within(dialog).queryByLabelText('Date')).toBeNull()
  expect(within(dialog).getByText(/Asha.*₹2,59,140.00/)).toBeVisible()
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  expect(saveNativeDailyLedger).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
  fireEvent.click(screen.getByRole('button', { name: 'Confirm Delete' }))
  await screen.findByText('Saved on this phone')
  expect(saveNativeDailyLedger).toHaveBeenCalledExactlyOnceWith(owner, expect.objectContaining({
    kind: 'reversal', originalId: loan.command.id, date: day,
  }))
  expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Back to history' }))
  expect(screen.queryByRole('button', { name: 'Asha' })).toBeNull()
  fireEvent.click(screen.getByRole('checkbox', { name: 'Only cancellations and corrections' }))
  expect(screen.getAllByRole('button', { name: 'Asha' })).toHaveLength(2)
})

it('edits a backdated party entry and reconciles the atomic pair after a lost response', async () => {
  const base = { version: 1 as const, date: '2026-01-05', note: '' }
  const person = post({ ...base, id: crypto.randomUUID(), kind: 'person', name: 'Asha' })
  const loan = post({ ...base, id: crypto.randomUUID(), kind: 'lend', personId: person.command.id,
    wallet: 'cash', amountMinor: '10000' })
  const journal = [loan, person]
  vi.mocked(readNativeDailyLedger).mockResolvedValue(journal)
  vi.mocked(saveNativePartyCorrection).mockImplementation(async (_owner, { reversal, replacement }) => {
    const reversed = postHousehold(reversal, journal, today(), loan)
    const entry = postHousehold(replacement, [reversed, ...journal], today())
    journal.unshift(entry, reversed)
    throw new Error('response interrupted after commit')
  })
  render(<DailyLedger owner={owner} language="en"/>)
  fireEvent.click(await screen.findByRole('button', { name: /All transactions/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Asha' }))
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
  expect(await screen.findByLabelText('Amount')).toHaveValue('100.00')
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(journal).toEqual([loan, person])
  expect(saveNativePartyCorrection).not.toHaveBeenCalled()
  expect(saveNativeDailyLedger).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
  expect(screen.getByLabelText('Date')).toHaveValue(base.date)
  fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '140' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await screen.findByText('Saved on this phone')
  expect(journal.map(row => row.command.kind)).toEqual(['lend', 'reversal', 'lend', 'person'])
  expect(journal[0].command).toMatchObject({ correctionOf: loan.command.id, amountMinor: '14000', date: base.date })
  expect(journal[1].command).toMatchObject({ originalId: loan.command.id, date: base.date })
  expect(screen.getByText('Closing balance').parentElement).toHaveTextContent('₹140.00')
})

it('records existing dues without an account selector and sets or clears bank savings', async () => {
  const day = today()
  const person = post({ version: 1, id: crypto.randomUUID(), kind: 'person', date: day, note: '', name: 'Asha' })
  const bank = post({ version: 1, id: crypto.randomUUID(), kind: 'opening', wallet: 'bank', amountMinor: '800000',
    date: day, note: 'Statement' })
  const entries = [person, bank]
  vi.mocked(readNativeDailyLedger).mockResolvedValue(entries)
  vi.mocked(saveNativeDailyLedger).mockImplementation(async (_owner, command) => {
    const result = postHousehold(command, entries, day)
    entries.unshift(result)
    return result
  })
  render(<DailyLedger owner={owner} language="en"/>)
  await screen.findByRole('navigation', { name: 'Daily Ledger navigation' })
  fireEvent.click(screen.getByRole('button', { name: 'Money received' }))
  fireEvent.change(screen.getByLabelText('Payment category'), { target: { value: 'loans' } })
  fireEvent.change(screen.getByLabelText('Person’s name'), { target: { value: person.command.id } })
  fireEvent.change(screen.getByLabelText('Loan action'), { target: { value: 'opening' } })
  expect(screen.queryByLabelText('Account')).toBeNull()
  fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '4000' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await screen.findByText('Saved on this phone')
  expect(saveNativeDailyLedger).toHaveBeenLastCalledWith(owner,
    expect.objectContaining({ kind: 'openingPayable', personId: person.command.id, amountMinor: '400000' }))
  fireEvent.click(screen.getByRole('button', { name: 'Home' }))

  for (const [amount, displayed] of [['3000', '3,000.00'], ['০.০০', '0.00']]) {
    fireEvent.click(screen.getByRole('button', { name: 'Set savings amount' }))
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: amount } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByText('Savings within bank · ₹' + displayed)
  }
  expect(screen.getAllByText('₹8,000.00').length).toBeGreaterThan(0)
})

it('keeps a cancelled opening transaction read-only in the audit view', async () => {
  const header = { version: 1, date: today(), note: '' } as const
  const opening = post({ ...header, id: crypto.randomUUID(), kind: 'opening', wallet: 'bank',
    amountMinor: '24000', note: 'Opening statement' })
  const reversal = post({ ...header, id: crypto.randomUUID(), kind: 'reversal', originalId: opening.command.id }, opening)
  vi.mocked(readNativeDailyLedger).mockResolvedValue([reversal, opening])
  render(<DailyLedger owner={owner} language="en"/>)
  fireEvent.click(await screen.findByRole('button', { name: /All transactions/ }))
  expect(screen.queryByRole('row', { name: /Opening statement/ })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('checkbox', { name: 'Only cancellations and corrections' }))
  const original = screen.getByRole('row', { name: /Opening statement/ })
  expect(within(original).getByRole('button', { name: 'Reverse entry' })).toBeDisabled()
  expect(within(original).getByRole('button', { name: 'Edit' })).toBeDisabled()
  expect(saveNativeDailyLedger).not.toHaveBeenCalled()
})

it('shows only effective transactions and balances in ordinary ledger history', async () => {
  const date = today()
  const cancelled = post({ version: 1, id: crypto.randomUUID(), kind: 'income', wallet: 'cash',
    amountMinor: '12000', date, note: 'Cancelled test receipt' })
  const reversal = post({ version: 1, id: crypto.randomUUID(), kind: 'reversal',
    originalId: cancelled.command.id, date, note: '' }, cancelled)
  const active = post({ version: 1, id: crypto.randomUUID(), kind: 'income', wallet: 'cash',
    amountMinor: '7500', date, note: 'Valid test receipt' })
  vi.mocked(readNativeDailyLedger).mockResolvedValue([active, reversal, cancelled])
  render(<DailyLedger owner={owner} language="en"/>)
  fireEvent.click(await screen.findByRole('button', { name: /All transactions/ }))
  expect(screen.getByRole('row', { name: /Valid test receipt/ })).toBeVisible()
  expect(screen.queryByRole('row', { name: /Cancelled test receipt/ })).not.toBeInTheDocument()
  expect(screen.queryByRole('row', { name: /Reverse entry/ })).not.toBeInTheDocument()
  expect(screen.getAllByText('₹75.00').length).toBeGreaterThan(0)
  fireEvent.click(screen.getByRole('checkbox', { name: 'Only cancellations and corrections' }))
  expect(screen.getByRole('row', { name: /Cancelled test receipt/ })).toBeVisible()
})

it('requires deliberate review and confirmation before cancelling a history transaction', async () => {
  const receipt = post({ version: 1, id: crypto.randomUUID(), kind: 'income', wallet: 'cash',
    amountMinor: '19000', date: today(), note: 'Confirm before cancellation' })
  vi.mocked(readNativeDailyLedger).mockResolvedValue([receipt])
  vi.mocked(saveNativeDailyLedger).mockImplementation(async (_owner, command) => post(command, receipt))
  render(<DailyLedger owner={owner} language="en"/>)
  fireEvent.click(await screen.findByRole('button', { name: /All transactions/ }))
  const row = screen.getByRole('row', { name: /Confirm before cancellation/ })
  fireEvent.click(within(row).getByRole('button', { name: 'Reverse entry' }))
  expect(screen.getByRole('dialog', { name: 'Cancel this transaction?' })).toBeVisible()
  expect(saveNativeDailyLedger).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('dialog', { name: 'Cancel this transaction?' })).not.toBeInTheDocument()
  expect(saveNativeDailyLedger).not.toHaveBeenCalled()
  fireEvent.click(within(row).getByRole('button', { name: 'Reverse entry' }))
  expect(screen.getByText('A compensating entry will be recorded. The original stays in history.')).toBeVisible()
  expect(saveNativeDailyLedger).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Confirm Delete' }))
  await screen.findByText('Saved on this phone')
  expect(saveNativeDailyLedger).toHaveBeenCalledExactlyOnceWith(owner, expect.objectContaining({
    kind: 'reversal', originalId: receipt.command.id,
  }))
})

it('edits a backdated cash transaction in one atomic save and reconciles a lost response', async () => {
  const original = post({ version: 1, id: crypto.randomUUID(), date: '2026-11-03',
    kind: 'expense', wallet: 'bank', category: 'food', categoryLabel: 'Groceries', note: 'Market', amountMinor: '10000' })
  const entries = [original]
  vi.mocked(readNativeDailyLedger).mockResolvedValue(entries)
  vi.mocked(saveNativePartyCorrection).mockImplementation(async (_owner, { reversal, replacement }) => {
    const cancelled = postHousehold(reversal, entries, today(), original)
    const updated = postHousehold(replacement, [cancelled, ...entries], today())
    entries.unshift(updated, cancelled)
    throw new Error('response interrupted')
  })
  render(<DailyLedger owner={owner} language="en"/>)
  fireEvent.click(await screen.findByRole('button', { name: /All transactions/ }))
  const edit = () => fireEvent.click(within(screen.getByRole('row', { name: /Market/ })).getByRole('button', { name: 'Edit' }))
  edit()
  expect(screen.getByLabelText('Date')).toHaveValue('2026-11-03')
  expect(screen.getByLabelText('Amount')).toHaveValue('100.00')
  expect(screen.getByLabelText('Custom category')).toHaveValue('Groceries')
  fireEvent.change(screen.getByLabelText('Amount'), { target: { value: 'bad' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByRole('alert')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(saveNativePartyCorrection).not.toHaveBeenCalled()
  expect(entries).toEqual([original])
  edit()
  fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '75' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await screen.findByText('Saved on this phone')
  expect(saveNativeDailyLedger).not.toHaveBeenCalled()
  expect(saveNativePartyCorrection).toHaveBeenCalledOnce()
  expect(entries).toHaveLength(3)
  expect(entries[0].command).toMatchObject({ kind: 'expense', correctionOf: original.command.id,
    amountMinor: '7500', category: 'food', categoryLabel: 'Groceries', wallet: 'bank' })
})

it('recognises a saved person when the write response was lost', async () => {
  const entries: Entry[] = []
  vi.mocked(readNativeDailyLedger).mockResolvedValue(entries)
  vi.mocked(saveNativeDailyLedger).mockImplementation(async (_owner, command) => {
    entries.unshift(post(command))
    throw new Error('response interrupted')
  })
  render(<DailyLedger owner={owner} language="en"/>)
  await openAddPersonForm()
  expect(screen.queryByLabelText('Date')).not.toBeInTheDocument()
  fireEvent.change(screen.getByRole('textbox', { name: /name/i }), { target: { value: 'Asha' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByText('Saved on this phone')).toBeVisible()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(saveNativeDailyLedger).toHaveBeenCalledOnce()
  expect(entries).toHaveLength(1)
})

it('shows the saved party name in recent ledger activity without exposing technical identifiers', async () => {
  const day = today()
  const person = post({ version: 1, id: crypto.randomUUID(), kind: 'person', date: day,
    note: '', name: 'Maya Party' })
  const lent = postHousehold({ version: 1, id: crypto.randomUUID(), kind: 'lend', date: day,
    note: '', amountMinor: '2500', wallet: 'cash', personId: person.command.id }, [person], day)
  vi.mocked(readNativeDailyLedger).mockResolvedValue([lent, person])
  render(<DailyLedger owner={owner} language="en"/>)
  const recent = await screen.findByRole('heading', { name: /Recent activity/i })
  const panel = recent.closest('section')
  expect(panel).not.toBeNull()
  expect(within(panel as HTMLElement).getByText(/Maya Party/)).toBeVisible()
  expect(within(panel as HTMLElement).queryByText('Lend')).not.toBeInTheDocument()
  expect(within(panel as HTMLElement).getByText('−₹25.00')).toBeVisible()
  expect(within(panel as HTMLElement).queryByText(person.command.id)).not.toBeInTheDocument()
})

it('saves optional person phone and address without changing the money journal', async () => {
  const entries: Entry[] = []
  vi.mocked(readNativeDailyLedger).mockResolvedValue(entries)
  vi.mocked(saveNativeDailyLedger).mockImplementation(async (_owner, input) => {
    const saved = post(input)
    entries.push(saved)
    return saved
  })
  render(<DailyLedger owner={owner} language="en"/>)
  await openAddPersonForm()
  fireEvent.change(screen.getByRole('textbox', { name: /Person’s name/i }), { target: { value: '  Priya  ' } })
  fireEvent.change(screen.getByRole('textbox', { name: 'Phone (optional)' }), { target: { value: '  9876543210  ' } })
  fireEvent.change(screen.getByRole('textbox', { name: 'Address (optional)' }), { target: { value: '  Market Road  ' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByText('Saved on this phone')).toBeVisible()
  expect(entries).toHaveLength(1)
  expect(entries[0]?.command).toMatchObject({ kind: 'person', name: 'Priya', phone: '9876543210', address: 'Market Road' })
  expect(entries[0]?.postings).toEqual([])
})

function storeOpening(stored: Entry[], input: Parameters<typeof saveNativePersonOpening>[1]) {
  const person = post(input.person)
  const due = postHousehold({ version: 1, id: input.due.id, kind: input.due.kind,
    date: person.command.date, note: '', personId: person.command.id, amountMinor: input.due.amountMinor },
  [person], person.command.date)
  stored.push(due, person)
  return person
}

async function submitOpening() {
  render(<DailyLedger owner={owner} language="en"/>)
  await openAddPersonForm()
  fireEvent.change(screen.getByRole('textbox', { name: /name/i }), { target: { value: 'Asha' } })
  fireEvent.change(screen.getByLabelText('Opening due (optional)'), { target: { value: '42.05' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
}

async function retryUnconfirmedSave() {
  fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
  await screen.findByRole('button', { name: 'Try again' })
  expect(screen.queryByText('Saved on this phone')).not.toBeInTheDocument()
}

it('refreshes the Android ledger to show both entries of an atomic opening immediately', async () => {
  const stored: Entry[] = []
  vi.mocked(readNativeDailyLedger).mockImplementation(async () => [...stored])
  vi.mocked(saveNativePersonOpening).mockImplementation(async (_owner, input) => {
    const person = storeOpening(stored, input)
    return person
  })
  render(<DailyLedger owner={owner} language="en"/>)
  await openAddPersonForm()
  fireEvent.change(screen.getByRole('textbox', { name: /Person’s name/i }), { target: { value: 'Asha' } })
  fireEvent.change(screen.getByLabelText('Opening due (optional)'), { target: { value: '42.05' } })
  fireEvent.change(screen.getByLabelText('Enter the source of the opening balance'), { target: { value: 'openingReceivable' } })
  const oldDate = '2020-03-17'
  fireEvent.change(screen.getByLabelText('Prior balance date (optional)'), { target: { value: oldDate } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByText('Saved on this phone')).toBeVisible()
  fireEvent.click(await screen.findByRole('button', { name: /To receive.*42[.]05/, pressed: false }))
  expect(within(await screen.findByRole('button', { name: /Asha/ })).getByText('₹42.05')).toBeVisible()
  expect(stored).toHaveLength(2)
  expect(stored.map(row=>row.command.date)).toEqual([oldDate, oldDate])
  expect(stored.flatMap(row=>row.postings).some(row=>row.account==='cash'||row.account==='bank')).toBe(false)
  expect(readNativeDailyLedger).toHaveBeenCalledTimes(2)
})

it('replays the same atomic person and opening due after an ambiguous save', async () => {
  vi.mocked(readNativeDailyLedger).mockResolvedValue([])
  const save = vi.mocked(saveNativePersonOpening)
  save.mockRejectedValueOnce(new Error('connection lost')).mockImplementation(async (_owner, input) => post(input.person))
  await submitOpening()
  fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
  await screen.findByText('Saved on this phone')
  expect(save).toHaveBeenCalledTimes(2)
  expect(save.mock.calls[0]).toEqual(save.mock.calls[1])
  expect(save.mock.calls[0]?.[1].due.amountMinor).toBe('4205')
  expect(saveNativeDailyLedger).not.toHaveBeenCalled()
})


it('saves stable category identity as a sidecar without changing the journal version', async () => {
  const categoryId = crypto.randomUUID()
  vi.mocked(readNativeCategoryMaster).mockResolvedValue([
    { id: categoryId, parentId: null, name: 'Food', revision: 1, retired: false },
  ])
  vi.mocked(readNativeDailyLedger).mockResolvedValue([])
  vi.mocked(saveNativeCategorizedLedger).mockImplementation(async (_owner, command) => post(command))
  render(<DailyLedger owner={owner} language="en"/>)
  fireEvent.click(await screen.findByRole('button', { name: 'Money paid' }))
  const selection = await screen.findByRole('combobox', { name: 'Custom category' })
  fireEvent.change(selection, { target: { value: categoryId } })
  fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '3.50' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByText('Saved on this phone')).toBeVisible()
  expect(saveNativeCategorizedLedger).toHaveBeenCalledWith(owner,
    expect.objectContaining({ kind: 'expense', amountMinor: '350', categoryLabel: 'Food', version: 1 }), categoryId)
  expect(saveNativeDailyLedger).not.toHaveBeenCalled()
})

it('confirms an atomic opening after a lost response only when both exact operations are stored', async () => {
  const stored: Entry[] = []
  vi.mocked(readNativeDailyLedger).mockImplementation(async () => [...stored])
  const save = vi.mocked(saveNativePersonOpening)
  save.mockImplementation(async (_owner, input) => {
    storeOpening(stored, input)
    throw new Error('response lost after commit')
  })
  await submitOpening()
  expect(await screen.findByText('Saved on this phone')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
  expect(save).toHaveBeenCalledOnce()
  expect(stored).toHaveLength(2)
})

it('does not confirm an incomplete atomic opening and retries with identical IDs', async () => {
  const stored: Entry[] = []
  vi.mocked(readNativeDailyLedger).mockImplementation(async () => [...stored])
  const save = vi.mocked(saveNativePersonOpening)
  save.mockImplementationOnce(async (_owner, input) => {
    stored.push(post(input.person))
    throw new Error('unconfirmed')
  }).mockRejectedValue(new Error('unconfirmed'))
  await submitOpening()
  await retryUnconfirmedSave()
  expect(save).toHaveBeenCalledTimes(2)
  expect(save.mock.calls[0]).toEqual(save.mock.calls[1])
  expect(stored).toHaveLength(1)
})

it.each([true, false])('reconciles a lost categorized receipt only with the matching sidecar (%s)', async linked => {
  const categoryId = crypto.randomUUID()
  const stored: Entry[] = []
  vi.mocked(readNativeCategoryMaster).mockResolvedValue([
    { id: categoryId, parentId: null, name: 'Food', revision: 1, retired: false },
  ])
  vi.mocked(readNativeDailyLedger).mockImplementation(async () => [...stored])
  vi.mocked(readNativeCategoryAssignments).mockImplementation(async () => stored.map(row => ({
    operationId: row.command.id, categoryId: linked ? categoryId : owner,
  })))
  const save = vi.mocked(saveNativeCategorizedLedger)
  save.mockImplementation(async (_owner, command) => {
    if (!stored.some(row => row.command.id === command.id)) stored.push(post(command))
    throw new Error('response lost after commit')
  })
  render(<DailyLedger owner={owner} language="en"/>)
  fireEvent.click(await screen.findByRole('button', { name: 'Money paid' }))
  fireEvent.change(await screen.findByRole('combobox', { name: 'Custom category' }), { target: { value: categoryId } })
  fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '3.50' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  if (linked) {
    expect(await screen.findByText('Saved on this phone')).toBeVisible()
    expect(save).toHaveBeenCalledOnce()
  } else {
    await retryUnconfirmedSave()
    expect(save).toHaveBeenCalledTimes(2)
    expect(save.mock.calls[0]).toEqual(save.mock.calls[1])
  }
  expect(stored).toHaveLength(1)
})

it('exports the selected budget category and year without mixing monthly notes', async () => {
  const exporter = await import('../accounting/ledger-export')
  const saveDocument = vi.spyOn(exporter, 'exportLedger').mockResolvedValue(undefined)
  try {
    const year = Number(today().slice(0, 4)) - 1
    const date = year + '-12-03'
    const payment = post({ version: 1, id: crypto.randomUUID(), kind: 'expense', wallet: 'cash',
      date, note: 'December groceries', category: 'food', amountMinor: '12345' })
    await openEditableBudget([payment])
    fireEvent.click(screen.getByRole('button', { name: 'Year' }))
    fireEvent.change(screen.getByRole('combobox', { name: 'Year' }), { target: { value: String(year) } })
    fireEvent.click(screen.getByRole('button', { name: 'Food' }))
    const details = within(screen.getByRole('dialog', { name: 'Food' }))
    fireEvent.click(details.getByRole('button', { name: 'Download statement' }))
    await act(async () => {})
    expect(saveDocument).toHaveBeenLastCalledWith(expect.objectContaining({
      from: year + '-01-01', to: year + '-12-31',
      rows: expect.arrayContaining([[year + '-12', '—', '₹123.45']]),
    }), 'xlsx')
    expect(JSON.stringify(saveDocument.mock.lastCall)).not.toContain('December groceries')

    fireEvent.click(details.getByRole('button', { name: 'December' }))
    fireEvent.click(details.getByRole('button', { name: 'Download statement' }))
    await act(async () => {})
    expect(saveDocument).toHaveBeenLastCalledWith(expect.objectContaining({
      from: year + '-12-01', to: year + '-12-31',
      rows: [[date, 'December groceries', '₹123.45']],
    }), 'xlsx')
  } finally {
    saveDocument.mockRestore()
  }
})

it('returns from a draft or a secondary page using the native-style back event without a write', async () => {
  vi.mocked(readNativeDailyLedger).mockResolvedValue([])
  render(<DailyLedger owner={owner} language="en"/>)
  fireEvent.click(await screen.findByRole('button', { name: 'Money received' }))
  const dispatchBack = () => {
    const event = new Event('orbis-native-back', { cancelable: true })
    act(() => { window.dispatchEvent(event) })
    return event.defaultPrevented
  }
  expect(dispatchBack()).toBe(true)
  expect(screen.queryByRole('dialog', { name: 'Money received' })).not.toBeInTheDocument()
  act(() => { window.dispatchEvent(new CustomEvent('orbis-daily-navigate', { detail: 'reports' })) })
  expect(screen.getByRole('heading', { name: 'Reports' })).toBeVisible()
  expect(dispatchBack()).toBe(true)
  expect(screen.getByRole('button', { name: 'Money received' })).toBeVisible()
  expect(dispatchBack()).toBe(false)
  expect(saveNativeDailyLedger).not.toHaveBeenCalled()
})

it('keeps an unconfirmed correction form open on external Back and navigation events', async () => {
  vi.mocked(readNativeDailyLedger).mockResolvedValue([])
  vi.mocked(saveNativeDailyLedger).mockRejectedValue(new Error('response lost'))
  render(<DailyLedger owner={owner} language="en"/>)
  fireEvent.click(await screen.findByRole('button', { name: 'Money paid' }))
  fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '8' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Save could not be confirmed')
  const back = new Event('orbis-daily-back', { cancelable: true })
  act(() => { window.dispatchEvent(back) })
  act(() => { window.dispatchEvent(new CustomEvent('orbis-daily-navigate', { detail: 'reports' })) })
  expect(back.defaultPrevented).toBe(true)
  expect(screen.getByLabelText('Amount')).toHaveValue('8')
  expect(screen.queryByRole('heading', { name: 'Reports' })).not.toBeInTheDocument()
  expect(saveNativeDailyLedger).toHaveBeenCalledOnce()
})

it('recovers an unavailable ledger and reports when a monthly share fails', async () => {
  const { default: Ledger } = await import('./DailyLedger')
  const list = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue([])
  const share = vi.fn().mockRejectedValueOnce(new Error('unavailable')).mockResolvedValue(undefined)
  const save = vi.fn()
  render(<Ledger store={{ list, save }} language="en" shareMonthlyReport={share}/>)
  const error = await screen.findByRole('alert')
  fireEvent.click(within(error).getByRole('button', { name: 'Try again' }))
  const nav = await screen.findByRole('navigation', { name: 'Daily Ledger navigation' })
  fireEvent.click(within(nav).getByRole('button', { name: 'Reports' }))
  const shareButton = screen.getByRole('button', { name: 'Share CSV report' })
  fireEvent.click(shareButton)
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not share the report.')
  fireEvent.click(shareButton)
  await act(async () => {})
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(share).toHaveBeenLastCalledWith([], today())
  expect(save).not.toHaveBeenCalled()
})

async function openMonthlyReports(month: string) {
  render(<DailyLedger owner={owner} language="en"/>)
  const nav=await screen.findByRole('navigation',{name:'Daily Ledger navigation'})
  fireEvent.click(within(nav).getByRole('button',{name:'Reports'}))
  const input=screen.getByLabelText('Report month')
  fireEvent.change(input,{target:{value:month}})
  return input
}

it('exports monthly and annual reports for the chosen historical period', async () => {
  const year = String(Number(today().slice(0, 4)) - 1)
  const date = year + '-10-10'
  const row = post({ version: 1, id: crypto.randomUUID(), date, note: 'Historical lunch',
    kind: 'expense', category: 'food', wallet: 'cash', amountMinor: '2250' })
  vi.mocked(readNativeDailyLedger).mockResolvedValue([row])
  const exporter = await import('../accounting/ledger-export')
  const save = vi.spyOn(exporter, 'exportLedger').mockResolvedValue(undefined)
  try {
    await openMonthlyReports(date.slice(0, 7))
    fireEvent.click(screen.getByRole('button', { name: 'Download statement' }))
    await act(async () => {})
    expect(save).toHaveBeenLastCalledWith(expect.objectContaining({
      from: year + '-10-01', to: year + '-10-31',
      rows: expect.arrayContaining([['Food', '₹22.50']]),
    }), 'xlsx')

    fireEvent.click(screen.getByRole('button', { name: 'Year' }))
    fireEvent.change(screen.getByRole('combobox', { name: 'Year' }), { target: { value: year } })
    fireEvent.click(screen.getByRole('button', { name: 'Download statement' }))
    await act(async () => {})
    expect(save).toHaveBeenLastCalledWith(expect.objectContaining({
      from: year + '-01-01', to: year + '-12-31', totals: ['₹22.50'],
    }), 'xlsx')
    fireEvent.click(screen.getByRole('button', { name: 'Month' }))
    expect(screen.getByLabelText('Report month')).toHaveValue(date.slice(0, 7))
    expect(screen.queryByRole('combobox', { name: 'Year' })).not.toBeInTheDocument()

  } finally {
    save.mockRestore()
  }
})

it('opens a historical home date without modifying the current journal', async () => {
  const date = '2026-01-03'
  vi.mocked(readNativeDailyLedger).mockResolvedValue([])
  const view = render(<DailyLedger owner={owner} language="en"/>)
  await screen.findByRole('button', { name: 'Money received' })
  const modal = view.container.querySelector<HTMLDialogElement>('.daily-home-heading dialog')!
  Object.assign(modal, {
    showModal: () => { modal.open = true },
    close: () => { modal.open = false },
  })
  fireEvent.click(view.container.querySelector<HTMLButtonElement>('.daily-home-date')!)
  const dialog = within(screen.getByRole('dialog', { name: 'Date' }))
  fireEvent.change(dialog.getByLabelText('Date'), { target: { value: date } })
  fireEvent.click(dialog.getByRole('button', { name: 'Show date' }))
  expect(view.container.querySelector('.daily-home-date time')).toHaveAttribute('datetime', date)
  fireEvent.change(screen.getByLabelText('Month'), { target: { value: '2026-02' } })
  expect(view.container.querySelector('.daily-home-date time')).toHaveAttribute('datetime', '2026-02-28')
  expect(saveNativeDailyLedger).not.toHaveBeenCalled()
})

it('pages a dated bank and cash history; exports a filtered total without replacing period balances',async ()=>{
  const date='2026-11-27'
  const row=(index:number)=>{
    const kind=index%2===0?'income':'expense'
    return post({version:1,id:crypto.randomUUID(),date,note:index===20?'Last settled receipt':`Synthetic entry ${index}`,
      wallet:index%2===0?'cash':'bank',kind,amountMinor:index===20?'2900':'100'})
  }
  vi.mocked(readNativeDailyLedger).mockResolvedValue(Array.from({length:21},(_,i)=>row(i)))
  const exporter=await import('../accounting/ledger-export')
  const exported=vi.spyOn(exporter,'exportLedger').mockResolvedValue(undefined)
  try {
    const view=render(<DailyLedger owner={owner} language="en"/>)
    fireEvent.click(await screen.findByRole('button',{name:/All transactions/u}))
    const history = () => [...view.container.querySelectorAll('.daily-history-scroll tbody tr')]
    const pageRows = history().map(tr => tr.textContent)
    expect(pageRows).toHaveLength(15)
    for (let cycle = 0; cycle < 2; cycle++) {
      fireEvent(window, new Event('beforeprint'))
      expect(history()).toHaveLength(21)
      expect(history().slice(-15).reverse().map(tr => tr.textContent)).toEqual(pageRows)
      fireEvent(window, new Event('afterprint'))
      expect(history().map(tr => tr.textContent)).toEqual(pageRows)
    }
    fireEvent.click(screen.getByRole('button',{name:'Show more'}))
    expect(history()).toHaveLength(6)
    expect(screen.getByRole('button',{name:'Next page'})).toBeDisabled()
    fireEvent.click(screen.getByRole('button',{name:'Previous page'}))
    expect(history().map(tr => tr.textContent)).toEqual(pageRows)
    fireEvent.change(screen.getByLabelText('From date'),{target:{value:'2026-11-25'}})
    fireEvent.change(screen.getByLabelText('Through date'),{target:{value:'2026-11-28'}})
    fireEvent.change(screen.getByRole('searchbox'),{target:{value:'settled receipt'}})
    expect(screen.getByRole('row',{name:/Last settled receipt/u})).toBeVisible()
    expect(screen.queryByRole('row',{name:/Synthetic entry 1/u})).toBeNull()
    fireEvent.click(screen.getByRole('button',{name:'Print ledger'}))
    await act(async ()=>{})
    expect(exported).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      from:'2026-11-25',to:'2026-11-28',
      rows:[expect.arrayContaining([date,'Money received · Last settled receipt','₹29.00','—'])],
      totals:expect.arrayContaining([expect.stringMatching(/Closing.*29[.]00/u),expect.stringMatching(/Filtered/u)]),
    }),'print')
    expect(saveNativeDailyLedger).not.toHaveBeenCalled()
  } finally {exported.mockRestore()}
})

it('rejects a future cash date, then transfers only the confirmed amount from bank to cash',async ()=>{
  const current=today()
  vi.mocked(readNativeDailyLedger).mockResolvedValue([])
  vi.mocked(saveNativeDailyLedger).mockImplementation(async (_owner,input)=>post(input))
  const view=render(<DailyLedger owner={owner} language="en"/>)
  fireEvent.click(await screen.findByRole('button',{name:'Transfer between my accounts'}))
  const form=view.container.querySelector('form[data-flow=transfer]')!
  expect(form).toBeVisible()
  const field=(name:string)=>form.querySelector<HTMLInputElement>(`[name="${name}"]`)!
  fireEvent.change(field('amount'),{target:{value:'8.25'}})
  fireEvent.change(field('date'),{target:{value:'2099-01-01'}})
  fireEvent.submit(form)
  expect(screen.getByRole('alert')).toHaveTextContent(/date/ui)
  expect(saveNativeDailyLedger).not.toHaveBeenCalled()
  fireEvent.change(field('date'),{target:{value:current}})
  fireEvent.change(form.querySelector('select')!,{target:{value:'bank'}})
  fireEvent.submit(form)
  await screen.findByText('Saved on this phone')
  expect(saveNativeDailyLedger).toHaveBeenCalledExactlyOnceWith(owner,expect.objectContaining({
    kind:'transfer',date:current,amountMinor:'825',from:'bank',to:'cash',
  }))
})

it('does not resubmit an ambiguous wallet write when the same canonical receipt appears before retry',async ()=>{
  const entries:Entry[]=[]
  vi.mocked(readNativeDailyLedger).mockImplementation(async ()=>[...entries])
  vi.mocked(saveNativeDailyLedger).mockRejectedValueOnce(new Error('offline acknowledgement'))
  render(<DailyLedger owner={owner} language="en"/>)
  fireEvent.click(await screen.findByRole('button',{name:'Money received'}))
  fireEvent.change(screen.getByLabelText('Amount'),{target:{value:'5.44'}})
  fireEvent.click(screen.getByRole('button',{name:'Save'}))
  expect(await screen.findByRole('alert')).toHaveTextContent('Save could not be confirmed')
  const [,command]=vi.mocked(saveNativeDailyLedger).mock.calls[0]
  entries.unshift(post(command))
  fireEvent.click(screen.getByRole('button',{name:'Try again'}))
  await screen.findByText('Saved on this phone')
  expect(saveNativeDailyLedger).toHaveBeenCalledExactlyOnceWith(owner,expect.objectContaining({id:command.id,amountMinor:'544'}))
  expect(entries).toHaveLength(1)
})

it('does not reconcile a categorized receipt until the exact matching category assignment is visible',async ()=>{
  const {default:Ledger}=await import('./DailyLedger')
  const categoryId=crypto.randomUUID(), otherCategoryId=crypto.randomUUID()
  const categories=[{id:categoryId,parentId:null,revision:1,retired:false,name:'Milk feed'}]
  const journal:Entry[]=[]
  const links:{operationId:string;categoryId:string}[]=[]
  const write=vi.fn(async (input:Parameters<typeof post>[0])=>{
    journal.unshift(post(input))
    links.push({operationId:input.id,categoryId:otherCategoryId})
    throw Error('lost normalized acknowledgement')
  })
  const ordinary=vi.fn()
  render(<Ledger language="en" store={{
    save:ordinary,list:async ()=>[...journal],saveCategorized:write,
    categoryAssignments:async ()=>[...links],
    categoryMaster:{list:async ()=>categories,save:vi.fn()},
  }}/>)
  fireEvent.click(await screen.findByRole('button',{name:'Money paid'}))
  const picker=await screen.findByRole('combobox',{name:'Custom category'})
  await screen.findByRole('option',{name:'Milk feed'})
  fireEvent.change(picker,{target:{value:categoryId}})
  fireEvent.change(screen.getByLabelText('Amount'),{target:{value:'19.20'}})
  fireEvent.click(screen.getByRole('button',{name:'Save'}))
  expect(await screen.findByRole('alert')).toHaveTextContent('Save could not be confirmed')
  expect(write).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({kind:'expense',categoryLabel:'Milk feed',amountMinor:'1920'}),categoryId)
  links[0].categoryId=categoryId
  fireEvent.click(screen.getByRole('button',{name:'Try again'}))
  await screen.findByText('Saved on this phone')
  expect(write).toHaveBeenCalledOnce()
  expect(journal).toHaveLength(1)
  expect(ordinary).not.toHaveBeenCalled()
})

it('prints one scoped month showing parent and child category totals without treating imports as new postings',async ()=>{
  const date='2026-11-06'
  const base={version:1 as const,date,note:'Current synthetic matched category'}
  const first=post({...base,id:crypto.randomUUID(),kind:'expense',wallet:'cash',category:'food',amountMinor:'725'})
  const second=post({...base,id:crypto.randomUUID(),kind:'expense',wallet:'bank',category:'other',amountMinor:'1890'})
  const other=post({...base,id:crypto.randomUUID(),date:'2026-10-06',kind:'expense',wallet:'cash',category:'travel',amountMinor:'9999'})
  const parent={id:crypto.randomUUID(),name:'Farm supplies',parentId:null,revision:1,retired:false}
  const child={...parent,id:crypto.randomUUID(),name:'Milk feed',parentId:parent.id}
  vi.mocked(readNativeDailyLedger).mockResolvedValue([first,second,other])
  vi.mocked(readNativeCategoryMaster).mockResolvedValue([parent,child])
  vi.mocked(readNativeCategoryAssignments).mockResolvedValue([
    {operationId:first.command.id,categoryId:child.id},
    {operationId:second.command.id,categoryId:parent.id},
    {operationId:other.command.id,categoryId:child.id},
  ])
  const exporter=await import('../accounting/ledger-export')
  const exported=vi.spyOn(exporter,'exportLedger').mockResolvedValue(undefined)
  try{
    const month=await openMonthlyReports('2026-11')
    fireEvent.change(month,{target:{value:''}})
    expect(month).toHaveValue('2026-11')
    const categories=await screen.findByRole('region',{name:'Custom category'})
    expect(categories).toHaveTextContent('Farm supplies › Milk feed₹7.25')
    expect(categories).toHaveTextContent('Farm supplies₹18.90')
    expect(categories).not.toHaveTextContent('99.99')
    fireEvent.click(screen.getByRole('button',{name:'Print'}))
    await act(async()=>{})
    expect(exported).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      from:'2026-11-01',to:'2026-11-30',
      rows:expect.arrayContaining([['Farm supplies › Milk feed','₹7.25'],['Farm supplies','₹18.90']]),
      totals:expect.arrayContaining([expect.stringContaining('₹26.15')]),
    }),'print')
    expect(saveNativeDailyLedger).not.toHaveBeenCalled()
  }finally{exported.mockRestore()}
})

it('R7 traverses legacy budget and debt shortcuts and cancels a proposed historical date',async()=>{
 vi.mocked(readNativeDailyLedger).mockResolvedValue([])
 const view=render(<DailyLedger owner={owner} language="en"/>)
 await screen.findByRole('button',{name:'Money received'})
 const calendar=view.container.querySelector<HTMLDialogElement>('.daily-home-heading dialog')!
 Object.assign(calendar,{showModal:()=>{calendar.open=true},close:()=>{calendar.open=false}})
 const initial=view.container.querySelector('.daily-home-date time')?.getAttribute('datetime')
 fireEvent.click(view.container.querySelector<HTMLButtonElement>('.daily-home-date')!)
 fireEvent.change(within(calendar).getByLabelText('Date'),{target:{value:'2026-01-03'}})
 fireEvent.click(within(calendar).getByRole('button',{name:'Cancel'}))
 expect(calendar.open).toBe(false)
 expect(view.container.querySelector('.daily-home-date time')).toHaveAttribute('datetime',initial)
 const card=view.container.querySelector<HTMLElement>('.daily-home-budget')!
 const graph=card.querySelector('dialog')!
 Object.assign(graph,{showModal:()=>{graph.open=true},close:()=>{graph.open=false}})
 fireEvent.click(within(card).getByRole('button',{name:/budget chart/i}))
 expect(graph.open).toBe(true)
 fireEvent.click(within(graph).getByRole('button',{name:'Cancel'}))
 expect(graph.open).toBe(false)
 fireEvent.click(within(card).getByRole('button',{name:'Monthly budget'}))
 expect(view.container.querySelector('.daily-budget-dashboard')).toBeVisible()
 fireEvent.click(within(screen.getByRole('navigation')).getByRole('button',{name:'Home'}))
 fireEvent.click(screen.getByRole('button',{name:/People →/u}))
 expect(screen.getByRole('heading',{name:'People and loans'})).toBeVisible()
 fireEvent.click(within(screen.getByRole('navigation')).getByRole('button',{name:'Home'}))
 fireEvent.click(screen.getByRole('button',{name:/Bills →/u}))
 expect(screen.getByRole('heading',{name:'Household bills'})).toBeVisible()
 expect(saveNativeDailyLedger).not.toHaveBeenCalled()
})

it('R7 returns to monthly budgeting, rejects future selection and opens only the chosen spending draft',async()=>{
 const previous=String(Number(today().slice(0,4))-1)
 const record=post({version:1,id:crypto.randomUUID(),date:previous+'-11-12',note:'November groceries',kind:'expense',category:'food',wallet:'cash',amountMinor:'2350'})
 await openEditableBudget([record])
 const original=screen.getByLabelText('Month') as HTMLInputElement
 const current=original.value
 fireEvent.change(original,{target:{value:'2099-11'}})
 expect(original).toHaveValue(current)
 fireEvent.change(original,{target:{value:previous+'-11'}})
 expect(original).toHaveValue(previous+'-11')
 expect(screen.getByRole('button',{name:'Food'})).toHaveTextContent('₹23.50')
 fireEvent.click(screen.getByRole('button',{name:'Year'}))
 expect(screen.getByRole('combobox',{name:'Year'})).toBeVisible()
 fireEvent.click(screen.getByRole('button',{name:'Month'}))
 expect(screen.getByLabelText('Month')).toHaveValue(previous+'-11')
 fireEvent.change(screen.getByLabelText('Month'),{target:{value:current}})
 fireEvent.click(screen.getByRole('button',{name:'Food'}))
 const dialog=screen.getByRole('dialog',{name:'Food'})
 fireEvent.click(within(dialog).getByRole('button',{name:'Money paid · Food'}))
 expect(screen.getByLabelText('Amount')).toBeVisible()
 expect(saveNativeDailyLedger).not.toHaveBeenCalled()
 fireEvent.change(screen.getByLabelText('Amount'),{target:{value:'26.47'}})
 fireEvent.click(screen.getByRole('button',{name:'Save'}))
 await vi.waitFor(()=>expect(saveNativeDailyLedger).toHaveBeenCalledExactlyOnceWith(owner,expect.objectContaining({kind:'expense',category:'food',amountMinor:'2647'})))
})

it('R7 discloses exact journal identity and reconciles a running balance without writes',async()=>{
 const command={version:1 as const,id:crypto.randomUUID(),date:today(),note:'Scoped journal fixture',kind:'income' as const,wallet:'cash' as const,amountMinor:'4567'}
 vi.mocked(readNativeDailyLedger).mockResolvedValue([post(command)])
 render(<DailyLedger owner={owner} language="en"/>)
 const reports=within(await screen.findByRole('navigation',{name:'Daily Ledger navigation'})).getByRole('button',{name:'Reports'})
 fireEvent.click(reports)
 fireEvent.click(screen.getByRole('button',{name:'All transactions'}))
 const row=screen.getByRole('row',{name:/Scoped journal fixture/})
 for(const [selector,value] of [['td:nth-child(2) summary',command.id],['td:nth-child(5) summary','₹0.00 + ₹45.67 − ₹0.00 = ₹45.67']]){
  const summary=row.querySelector(selector)!
  expect(summary.closest('details')).not.toHaveAttribute('open')
  fireEvent.click(summary)
  expect(summary.closest('details')).toHaveAttribute('open')
  expect(summary.closest('details')).toHaveTextContent(value)
 }
 expect(saveNativeDailyLedger).not.toHaveBeenCalled()
})

it('R7 retains the last good ledger during a refresh error and explicitly remounts only read state',async()=>{
 const {default:Ledger}=await import('./DailyLedger')
 const saved=post({version:1,id:crypto.randomUUID(),date:today(),note:'Verified synthetic opening',kind:'opening',wallet:'cash',amountMinor:'14600'})
 const save=vi.fn()
 const list=vi.fn().mockResolvedValueOnce([saved]).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([saved])
 const store={list,save}
 const view=render(<Ledger store={store} language="en"/>)
 await screen.findByText('₹146.00',{selector:'.daily-balance'})
 view.rerender(<Ledger store={{...store}} language="en"/>)
 const failure=await screen.findByRole('alert')
 expect(screen.getByText('₹146.00',{selector:'.daily-balance'})).toBeVisible()
 fireEvent.click(within(failure).getByRole('button',{name:'Refresh list'}))
 await vi.waitFor(()=>expect(screen.queryByRole('alert')).not.toBeInTheDocument())
 expect(list).toHaveBeenCalledTimes(3)
 expect(screen.getByText('₹146.00',{selector:'.daily-balance'})).toBeVisible()
 expect(save).not.toHaveBeenCalled()
})

it('R7 creates a dated monthly recharge without exposing the number or spending before payment',async()=>{
 const day=today()
 vi.mocked(readNativeDailyLedger).mockResolvedValue([])
 vi.mocked(saveNativeDailyLedger).mockImplementation(async(_owner,input)=>post(input))
 render(<DailyLedger owner={owner} language="en"/>)
 fireEvent.click(within(await screen.findByRole('navigation',{name:'Daily Ledger navigation'})).getByRole('button',{name:'Bills'}))
 fireEvent.click(screen.getByRole('button',{name:'Set up monthly bill'}))
 fireEvent.change(screen.getByLabelText('Bill type'),{target:{value:'mobileRecharge'}})
 fireEvent.change(screen.getByLabelText('Amount'),{target:{value:'299'}})
 fireEvent.change(screen.getByLabelText('Selected monthly day'),{target:{value:'28'}})
 fireEvent.change(screen.getByLabelText('Whose mobile'),{target:{value:'Fixture holder'}})
 const digits=screen.getByLabelText('Last 4 digits of mobile number')
 expect(digits).toHaveAttribute('pattern','[0-9]{4}')
 fireEvent.change(digits,{target:{value:'12x3'}})
 fireEvent.submit(digits.closest('form')!)
 expect(await screen.findByRole('alert')).toBeVisible()
 expect(saveNativeDailyLedger).not.toHaveBeenCalled()
 fireEvent.change(digits,{target:{value:'0123'}})
 fireEvent.click(screen.getByRole('button',{name:'Save'}))
 await screen.findByText('Saved on this phone')
 expect(saveNativeDailyLedger).toHaveBeenCalledExactlyOnceWith(owner,expect.objectContaining({
  kind:'billSeries',billType:'mobileRecharge',amountMinor:'29900',anchorDay:28,dueDate:day.slice(0,7)+'-28',note:'Fixture holder · •••• 0123',
 }))
})

it('R7 toggles an optional custom category and posts only the confirmed replacement label',async()=>{
 vi.mocked(readNativeDailyLedger).mockResolvedValue([])
 vi.mocked(saveNativeDailyLedger).mockImplementation(async(_owner,input)=>post(input))
 render(<DailyLedger owner={owner} language="en"/>)
 fireEvent.click(await screen.findByRole('button',{name:'Money paid'}))
 fireEvent.click(screen.getByRole('button',{name:'Add category'}))
 fireEvent.change(screen.getByRole('textbox',{name:'Custom category'}),{target:{value:'Discarded label'}})
 const cancel=screen.getByRole('textbox',{name:'Custom category'}).parentElement?.parentElement
 if(!cancel)throw new Error('Custom category group missing')
 fireEvent.click(within(cancel).getByRole('button',{name:'Cancel'}))
 expect(screen.queryByRole('textbox',{name:'Custom category'})).not.toBeInTheDocument()
 expect(saveNativeDailyLedger).not.toHaveBeenCalled()
 fireEvent.click(screen.getByRole('button',{name:'Add category'}))
 fireEvent.change(screen.getByRole('textbox',{name:'Custom category'}),{target:{value:'Approved fixture label'}})
 fireEvent.change(screen.getByLabelText('Amount'),{target:{value:'18.76'}})
 fireEvent.click(screen.getByRole('button',{name:'Save'}))
 await screen.findByText('Saved on this phone')
 expect(saveNativeDailyLedger).toHaveBeenCalledExactlyOnceWith(owner,expect.objectContaining({kind:'expense',categoryLabel:'Approved fixture label',amountMinor:'1876'}))
})

it('searches exact party IDs with identical names and refreshes the real remaining dues above the entry', async () => {
  const day = today()
  const common = { version: 1 as const, date: day, note: '' }
  const one = post({...common,id:crypto.randomUUID(),kind:'person',name:'Asha',phone:'111'})
  const two = post({...common,id:crypto.randomUUID(),kind:'person',name:'Asha',phone:'222'})
  const loan = post({...common,id:crypto.randomUUID(),kind:'lend',wallet:'cash',amountMinor:'50000',personId:one.command.id})
  const repayment = post({...common,id:crypto.randomUUID(),kind:'loanRepay',wallet:'cash',amountMinor:'20000',obligationId:loan.command.id},loan)
  const borrowing = post({...common,id:crypto.randomUUID(),kind:'borrow',wallet:'bank',amountMinor:'7000',personId:two.command.id})
  vi.mocked(readNativeDailyLedger).mockResolvedValue([repayment,loan,borrowing,two,one])
  vi.mocked(saveNativeDailyLedger).mockImplementation(async (_owner, command) => post(command))
  const {container} = render(<DailyLedger owner={owner} language="en"/>)
  fireEvent.click(await screen.findByRole('button', {name:'Money received'}))
  fireEvent.change(screen.getByLabelText('Payment category'), {target:{value:'loans'}})
  const search = screen.getByRole('searchbox',{name:'Search by name or phone'})
  const picker = screen.getByLabelText('Person’s name')
  fireEvent.change(search,{target:{value:'111'}})
  expect(within(picker).queryByRole('option',{name:/222/})).toBeNull()
  fireEvent.change(picker,{target:{value:one.command.id}})
  const summary = container.querySelector('.daily-loan-party-summary')
  expect(summary).toHaveTextContent('Receivable · ₹300.00')
  expect(summary).toHaveTextContent('Payable · ₹0.00')
  fireEvent.change(search,{target:{value:'222'}})
  expect(picker).toHaveValue(one.command.id)
  fireEvent.change(picker,{target:{value:two.command.id}})
  expect(summary).toHaveTextContent('Receivable · ₹0.00')
  expect(summary).toHaveTextContent('Payable · ₹70.00')
  fireEvent.change(screen.getByLabelText('Amount'),{target:{value:'15'}})
  fireEvent.click(screen.getByRole('button',{name:'Save'}))
  await screen.findByText('Saved on this phone')
  expect(saveNativeDailyLedger).toHaveBeenCalledExactlyOnceWith(owner,
    expect.objectContaining({kind:'borrow',personId:two.command.id,amountMinor:'1500'}))
})


it('shows a single-day statement without dropping opening cash and exports only today', async () => {
  const day = today()
  const yesterday = new Date(new Date(day+'T12:00:00Z').valueOf()-86_400_000).toISOString().slice(0,10)
  const common = { version: 1 as const, kind:'income' as const, wallet:'cash' as const }
  const party = post({version:1,id:crypto.randomUUID(),date:yesterday,note:'',kind:'person',name:'Test party'})
  const entries = [
    post({...common,id:crypto.randomUUID(),date:day,note:'Today paid',kind:'lend',personId:party.command.id,amountMinor:'3000'}),
    post({...common,id:crypto.randomUUID(),date:'2099-12-31',note:'Future cash',amountMinor:'100000'}),
    party,
    post({...common,id:crypto.randomUUID(),date:day,note:'Today activity',amountMinor:'20000'}),
    post({...common,id:crypto.randomUUID(),date:yesterday,note:'Prior cash',amountMinor:'50000'}),
  ]
  function TestShell({open,children}:DailyLedgerShellProps) {
    return <><button type="button" onClick={()=>open('history','today')}>Open today</button>
      <button type="button" onClick={()=>open('history')}>Open all</button>{children}</>
  }
  const categoryId = crypto.randomUUID()
  const incomeId = entries.find(({command}) => command.note === 'Today activity')!.command.id
  const store = {list:async()=>entries,save:vi.fn(),
    categoryMaster:{list:async()=>[{id:categoryId,name:'Saved receipts',parentId:null,revision:1,retired:false}],save:vi.fn()},
    categoryAssignments:async()=>[{operationId:incomeId,categoryId}],
  }
  const links = {onHome:vi.fn(),onModule:vi.fn(),onBackup:vi.fn(),onHelp:vi.fn(),settings:null,modules:[]}
  window.history.replaceState({khataView:'daily'},'')
  render(<Ledger store={store} language="en" shell={links} shellView={TestShell}/>)
  fireEvent.click(screen.getByRole('button',{name:'Open today'}))
  expect(await screen.findByText('Today activity')).toBeVisible()
  expect(screen.queryByText('Prior cash')).not.toBeInTheDocument()
  expect(screen.queryByText('Future cash')).not.toBeInTheDocument()
  const row = screen.getByRole('row', { name: /Today paid/u })
  expect(row.querySelector('.daily-today-category-narrow')).toHaveTextContent('Test party')
  expect(row.querySelector('.daily-today-name-wide')).toHaveTextContent('Test party')
  // The row can render before the category master and assignments finish loading.
  await waitFor(() => {
    const incomeRow = screen.getByRole('row', { name: /Today activity/u })
    expect(incomeRow.querySelector('.daily-today-category-narrow')).toHaveTextContent('Saved receipts')
  })
  expect(within(row).getAllByRole('cell').at(-1)).toHaveTextContent('₹30.00')
  const summary = screen.getByText('Opening balance',{selector:'dt'}).closest('dl')!
  expect([...summary.querySelectorAll('dd')].map(dd => dd.textContent)).toEqual([
    '₹500.00', '₹200.00', '₹30.00', '₹670.00', '₹200.00', '₹0.00',
  ])
  expect(screen.getByRole('row',{name:/Day total/u})).toHaveTextContent('Day total₹200.00₹30.00')
  expect(screen.getByRole('row',{name:/Closing balance/u})).toHaveTextContent('₹670.00')
  await act(async()=>{})
  const exported = vi.spyOn(await import('../accounting/ledger-export'), 'exportLedger').mockResolvedValue(undefined)
  try {
    fireEvent.click(screen.getByRole('button',{name:'Share statement'}))
    await act(async () => {})
    expect(exported).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      layout: 'today-statement',
      rows: expect.arrayContaining([
        [day.split('-').reverse().join('/'), 'Today paid','Test party','','—','₹30.00'],
        [day.split('-').reverse().join('/'), 'Today activity','','Saved receipts','₹200.00','—'],
      ]),
      headings: ['Date','Description','Name','Category','Money received','Money paid'],
      statementSummary: [
        { label:'Opening balance', amount:'₹500.00' },
        { label:'Total received', amount:'₹200.00' },
        { label:'Total paid', amount:'₹30.00' },
        { label:'Day total (net)', amount:'₹170.00' },
        { label:'Closing balance', amount:'₹670.00' },
      ],
    }), 'share', undefined, expect.any(AbortSignal))
    expect(exported.mock.calls[0][0].rows).toHaveLength(2)
    expect(store.save).not.toHaveBeenCalled()
  } finally { exported.mockRestore() }
  fireEvent.click(screen.getByRole('button',{name:'Open all'}))
  expect(screen.getByText('Prior cash')).toBeVisible()
  expect(within(screen.getByText('Opening balance',{selector:'dt'}).closest('dl')!)
    .getByText('Opening balance').nextElementSibling).toHaveTextContent('₹0.00')
  window.history.replaceState(null,'')
})

it('keeps daily quick-entry party lookup read-only and never changes the payment context', async () => {
  const date=today()
  const id=crypto.randomUUID()
  const person=post({version:1,id,date,note:'',kind:'person',name:'Fixture shop',phone:'111'})
  const other=post({version:1,id:crypto.randomUUID(),date,note:'',kind:'person',name:'Fixture shop',phone:'222'})
  const loan=post({version:1,id:crypto.randomUUID(),date,note:'',kind:'lend',personId:id,wallet:'cash',amountMinor:'30000'})
  const entries=[person,other,loan]
  const save=vi.fn(async (command:Parameters<typeof post>[0])=>post(command))
  const shell={onHome:vi.fn(),onModule:vi.fn(),onBackup:vi.fn(),onHelp:vi.fn(),settings:null,modules:[]}
  function TestShell({onTransaction,children,entries:loaded}:DailyLedgerShellProps) {
    return <>{loaded && <button type="button" onClick={()=>onTransaction('receive','quick')}>Open quick entry</button>}{children}</>
  }
  render(<Ledger store={{list:async()=>entries,save}} language="en" shell={shell} shellView={TestShell}/>)
  fireEvent.click(await screen.findByRole('button',{name:'Open quick entry'}))
  const form=await screen.findByRole('form',{name:'Money received'})
  const picker=within(form).getByRole('combobox',{name:'Party name'})
  fireEvent.change(picker,{target:{value:'111'}})
  expect(within(form).queryByRole('option',{name:/222/})).not.toBeInTheDocument()
  fireEvent.keyDown(picker,{key:'ArrowDown'})
  fireEvent.keyDown(picker,{key:'ArrowDown'})
  fireEvent.keyDown(picker,{key:'Enter'})
  expect(within(form).getByText('Outstanding:').nextElementSibling).toHaveTextContent('₹300.00')
  expect(save).not.toHaveBeenCalled()
  expect(within(form).queryByLabelText('Payment category')).not.toBeInTheDocument()
  expect(within(form).queryByText(/Party balance only/)).not.toBeInTheDocument()
  fireEvent.change(within(form).getByLabelText('Amount'),{target:{value:'15'}})
  const confirm=vi.spyOn(window,'confirm').mockReturnValueOnce(false)
  fireEvent.click(within(form).getByRole('button',{name:'Money paid'}))
  expect(confirm).toHaveBeenCalledOnce()
  expect(within(form).getByLabelText('Amount')).toHaveValue('15')
  expect(picker).toHaveValue('Fixture shop')
  confirm.mockRestore()
  fireEvent.click(within(form).getByRole('button',{name:'Save'}))
  await act(async()=>{})
  expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({kind:'income',amountMinor:'1500'}))
  expect(save.mock.calls[0]?.[0]).not.toHaveProperty('personId')
  expect(save.mock.calls[0]?.[0]).not.toHaveProperty('initialPartyId')
})

async function openQuickPayment(store: LedgerStore, { waitForEntries = false } = {}) {
  const shell = { onHome: vi.fn(), onModule: vi.fn(), onBackup: vi.fn(), onHelp: vi.fn(), settings: null, modules: [] }
  function TestShell({ onTransaction, children, entries }: DailyLedgerShellProps) {
    return <>{(!waitForEntries || entries) && (
      <button type="button" onClick={() => onTransaction('payment', 'quick')}>Open payment</button>
    )}{children}</>
  }
  render(<Ledger store={store} language="en" shell={shell} shellView={TestShell}/>)
  fireEvent.click(await screen.findByRole('button', { name: 'Open payment' }))
  return within(screen.getByRole('form', { name: 'Money paid' }))
}

it('Add another waits for the same receipt, then resets the amount without a duplicate write', async () => {
  const date=today()
  const person=post({version:1,id:crypto.randomUUID(),date,note:'',kind:'person',name:'Dues fixture'})
  let stored:Entry | undefined
  let visible=false
  const save=vi.fn(async (command:Parameters<typeof post>[0])=>{
    stored=post(command)
    throw Error('Lost acknowledgement')
  })
  const store={list:async ()=>visible && stored ? [stored,person] : [person],save}
  const form = await openQuickPayment(store, { waitForEntries: true })
  fireEvent.change(form.getByRole('combobox',{name:'Party name'}),{target:{value:'Dues'}})
  fireEvent.click(form.getByRole('option',{name:'Dues fixture'}))
  fireEvent.change(form.getByLabelText('Amount'),{target:{value:'15.25'}})
  fireEvent.change(form.getByLabelText('Description'),{target:{value:'Exact ordinary payment'}})
  expect(form.getByText('Money paid ₹15.25')).toBeVisible()
  fireEvent.click(form.getByRole('button',{name:'Add another'}))
  expect(await form.findByRole('alert')).toHaveTextContent('Save could not be confirmed')
  expect(form.getByLabelText('Amount')).toHaveValue('15.25')
  expect(form.queryByRole('button',{name:'Add another'})).not.toBeInTheDocument()
  expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({kind:'expense',amountMinor:'1525',note:'Exact ordinary payment'}))
  expect(save.mock.calls[0]?.[0]).not.toHaveProperty('personId')
  visible=true
  fireEvent.click(form.getByRole('button',{name:'Try again'}))
  expect(await screen.findByText('Saved on this phone')).toBeVisible()
  const fresh=within(screen.getByRole('form',{name:'Money paid'}))
  expect(fresh.getByLabelText('Amount')).toHaveValue('')
  expect(fresh.getByLabelText('Description')).toHaveValue('')
  expect(fresh.getByRole('combobox',{name:'Party name'})).toHaveValue('Dues fixture')
  expect(save).toHaveBeenCalledTimes(1)
})

it('uses one quick category and an optional child without reclassifying the existing writer', async () => {
  const root=crypto.randomUUID(),child=crypto.randomUUID(),other=crypto.randomUUID()
  const records:CategoryRecord[]=[
    {id:root,name:'Groceries',parentId:null,revision:1,retired:false},
    {id:child,name:'Produce',parentId:root,revision:1,retired:false},
    {id:other,name:'Transport',parentId:null,revision:1,retired:false},
  ]
  const save=vi.fn(async (command:Parameters<typeof post>[0])=>post(command))
  const saveCategorized=vi.fn(async (command:Parameters<typeof post>[0])=>post(command))
  const saveCategory=vi.fn(async (change:{id:string;name:string;parentId:string|null})=>{
    const row={...change,revision:1,retired:false}
    records.push(row)
    return row
  })
  const store={list:async()=>[],save,saveCategorized,categoryMaster:{list:async()=>records,save:saveCategory}}
  const form = await openQuickPayment(store)
  const category=form.getByLabelText('Category')
  expect(form.queryByLabelText('Sub-category')).not.toBeInTheDocument()
  expect(form.queryByRole('button',{name:'Add category'})).not.toBeInTheDocument()
  expect(within(category).getAllByRole('option')[0]).toHaveTextContent('Add category')
  fireEvent.change(category,{target:{value:'add-root'}})
  const addRoot=within(screen.getByRole('dialog',{name:'Add category'}))
  fireEvent.change(addRoot.getByLabelText('Category name'),{target:{value:'New fixture'}})
  fireEvent.click(addRoot.getByRole('button',{name:'Save'}))
  await act(async()=>{})
  expect(saveCategory).toHaveBeenCalledWith(expect.objectContaining({name:'New fixture',parentId:null,expectedRevision:0}))
  expect(save).not.toHaveBeenCalled()
  fireEvent.change(category,{target:{value:'master:'+root}})
  const sub=form.getByLabelText('Sub-category')
  expect(within(sub).getAllByRole('option')[0]).toHaveTextContent('Add sub-category')
  fireEvent.change(sub,{target:{value:'add-child'}})
  const addChild=within(screen.getByRole('dialog',{name:'Add sub-category'}))
  fireEvent.change(addChild.getByLabelText('Category name'),{target:{value:'Herbs'}})
  fireEvent.click(addChild.getByRole('button',{name:'Save'}))
  await act(async()=>{})
  expect(saveCategory).toHaveBeenLastCalledWith(expect.objectContaining({name:'Herbs',parentId:root,expectedRevision:0}))
  fireEvent.change(sub,{target:{value:child}})
  fireEvent.change(category,{target:{value:'master:'+other}})
  expect(form.queryByLabelText('Sub-category')).not.toBeInTheDocument()
  fireEvent.change(category,{target:{value:'master:'+root}})
  expect(form.getByLabelText('Sub-category')).toHaveValue('')
  fireEvent.change(form.getByLabelText('Sub-category'),{target:{value:child}})
  fireEvent.change(form.getByLabelText('Amount'),{target:{value:'55.20'}})
  fireEvent.click(form.getByRole('button',{name:/^Save$/}))
  expect(await screen.findByText('Saved on this phone')).toBeVisible()
  expect(save).not.toHaveBeenCalled()
  expect(saveCategorized).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    kind:'expense',amountMinor:'5520',category:'other',categoryLabel:'Produce',
  }),child)
})
