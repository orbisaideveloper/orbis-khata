import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LedgerExplorer } from './LedgerExplorer';
import {BookServicesContext,type BookServices} from '../books-services';
import {defaultSettings} from './workspace-contract';
const api = vi.hoisted(() => ({ report: vi.fn(), expenseReport: vi.fn(), inventoryReport: vi.fn() }));
vi.mock('./api', () => ({ requestKhata: vi.fn().mockResolvedValue(null), report: api.report, expenseReport: api.expenseReport }));
vi.mock('../inventory/api', () => ({ inventoryReport: api.inventoryReport }));
const parties = [{ id: 'p', name: 'Customer One', kind: 'customer' as const, receivable: '10000', payable: '0' }, { id: 'x', name: 'Landlord', kind: 'expense' as const, receivable: '0', payable: '0' }];
const entry = { id: 'charge', effective_date: '2026-10-25', kind: 'charge', category: 'Rent', payee: 'Landlord', amount: '10000', method: null, parent_id: null, reverses_id: null, reference: 'B1', note: 'Ledger note', reversed: false, bill_lines: [{ description: 'Room rent', quantity: '1000000', unit: '', rate: '10000', unit_rate: '100' }] };
const expenses = { balances: {}, categories: [{ name: 'Rent', amount: '10000' }, { name: 'Empty', amount: '0' }], bills: [{ id: 'charge', effective_date: '2026-10-25', category: 'Rent', payee: 'Landlord', amount: '10000', due: '5000' }], entries: [entry, { ...entry, id: 'payment', kind: 'payment', bill_lines: [{ description: 'Legacy price', quantity: '1000000', unit: '', rate: '10000' }], reversed: true }, { ...entry, id: 'reversal', kind: 'reversal', bill_lines: undefined }], count: 3 };
const line = { item: 'i', warehouse: 'w', to: null, quantity: '1000000', rate: '10000', unit_rate: '100' };
const inventory = { items: [{ id: 'i', code: 'M1', name: 'Milk', unit: 'litre' }, { id: 'empty', code: '', name: 'Empty item', unit: 'piece' }], warehouses: [{ id: 'w', name: 'Main', code: 'MAIN' }], stocks: [{ item: 'i', warehouse: 'w', opening: '1000000', incoming: '1000000', outgoing: '1000000', closing: '1000000' }], documents: [{ id: 'd', kind: 'purchase', date: '2026-10-25', party_name: 'Supplier', reference: 'P1', lines: [line, { ...line, unit_rate: undefined }] }], count: 1 };
const partyReport = { balances: {}, ledger_balances: { receivable: { opening: '0', closing: '10000' }, payable: { opening: '0', closing: '0' } }, parties, opening_entries: [{ id: 'opening', party_id: 'p', date: '2026-10-01', side: 'due', amount: '5000' }, { id: 'advance', party_id: 'x', date: '2026-10-01', side: 'advance', amount: '1000' }], entries: [{ id: 'voucher', party_id: 'p', party_name: 'Customer One', kind: 'sale', effective_date: '2026-10-25', amount_minor: '5000', debit_account: 'receivable', credit_account: 'sales', reference: 'S1', note: 'Customer purchase', reversed: false }], count: 1, as_of: '2026-10-25' };
beforeEach(() => { api.expenseReport.mockResolvedValue(expenses); api.inventoryReport.mockResolvedValue(inventory); api.report.mockImplementation(async (_c, _f, _t, p) => ({ ...partyReport, opening_entries: partyReport.opening_entries.filter(row => row.party_id === p) })); });
afterEach(() => { cleanup(); vi.resetAllMocks(); });
function mount() { render(<LedgerExplorer company="company" language="en" from="2026-10-01" to="2026-10-25" version={0} parties={parties}/>); }
it('searches party ledgers and displays opening balances and dated transactions', async () => { mount(); fireEvent.click(await screen.findByRole('button', { name: 'Customer One Party' })); expect(await screen.findByText('Customer purchase', { exact: false })).toBeInTheDocument(); expect(screen.getByText(/Previous due/)).toBeInTheDocument(); fireEvent.click(screen.getByRole('button', { name: 'Back to list' })); fireEvent.change(screen.getByRole('combobox', { name: 'Ledger' }), {target:{value:'party'}}); fireEvent.change(screen.getByLabelText('Search by name or item code'), { target: { value: 'missing' } }); expect(screen.getByText('No matching ledgers')).toBeInTheDocument(); fireEvent.change(screen.getByLabelText('Search by name or item code'), { target: { value: 'Customer' } }); expect(screen.getByRole('button', { name: 'Customer One Party' })).toBeInTheDocument(); });
it('shows expense-party openings, linked dues, payments, corrections and exact bill lines', async () => { mount(); fireEvent.click(await screen.findByRole('button', { name: 'Landlord Expense' })); await screen.findByText(/Advance/); expect(screen.getByText(/Room rent/)).toBeInTheDocument(); expect(screen.getByText(/Legacy price/)).toBeInTheDocument(); expect(screen.getAllByText(/50.00/).length).toBeGreaterThan(0); });
it('shows item codes, godown stock and each invoice movement with both rate formats', async () => { mount(); fireEvent.click(await screen.findByRole('button', { name: 'Milk · M1 Item' })); expect(screen.getAllByText('Main').length).toBeGreaterThan(0); expect(screen.getAllByText(/Supplier/)).toHaveLength(2); expect(screen.getByRole('columnheader',{name:'Quantity'})).toBeInTheDocument(); expect(screen.getAllByRole('table')).toHaveLength(2); expect(screen.getAllByText('P1')).toHaveLength(2); fireEvent.click(screen.getByRole('button', { name: 'Back to list' })); fireEvent.click(screen.getByRole('button', { name: 'Empty item Item' })); expect(screen.getByText(/No entries for this period/)).toBeInTheDocument(); });
it('recovers a failed list load and supports empty expense-category ledgers', async () => { api.expenseReport.mockRejectedValueOnce(new Error('offline')); mount(); fireEvent.click(await screen.findByRole('button', { name: 'Retry' })); fireEvent.change(await screen.findByRole('combobox', { name: 'Ledger' }), {target:{value:'expense'}}); fireEvent.click(screen.getByRole('button', { name: 'Empty Expense' })); expect(screen.getByText(/No entries for this period/)).toBeInTheDocument(); });
it('recovers a failed selected-party request instead of silently displaying zero', async () => { api.report.mockRejectedValueOnce(new Error('offline')); mount(); fireEvent.click(await screen.findByRole('button', { name: 'Customer One Party' })); fireEvent.click(await screen.findByRole('button', { name: 'Retry' })); await screen.findByText('Customer purchase', { exact: false }); expect(api.report).toHaveBeenCalledTimes(2); });
it('loads subsequent expense, stock and selected-party pages', async () => { api.expenseReport.mockImplementation(async (_c, _f, _t, offset) => offset ? { ...expenses, count: 51, entries: [{ ...entry, id: 'last', note: 'Expense page two' }] } : { ...expenses, count: 51 }); api.inventoryReport.mockImplementation(async (_c, _f, _t, offset) => offset ? { ...inventory, count: 51, documents: [{ ...inventory.documents[0], id: 'last-stock', reference: 'Stock page two' }] } : { ...inventory, count: 51 }); api.report.mockImplementation(async (_c, _f, _t, _p, offset) => offset ? { ...partyReport, count: 51, entries: [{ ...partyReport.entries[0], id: 'last-voucher', note: 'Party page two' }] } : { ...partyReport, count: 51 }); mount(); fireEvent.click(await screen.findByRole('button', { name: 'Customer One Party' })); await screen.findByText('Party page two', { exact: false }); await waitFor(() => expect(api.inventoryReport).toHaveBeenCalledWith('company', '2026-10-01', '2026-10-25', 50)); });
it('opens a card-selected party without waiting for unrelated stock or expense reports', async () => { render(<LedgerExplorer company="company" language="en" from="2026-10-01" to="2026-10-25" version={0} parties={parties} initialSelection={{ id: 'p', name: 'Customer One', type: 'party' }} onBack={() => { }}/>); await screen.findByText('Customer purchase', { exact: false }); expect(api.expenseReport).not.toHaveBeenCalled(); expect(api.inventoryReport).not.toHaveBeenCalled(); });

