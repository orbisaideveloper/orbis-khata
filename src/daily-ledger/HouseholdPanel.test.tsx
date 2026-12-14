import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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
  expect(screen.getByRole('row', { name: /20\/11\/26 Cash.*12[.]00/ })).toBeVisible()
  expect(screen.getByText('Closing balance').closest('p')).toHaveTextContent('₹37.00')
  expect(screen.getByRole('table')).not.toHaveTextContent('November principal')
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
  const popup = vi.spyOn(window, 'open').mockReturnValue(null)
  openAnna()
  const statement = expect.objectContaining({
    name: 'Anna Seller', from: '2026-10-15', to: date, layout: 'party-statement',
    totals: ['Received: ₹0.00', 'Paid: ₹37.00', 'Closing balance: ₹37.00', expect.stringContaining('Balance:')],
    rows: expect.arrayContaining([['2026-11-20', expect.stringContaining('November principal'), '—', '₹12.00', '₹37.00']]),
  })
  fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }))
  await waitFor(() => expect(exportStatement).toHaveBeenCalledWith(statement, 'pdf', null))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Share statement' })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: 'Share statement' }))
  await waitFor(() => expect(exportStatement).toHaveBeenCalledWith(statement, 'share'))
  popup.mockRestore()
})

it('filters a reversed payment in the displayed and exported settlement with the proper negative amount',async ()=>{
  const common={version:1 as const,id:crypto.randomUUID(),date:'2026-11-11',note:''}
  const bill=post({...common,kind:'bill',billType:'electricity',category:'home',amountMinor:'10000',dueDate:'2026-11-24'})
  const payment=post({...common,id:crypto.randomUUID(),kind:'billPay',wallet:'cash',amountMinor:'1300',
    obligationId:bill.command.id,date:'2026-11-18',note:'First attempt'},bill)
  const reversal=post({...common,id:crypto.randomUUID(),kind:'reversal',originalId:payment.command.id,date:'2026-11-20',
    note:'Cancelled settlement'},payment)
  const current=post({...common,id:crypto.randomUUID(),kind:'billPay',wallet:'bank',amountMinor:'2300',
    obligationId:bill.command.id,date:'2026-11-22',note:'Bank transfer'},bill)
  const onAction=vi.fn()
  render(<HouseholdPanel entries={[current,reversal,payment,bill]} day={date} language="en" screen="bills"
    group="electricity" onAction={onAction} onGroup={()=>{}}/>)
  expect(screen.getByText(/Outstanding.*77[.]00/u)).toBeVisible()
  const filters=screen.getByRole('searchbox')
  fireEvent.change(screen.getByLabelText('From date'),{target:{value:'2026-11-19'}})
  fireEvent.change(screen.getByLabelText('Through date'),{target:{value:'2026-11-20'}})
  expect(screen.queryByText('First attempt')).toBeNull()
  expect(screen.queryByText('Bank transfer')).toBeNull()
  expect(screen.getByText('Cancelled settlement')).toBeVisible()
  fireEvent.click(screen.getByRole('button',{name:'Print'}))
  await waitFor(()=>expect(exportStatement).toHaveBeenLastCalledWith(expect.objectContaining({
    from:'2026-11-19',to:'2026-11-20',
    rows:[expect.arrayContaining(['2026-11-20','−₹13.00'])],
  }),'print'))
  fireEvent.change(filters,{target:{value:'no match'}})
  expect(screen.getByRole('button',{name:'Download settlement CSV'})).toBeDisabled()
  expect(screen.getByRole('button',{name:'Print'})).toBeDisabled()
  expect(onAction).not.toHaveBeenCalled()
  fireEvent.change(filters,{target:{value:''}})
  fireEvent.change(screen.getByLabelText('From date'),{target:{value:''}})
  fireEvent.change(screen.getByLabelText('Through date'),{target:{value:''}})
  const attempted=screen.getByText('First attempt').closest('li')!
  expect(within(attempted).queryByRole('button',{name:'Reverse entry'})).toBeNull()
  fireEvent.click(within(attempted).getByRole('button',{name:'Record corrected entry'}))
  expect(onAction).toHaveBeenLastCalledWith({kind:'billPay',obligationId:bill.command.id,correctionOf:payment.command.id})
})

it('keeps cancelled bills separated from payable bills and exposes only the correct authorized action',()=>{
  const common={version:1 as const,id:crypto.randomUUID(),date:'2026-11-11',note:'Original rent'}
  const bill=post({...common,kind:'bill',billType:'rent',category:'home',amountMinor:'50000',dueDate:'2026-11-18'})
  const reversal=post({...common,id:crypto.randomUUID(),kind:'reversal',date:'2026-11-13',originalId:bill.command.id},bill)
  const onAction=vi.fn()
  render(<HouseholdPanel entries={[reversal,bill]} day={date} language="en" screen="bills" group="rentEmi"
    onAction={onAction} onGroup={()=>{}}/>)
  expect(screen.queryByRole('button',{name:'Pay bill'})).toBeNull()
  fireEvent.click(screen.getByRole('button',{name:'Record corrected entry'}))
  expect(onAction).toHaveBeenCalledExactlyOnceWith({kind:'bill',correctionOf:bill.command.id})
  fireEvent.change(screen.getByLabelText('Bill month'),{target:{value:'2026-10'}})
  expect(screen.getByText('No bills for this month.')).toBeVisible()
  expect(screen.queryByRole('button',{name:'Record corrected entry'})).toBeNull()
})

it('R7 separates bill overview, recorded bills and monthly series actions by exact identity',()=>{
 const common={version:1 as const,date:'2026-11-07',note:'',billType:'rent' as const,category:'home' as const}
 const series=post({...common,id:crypto.randomUUID(),kind:'billSeries',amountMinor:'30000',dueDate:'2026-11-08',anchorDay:8})
 const rent=post({...common,id:crypto.randomUUID(),kind:'bill',amountMinor:'7500',dueDate:'2026-11-08',note:'Selected rent'})
 const sibling=post({...common,id:crypto.randomUUID(),kind:'bill',amountMinor:'5000',dueDate:'2026-11-09',note:'Other rent'})
 const onAction=vi.fn()
 function View(){
  const [group,setGroup]=useState<BillGroup>()
  return <HouseholdPanel entries={[rent,sibling,series]} day={date} language="en" screen="bills" group={group} onGroup={setGroup} onAction={onAction}/>
 }
 render(<View/>)
 const monthly=screen.getByText('Monthly bills').closest('summary')!
 fireEvent.click(monthly)
 expect(monthly.closest('details')).toHaveAttribute('open')
 expect(monthly).toHaveTextContent('₹125.00')
 expect(onAction).not.toHaveBeenCalled()
 fireEvent.click(screen.getByRole('button',{name:'Record bill'}))
 fireEvent.click(screen.getByRole('button',{name:'Set up monthly bill'}))
 fireEvent.click(screen.getByRole('button',{name:'Create this month’s bill'}))
 expect(onAction.mock.calls).toEqual([[{kind:'bill'}],[{kind:'billSeries'}],[{kind:'billOccurrence',seriesId:series.command.id}]])
 fireEvent.click(screen.getByRole('button',{name:/Selected rent/}))
 expect(screen.getByText('Selected rent',{exact:false})).toBeVisible()
 expect(screen.queryByText('Other rent',{exact:false})).toBeNull()
 fireEvent.click(screen.getByRole('button',{name:'Reverse entry'}))
 expect(onAction).toHaveBeenLastCalledWith({kind:'reversal',originalId:rent.command.id,offWallet:true})
})

it('acceptance reverses only the targeted recorded bill payment, not its parent bill',()=>{
 const common={version:1 as const,date:'2026-11-11',note:'',id:crypto.randomUUID()}
 const bill=post({...common,kind:'bill',billType:'electricity',category:'home',amountMinor:'10000',dueDate:'2026-11-24'})
 const payment=post({...common,id:crypto.randomUUID(),kind:'billPay',wallet:'bank',amountMinor:'2300',
    obligationId:bill.command.id,date:'2026-11-22',note:'Selected bank settlement'},bill)
 const onAction=vi.fn()
 render(<HouseholdPanel entries={[payment,bill]} day={date} language="en" screen="bills"
    group="electricity" onAction={onAction} onGroup={()=>{}}/>)
 expect(screen.getByText(/Outstanding.*77[.]00/u)).toBeVisible()
 const row=screen.getByText('Selected bank settlement').closest('li')!
 fireEvent.click(within(row).getByRole('button',{name:'Reverse entry'}))
 expect(onAction).toHaveBeenCalledExactlyOnceWith({kind:'reversal',originalId:payment.command.id})
 expect(screen.getByText(/Outstanding.*77[.]00/u)).toBeVisible()
})