it('uses an in-field hint and finds item codes without truncating matching results',async()=>{api.inventoryReport.mockResolvedValue({...inventory,items:Array.from({length:75},(_,n)=>({id:'item'+n,code:'SKU'+n,name:'Product '+n,unit:'kg'}))});mount();const input=await screen.findByPlaceholderText('Search by name or item code');fireEvent.change(input,{target:{value:'Product'}});expect(screen.getAllByRole('button',{name:/Product .* Item/})).toHaveLength(75);fireEvent.change(input,{target:{value:'SKU74'}});expect(screen.getByRole('button',{name:'Product 74 · SKU74 Item'})).toBeInTheDocument();expect(screen.queryByRole('button',{name:'Product 0 · SKU0 Item'})).not.toBeInTheDocument();});

it.each(['party','expense'] as const)('acceptance %s ledger rereads only the selected date range after an exact confirmed correction',async type=>{
 vi.spyOn(window,'confirm').mockReturnValue(true)
 const company='company', from='2026-10-01',to='2026-10-25'
 const selected=type==='party'?'p':'x'
 const target=type==='party'?'voucher':'charge'
 const ref=type==='party'?'S1':'B1'
 const operation=type==='party'?'report':'expense-report'
 const calls=vi.fn(async (op:string,p:Record<string,unknown>):Promise<unknown>=>{
  if(op==='report')return {...partyReport,opening_entries:partyReport.opening_entries.filter(row=>row.party_id===p.party)}
  if(op==='expense-report')return expenses
  if(op==='inventory-report')return inventory
  if(p.action==='settings')return defaultSettings()
  if(p.action==='detail'){
   if(p.id==='voucher')return {voucher:partyReport.entries[0],bill:null,payments:[],account:'cash'}
   if(p.id==='charge')return {expense:{...entry,company,date:entry.effective_date,parent:null},lines:null}
  }
  if(p.action==='correct')return {ok:true}
  return []
 })
 const services={request:calls} as unknown as BookServices
 try{
  render(<BookServicesContext.Provider value={services}><LedgerExplorer company={company} language="en" from={from} to={to} version={0} parties={parties}
   initialSelection={{id:selected,name:type==='party'?'Customer One':'Landlord',type,...(type==='expense'?{payee:'Landlord',partyId:selected}:{})}}/></BookServicesContext.Provider>)
  fireEvent.click(await screen.findByRole('button',{name:'Delete: '+ref}))
  const dialog=await screen.findByRole('dialog',{name:type==='party'?'Entry details':'Expense details'})
  await within(dialog).findByText(type==='party'?'Customer One':'Landlord')
  const reads=calls.mock.calls.filter(([op])=>op===operation).length
  fireEvent.click(within(dialog).getByRole('button',{name:'Delete'}))
  await waitFor(()=>expect(calls.mock.calls.filter(([op])=>op===operation)).toHaveLength(reads+1))
  expect(calls.mock.calls.filter(([,p])=>p.action==='correct')).toEqual([
   ['workspace',expect.objectContaining({company,action:'correct',target,replacement:null})],
  ])
  expect(calls.mock.calls.filter(([op])=>op===operation).map(([,p])=>p)).toEqual(
   Array.from({length:reads+1},()=>({company,from,to,offset:0,...(type==='party'?{party:selected}:{})})),
  )
  expect(window.confirm).toHaveBeenCalledTimes(2)
  expect(screen.queryByRole('dialog')).toBeNull()
 }finally{vi.restoreAllMocks()}
})


it.each(['date range', 'company'] as const)('stops paging an abandoned %s without showing stale partial reports', async scope => {
    let finish!: (report: typeof expenses) => void;
    const held = new Promise<typeof expenses>(resolve => { finish = resolve; });
    const previous = {company:'company', to:'2026-10-24'};
    const current = scope === 'company' ? {...previous, company:'another-company'} : {...previous, to:'2026-10-25'};
    const isOld = (company:string,to:string) => company === previous.company && to === previous.to;
    api.expenseReport.mockImplementation(async (company, _from, to, offset) =>
        isOld(company,to) ? offset ? {...expenses, count:151} : held : expenses);
    const from = '2026-10-01';
    const args = {language:'en' as const, from, version:0, parties};
    const view = render(<LedgerExplorer {...args} {...previous}/>);
    await waitFor(() => expect(api.expenseReport).toHaveBeenCalledWith(previous.company, from, previous.to, 0));
    view.rerender(<LedgerExplorer {...args} {...current}/>);
    expect(await screen.findByRole('button', {name:'Customer One Party'})).toBeInTheDocument();
    expect(api.expenseReport).toHaveBeenCalledWith(current.company, from, current.to, 0);
    await act(async () => finish({...expenses, count:151}));
    expect(api.expenseReport.mock.calls.filter(([company, ,to]) => isOld(company,to)).map(([, , , offset]) => offset)).toEqual([0]);
    expect(screen.queryByRole('button', {name:'Retry'})).not.toBeInTheDocument();
    expect(screen.getByRole('button', {name:'Customer One Party'})).toBeInTheDocument();
});
it('retains exact payee and category deduplication and visible selection order', async () => {
  const sameNameCustomer = { ...parties[0], id: 'same-name', name: 'New Payee' }
  api.expenseReport.mockResolvedValue({
    ...expenses,
    categories: [{ name: 'Rent › Utilities', amount: '50' }, { name: 'Rent', amount: '10000' }, { name: 'Travel › Bus', amount: '5' }],
    entries: [entry, { ...entry, id: 'payee-1', payee: 'New Payee' }, { ...entry, id: 'payee-2', payee: 'New Payee' },
      { ...entry, id: 'payee-case', payee: 'landlord' }, { ...entry, id: 'no-payee', payee: '' }], count: 5,
  })
  render(<LedgerExplorer company="company" language="en" from="2026-10-01" to="2026-10-25" version={0} parties={[...parties,sameNameCustomer]}/>)
  const ledger = await screen.findByRole('region', { name:'Ledger' })
  await within(ledger).findByRole('button', { name:'New Payee Expense' })
  const names = within(ledger).getAllByRole('button').map(button => button.querySelector('strong')!.textContent)
  expect(names).toEqual(['Customer One','Landlord','New Payee','New Payee','landlord','Travel','Rent › Utilities','Rent','Travel › Bus','Milk · M1','Empty item'])
  fireEvent.change(within(ledger).getByRole('combobox', { name:'Ledger' }), { target:{value:'expense'} })
  fireEvent.change(within(ledger).getByRole('searchbox'), { target:{value:'  LANDLORD  '} })
  expect(within(ledger).getAllByRole('button').map(button => button.querySelector('strong')!.textContent)).toEqual(['Landlord','landlord'])
})