it('keeps compact controls on the exact eligible row and the full export on the exact party', async () => {
  const records = fixture()
  const partial = postHousehold({ kind: 'loanRepay', version: 1, id: crypto.randomUUID(),
    obligationId: records[0].command.id, wallet: 'bank', amountMinor: '500', date: '2026-11-21', note: 'Bank receipt' }, records, date)
  const other = postHousehold({ kind: 'borrow', version: 1, id: crypto.randomUUID(), personId: records[3].command.id,
    wallet: 'cash', amountMinor: '9999', date: '2026-11-22', note: 'Other party only' }, records, date)
  const onPersonEdit = vi.fn(), onPersonDelete = vi.fn()
  render(<HouseholdPanel entries={[other, partial, ...records]} day={date} language="en" screen="people"
    onAction={vi.fn()} onGroup={vi.fn()} onPersonEdit={onPersonEdit} onPersonDelete={onPersonDelete}/>)
  fireEvent.click(screen.getByRole('button', { name: /Anna Seller.*32[.]00/ }))
  const table = screen.getByRole('table')
  const settlement = within(table).getByRole('row', { name: /21\/11\/26 Bank.*5[.]00/ })
  expect(settlement).not.toHaveTextContent('Bank receipt')
  expect(table).not.toHaveTextContent('₹32.00')
  expect(within(table).queryByRole('row', { name: /22\/11\/26/ })).toBeNull()
  const blocked = within(table).getByRole('row', { name: /20\/11\/26 Cash/ })
  expect(within(blocked).getByRole('button', { name: 'Edit' })).toBeDisabled()
  expect(within(blocked).getByRole('button', { name: 'Delete' })).toBeDisabled()
  fireEvent.click(within(settlement).getByRole('button', { name: 'Edit' }))
  fireEvent.click(within(settlement).getByRole('button', { name: 'Delete' }))
  expect(onPersonEdit).toHaveBeenCalledExactlyOnceWith(partial.command)
  expect(onPersonDelete).toHaveBeenCalledExactlyOnceWith(partial.command)
  fireEvent.click(screen.getByRole('button', { name: 'Print' }))
  await waitFor(() => expect(exportStatement).toHaveBeenLastCalledWith(expect.objectContaining({
    name: 'Anna Seller', from: '2026-10-15', to: date,
    rows: [
      ['2026-10-15', expect.stringContaining('October principal'), '—', '₹25.00', '₹25.00'],
      ['2026-11-20', expect.stringContaining('November principal'), '—', '₹12.00', '₹37.00'],
      ['2026-11-21', expect.stringContaining('Bank receipt'), '₹5.00', '—', '₹32.00'],
    ],
    totals: ['Received: ₹5.00', 'Paid: ₹37.00', 'Closing balance: ₹32.00', expect.stringContaining('Balance:')],
  }), 'print'))
})

it('uses the resolved account name for all three outputs, not on the phone statement', async () => {
  const reader = vi.fn().mockResolvedValue('Synthetic Account Owner')
  const popup = vi.spyOn(window, 'open').mockReturnValue(null)
  render(<HouseholdPanel entries={fixture()} day={date} language="en" screen="people"
    onAction={vi.fn()} onGroup={vi.fn()} readStatementIssuer={reader}/>)
  fireEvent.click(screen.getByRole('button', { name: /Anna Seller/ }))
  expect(screen.queryByText('Synthetic Account Owner')).toBeNull()
  expect(reader).not.toHaveBeenCalled()
  const document = expect.objectContaining({
    name: 'Anna Seller',
    statementHeading: { issuer: 'Synthetic Account Owner', partyLabel: 'Party statement' },
  })
  for (const [label, kind] of [['Download PDF', 'pdf'], ['Share statement', 'share'], ['Print', 'print']]) {
    const button = screen.getByRole('button', { name: label })
    await waitFor(() => expect(button).toBeEnabled())
    fireEvent.click(button)
    await waitFor(() => expect(exportStatement).toHaveBeenLastCalledWith(document, kind, null, expect.any(AbortSignal)))
  }
  expect(screen.queryByText('Synthetic Account Owner')).toBeNull()
  popup.mockRestore()
})
it('does not start a document output if the selected party closes while resolving the account', async () => {
  exportStatement.mockClear()
  let finish: (name: string) => void = () => {}
  const reader = vi.fn(() => new Promise<string>(done => { finish = done }))
  render(<HouseholdPanel entries={fixture()} day={date} language="en" screen="people"
    onAction={vi.fn()} onGroup={vi.fn()} readStatementIssuer={reader}/>)
  fireEvent.click(screen.getByRole('button', { name: /Anna Seller/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Share statement' }))
  await waitFor(() => expect(reader).toHaveBeenCalled())
  fireEvent.click(screen.getByRole('button', { name: 'People' }))
  finish('Stale account')
  expect(reader.mock.calls).toHaveLength(1)
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(exportStatement).not.toHaveBeenCalled()
})
