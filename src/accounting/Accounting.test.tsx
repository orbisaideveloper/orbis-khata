import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Accounting } from './Accounting';
import {BookServicesContext,type BookServices} from '../books-services';
import {defaultSettings} from './workspace-contract';
import type { Command, Report } from './model';
const api = vi.hoisted(() => ({ requestKhata: vi.fn().mockResolvedValue(null), expenseReport: vi.fn(), postExpense: vi.fn(), companies: vi.fn(), report: vi.fn(), createRecord: vi.fn(), post: vi.fn(), rejected: vi.fn() }));
vi.mock('./api', () => api);
const inventory=vi.hoisted(()=>({inventoryReport:vi.fn(),postInventory:vi.fn()}));
vi.mock('../inventory/api',()=>inventory);
const base: Report = {
    balances: { receivable: { opening: '0', closing: '-20000', movement: '-20000' }, sales: { opening: '0', closing: '-100000', movement: '-100000' }, cash: { opening: '0', closing: '120000', movement: '120000' } },
    ledger_balances: { receivable: { opening: '0', closing: '-20000' } },
    parties: [{ id: 'p', name: 'Customer One', kind: 'customer', receivable: '-20000', payable: '0' }, { id: 's', name: 'Supplier Two', kind: 'supplier', receivable: '0', payable: '0' }],
    entries: [], count: 0, as_of: '',
};
beforeEach(() => {
    api.expenseReport.mockResolvedValue({ balances: {}, categories: [], bills: [], entries: [], count: 0 });
    vi.resetAllMocks();
    api.requestKhata.mockResolvedValue(null);
    api.expenseReport.mockResolvedValue({ balances: {}, categories: [], bills: [], entries: [], count: 0 });
    sessionStorage.clear();
    api.companies.mockResolvedValue([{ id: 'c', name: 'Shop' }, { id: 'other', name: 'Other shop' }]);
    api.report.mockResolvedValue(structuredClone(base));
    api.post.mockResolvedValue(undefined);
    inventory.inventoryReport.mockResolvedValue({items:[],warehouses:[],stocks:[],documents:[],count:0});
    inventory.postInventory.mockResolvedValue(undefined);
});
afterEach(cleanup);
async function startReceipt() {
    render(<Accounting userId="u" language="en"/>);
    fireEvent.click(await screen.findByRole('button', { name: 'Receive money' }));
    const form = screen.getByLabelText('Amount (INR)').closest('form')!;
    fireEvent.change(within(form).getByLabelText('Party'), { target: { value: 'p' } });
    fireEvent.change(within(form).getByLabelText('Amount (INR)'), { target: { value: '1200' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Review entry' }));
}
it('shows actual customer advances, not invented receivables', async () => {
    render(<Accounting userId="u" language="en"/>);
    const label = await screen.findByText('Customer advances');
    expect(label.textContent).toContain('₹200.00');
    expect(screen.getByText('Customer dues', { selector: '.books-metric > span' }).parentElement?.textContent).toContain('₹0.00');
});
it('requires confirmation; retries identical payload after an uncertain failure', async () => {
    api.post.mockRejectedValueOnce(new Error('connection')).mockResolvedValueOnce(undefined);
    await startReceipt();
    expect(api.post).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Company')).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm & save' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    await screen.findByText('Saved successfully.');
    expect(api.post).toHaveBeenCalledTimes(2);
    expect(api.post.mock.calls[0][0]).toEqual(api.post.mock.calls[1][0]);
    expect(api.post.mock.calls[0][0]).toMatchObject({ company: 'c', party: 'p', kind: 'receipt', amount: '120000', method: 'cash' });
    expect(sessionStorage.getItem('khata-pending-v1:u')).toBeNull();
});
it('cancelled confirmation never posts', async () => {
    await startReceipt();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(api.post).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByLabelText('Company')).not.toBeDisabled());
});
it('restores pending payload after reload, only for its owner and company', async () => {
    const command: Command = { id: 'retry-id', company: 'other', party: 'p', kind: 'receipt', date: '2026-09-21', amount: '120000', method: 'bank', reference: '', note: '', reverses: null };
    sessionStorage.setItem('khata-pending-v1:u', JSON.stringify(command));
    render(<Accounting userId="u" language="en"/>);
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    await screen.findByText('Saved successfully.');
    expect(api.post).toHaveBeenCalledWith(command);
    expect(screen.getByLabelText('Company')).toHaveValue('other');
});
it('does not load a different users pending voucher', async () => {
    sessionStorage.setItem('khata-pending-v1:someone-else', JSON.stringify({ id: 'x', company: 'other', party: 'p', kind: 'sale', amount: '100' }));
    render(<Accounting userId="u" language="en"/>);
    await screen.findByText('ORBIS / Shop');
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
});
it('does not treat a failed report refresh as a failed save', async () => {
    await startReceipt();
    api.report.mockRejectedValueOnce(new Error('network'));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm & save' }));
    await screen.findByText('Saved successfully.');
    await screen.findByText('Could not load the books. Check your connection and retry.');
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem('khata-pending-v1:u')).toBeNull();
});
it('hides stale company values while the next company loads', async () => {
    render(<Accounting userId="u" language="en"/>);
    await screen.findByText('Customer advances');
    api.report.mockReturnValueOnce(new Promise(() => { }));
    fireEvent.change(screen.getByLabelText('Company'), { target: { value: 'other' } });
    expect(screen.queryByText('Customer advances')).toBeNull();
});
it('allows correction after a definite database rejection without retrying a new ID automatically', async () => {
    api.rejected.mockReturnValue(true);
    api.post.mockRejectedValueOnce({ code: 'P0001' });
    await startReceipt();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm & save' }));
    await screen.findByText(/This entry was rejected/);
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByLabelText('Amount (INR)')).toHaveValue('1200.00');
    expect(sessionStorage.getItem('khata-pending-v1:u')).toBeNull();
});
it.each([
    ['Sale', 'sale', 'p'], ['Purchase', 'purchase', 's'], ['Pay money', 'payment', 's'],
])('reviews %s with the eligible party and exact paise before posting', async (label, kind, party) => {
    render(<Accounting userId="u" language="en"/>);
    fireEvent.click(await screen.findByRole('button', { name: label }));
    const form = screen.getByLabelText('Amount (INR)').closest('form')!;
    const field = within(form).getByLabelText('Party');
    expect(within(field).queryByRole('option', { name: party === 'p' ? 'Supplier Two' : 'Customer One' })).toBeNull();
    fireEvent.change(field, { target: { value: party } });
    fireEvent.change(within(form).getByLabelText('Amount (INR)'), { target: { value: '1234.56' } });
    fireEvent.change(within(form).getByLabelText('Bill / reference'), { target: { value: ' B-42 ' } });
    fireEvent.change(within(form).getByLabelText('Note / reversal reason'), { target: { value: ' settlement ' } });
    if (kind === 'payment') {
        fireEvent.change(within(form).getByLabelText('Paid into / from'), { target: { value: 'bank' } });
    }
    fireEvent.submit(form);
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm & save' }));
    await screen.findByText('Saved successfully.');
    expect(api.post).toHaveBeenCalledWith(expect.objectContaining({ company: 'c', party, kind, amount: '123456', reference: 'B-42', note: 'settlement', method: kind === 'payment' ? 'bank' : 'cash' }));
});
it('rejects invalid amounts and allows abandoning an unsaved form', async () => {
    render(<Accounting userId="u" language="en"/>);
    fireEvent.click(await screen.findByRole('button', { name: 'Sale' }));
    const form = screen.getByLabelText('Amount (INR)').closest('form')!;
    fireEvent.change(within(form).getByLabelText('Amount (INR)'), { target: { value: '1.001' } });
    fireEvent.submit(form);
    expect(screen.getByText(/valid positive amount/, { selector: 'output' })).toBeVisible();
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.click(within(form).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByLabelText('Amount (INR)')).toBeNull();
    expect(api.expenseReport).not.toHaveBeenCalled();
});
it('keeps date, party and pagination filters within the selected company', async () => {
    api.report.mockResolvedValue({ ...base, count: 51 });
    render(<Accounting userId="u" language="en"/>);
    fireEvent.click(await screen.findByRole('button', { name: 'Next' }));
    await waitFor(() => expect(api.report.mock.lastCall?.[4]).toBe(50));
    fireEvent.click(await screen.findByRole('button', { name: 'Previous' }));
    await waitFor(() => expect(api.report.mock.lastCall?.[4]).toBe(0));
    fireEvent.click(screen.getByRole('button',{name:'Custom'}));
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-01-01' } });
    await screen.findByText('Customer advances');
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-01-31' } });
    fireEvent.click(screen.getByRole('button', { name: 'Parties' }));
    fireEvent.click(await screen.findByRole('button', { name: /Customer One/ }));
    await waitFor(() => expect(api.report).toHaveBeenLastCalledWith('c', '2026-01-01', '2026-01-31', 'p', 0));
    fireEvent.change(await screen.findByLabelText('Party'), { target: { value: 's' } });
    await waitFor(() => expect(api.report.mock.lastCall?.[3]).toBe('s'));
    await screen.findByText('Customer advances');
    const calls = api.report.mock.calls.length;
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-02-01' } });
    expect(await screen.findByText(/valid date range/, { selector: 'output' })).toBeVisible();
    expect(api.report).toHaveBeenCalledTimes(calls);
    fireEvent.click(screen.getByRole('button',{name:'Custom'}));
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-01-01' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Refresh' }));
    await screen.findByText('Customer advances');
    expect(api.report.mock.lastCall?.[0]).toBe('c');
});
it('retries party creation with the same identity and refreshes only these books', async () => {
    api.createRecord.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ id: 'new', name: 'Trader' });
    render(<Accounting userId="u" language="en"/>);
    fireEvent.click(await screen.findByRole('button', { name: 'Parties' }));
    fireEvent.click(await screen.findByRole('button', { name: /Add party/ }));
    fireEvent.change(screen.getByLabelText('Party name'), { target: { value: ' Trader ' } });
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'both' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.queryByLabelText('Party name')).toBeNull());
    expect(api.createRecord.mock.calls[0]).toEqual(api.createRecord.mock.calls[1]);
    expect(api.createRecord).toHaveBeenCalledWith('khata_parties', expect.objectContaining({ company_id: 'c', name: 'Trader', kind: 'both' }));
    await waitFor(() => expect(api.report).toHaveBeenCalledTimes(2));
    fireEvent.click(await screen.findByRole('button', { name: /Add party/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByLabelText('Party name')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /New company/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByLabelText('Company name')).toBeNull();
});
it('blocks posting when recovery storage fails and warns before leaving a pending review', async () => {
    await startReceipt();
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    const storage = vi.spyOn(Object.getPrototypeOf(sessionStorage), 'setItem').mockImplementation(() => { throw new Error('quota'); });
    try {
        fireEvent.click(screen.getByRole('button', { name: 'Confirm & save' }));
        expect(storage).toHaveBeenCalledOnce();
        expect(screen.getByText(/Browser storage is unavailable/, { selector: 'output' })).toBeVisible();
        expect(api.post).not.toHaveBeenCalled();
    }
    finally {
        storage.mockRestore();
    }
});
it.each(['{broken', '{"kind":"sale"}', '%invalid'])('ignores malformed pending data: %s', async (raw) => {
    sessionStorage.setItem('khata-pending-v1:u', raw);
    render(<Accounting userId="u" language="en"/>);
    expect(await screen.findByRole('button', { name: 'Receive money' })).toBeEnabled();
    expect(screen.getByLabelText('Company')).toBeEnabled();
});
it('reviews a correction with the original amount and voucher identity', async () => {
    api.report.mockResolvedValue({ ...base, entries: [{ id: 'original', party_id: 'p', party_name: 'Customer One', kind: 'sale', effective_date: '2026-01-01', amount_minor: '10000', debit_account: 'receivable', credit_account: 'sales', reference: 'B-1', note: 'original bill', reversed: false }], count: 1 });
    render(<Accounting userId="u" language="en"/>);
    fireEvent.click(await screen.findByRole('button', { name: 'Reverse' }));
    expect(screen.queryByLabelText('Amount (INR)')).toBeNull();
    fireEvent.change(screen.getByLabelText('Note / reversal reason'), { target: { value: 'Wrong date' } });
    fireEvent.click(screen.getByRole('button', { name: 'Review entry' }));
    expect(api.post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm & save' }));
    await screen.findByText('Saved successfully.');
    expect(api.post).toHaveBeenCalledWith(expect.objectContaining({ kind: 'reversal', reverses: 'original', amount: '10000', party: 'p', note: 'Wrong date' }));
});
it('encodes user text in recovery storage and preserves exact retry after reload', async () => {
    api.post.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(undefined);
    await startReceipt();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const form = screen.getByLabelText('Amount (INR)').closest('form')!;
    const note = 'বাংলা নোট — भुगतान ₹1200; ref ABC-1';
    fireEvent.change(within(form).getByLabelText('Note / reversal reason'), { target: { value: note } });
    fireEvent.submit(form);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm & save' }));
    await screen.findByRole('button', { name: 'Retry' });
    const stored = sessionStorage.getItem('khata-pending-v1:u')!;
    expect(stored).not.toContain('<img');
    expect(JSON.parse(decodeURIComponent(stored))).toMatchObject({ note });
    expect(document.querySelector('img')).toBeNull();
    const posted = api.post.mock.calls[0][0];
    cleanup();
    render(<Accounting userId="u" language="en"/>);
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    await screen.findByText('Saved successfully.');
    expect(api.post.mock.calls[1][0]).toEqual(posted);
});
it.each(['Note / reversal reason', 'Bill / reference'])('refuses markup in %s before storing or posting a voucher', async (label) => {
    await startReceipt();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const form = screen.getByLabelText('Amount (INR)').closest('form')!;
    fireEvent.change(within(form).getByLabelText(label), { target: { value: '<img src=x onerror=alert(1)>' } });
    fireEvent.submit(form);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm & save' }));
    expect(screen.getByText(/Use plain text/, { selector: 'output' })).toBeVisible();
    expect(sessionStorage.getItem('khata-pending-v1:u')).toBeNull();
    expect(api.post).not.toHaveBeenCalled();
    expect(document.querySelector('img')).toBeNull();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeEnabled();
});
it('separates parties from the ledger and preserves Expense as its own party type', async () => {
    api.createRecord.mockResolvedValue({ id: 'expense', name: 'Electricity' });
    render(<Accounting userId="u" language="en"/>);
    fireEvent.click(await screen.findByRole('button', { name: 'Parties' }));
    expect(screen.queryByRole('button', { name: 'Receive money' })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: /Add party/ }));
    fireEvent.change(screen.getByLabelText('Party name'), { target: { value: 'Electricity' } });
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'expense' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(api.createRecord).toHaveBeenCalledWith('khata_parties', expect.objectContaining({ kind: 'expense', name: 'Electricity' })));
});
it('does not send unsupported expense-contact writes from the isolated preview', async () => {
    vi.stubEnv('VITE_KHATA_PREVIEW', 'true');
    try {
        render(<Accounting userId="u" language="en"/>);
        fireEvent.click(await screen.findByRole('button', { name: 'Parties' }));
        fireEvent.click(await screen.findByRole('button', { name: /Add party/ }));
        fireEvent.change(screen.getByLabelText('Party name'), { target: { value: 'Electricity' } });
        fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'expense' } });
        expect(screen.getByRole('button', { name: 'Create' })).toBeDisabled();
        fireEvent.submit(screen.getByLabelText('Party name').closest('form')!);
        expect(api.createRecord).not.toHaveBeenCalled();
    }
    finally {
        vi.unstubAllEnvs();
    }
});

it('retries the failed company load for the same owner before reading any ledger', async () => {
    api.companies.mockRejectedValueOnce(new Error('offline'));
    render(<Accounting userId="u" language="en"/>);
    const retry = await screen.findByRole('button', { name: 'Retry' });
    expect(api.companies).toHaveBeenCalledExactlyOnceWith('u');
    expect(api.report).not.toHaveBeenCalled();
    fireEvent.click(retry);
    await screen.findByText('ORBIS / Shop');
    expect(api.companies.mock.calls).toEqual([['u'], ['u']]);
    expect(screen.getByLabelText('Company')).toHaveValue('c');
    expect(api.post).not.toHaveBeenCalled();
});

it('keeps a cancelled demo party rename out of both the master store and financial posting', async () => {
    const demoStore = await import('../demo/store');
    const edit = vi.spyOn(demoStore, 'editDemoParty').mockImplementation(() => {});
    vi.stubEnv('VITE_KHATA_DEMO', 'true');
    try {
        render(<Accounting userId="u" language="en"/>);
        fireEvent.click(await screen.findByRole('button', { name: 'Parties' }));
        const party = (await screen.findByRole('button', { name: /Customer One/u })).parentElement!;
        fireEvent.click(within(party).getByRole('button', { name: 'Edit' }));
        expect(screen.getByLabelText('Party name')).toHaveValue('Customer One');
        fireEvent.change(screen.getByLabelText('Party name'), { target: { value: 'Cancelled name' } });
        fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
        expect(screen.queryByLabelText('Party name')).toBeNull();
        expect(edit).not.toHaveBeenCalled();
        fireEvent.click(within(party).getByRole('button', { name: 'Edit' }));
        const input = screen.getByLabelText('Party name');
        expect(input).toHaveValue('Customer One');
        fireEvent.change(input, { target: { value: ' New trading name ' } });
        fireEvent.click(within(input.closest('form')!).getByRole('button', { name: 'Confirm & save' }));
        await waitFor(() => expect(edit).toHaveBeenCalledExactlyOnceWith('p', ' New trading name '));
        expect(screen.queryByLabelText('Party name')).toBeNull();
        expect(api.post).not.toHaveBeenCalled();
    } finally {
        edit.mockRestore();
        vi.unstubAllEnvs();
    }
});

it('R7 opens exact historical voucher identifiers without posting or exposing another company entry',async()=>{
 const entry={id:'VOUCHER-SCOPED-018',party_id:'p',party_name:'Customer One',kind:'receipt' as const,effective_date:'2026-10-15',amount_minor:'5500',debit_account:'cash' as const,credit_account:'receivable' as const,reference:'OCT-018',note:'Scoped fixture',reversed:false}
 api.report.mockImplementation(async(company:string)=>company==='c'?{...base,entries:[entry],count:1}:{...base,entries:[],count:0})
 render(<Accounting userId="u" language="en"/>)
 const article=(await screen.findByText(/OCT-018/)).closest('article')!
 const summary=within(article).getByText('ID',{selector:'summary'})
 expect(summary.closest('details')).not.toHaveAttribute('open')
 fireEvent.click(summary)
 expect(summary.closest('details')).toHaveAttribute('open')
 expect(within(article).getByText(entry.id)).toBeVisible()
 fireEvent.change(screen.getByLabelText('Company'),{target:{value:'other'}})
 await vi.waitFor(()=>expect(screen.queryByText(entry.id)).not.toBeInTheDocument())
 expect(api.post).not.toHaveBeenCalled()
})

async function mountScopedAccounting(){
 const fixtureCompany='11111111-1111-4111-8111-111111111111'
 api.companies.mockResolvedValue([{id:fixtureCompany,name:'Shop'}])
 render(<Accounting userId="u" language="en"/>)
 await screen.findByText('ORBIS / Shop')
 const nav=screen.getByRole('navigation',{name:'Accounts'})
 return {fixtureCompany,nav}
}

it('acceptance cross-links standalone Ledger and Bills & stock while locking the exact reviewed inventory write',async()=>{
 const {fixtureCompany,nav}=await mountScopedAccounting()
 fireEvent.click(within(nav).getByRole('button',{name:'Ledger'}))
 await screen.findByRole('button',{name:'Customer One Party'})
 fireEvent.click(screen.getByRole('button',{name:'Bills & stock'}))
 const stock=await screen.findByRole('region',{name:'Items, bills & stock'})
 expect(inventory.inventoryReport.mock.calls.every(([company])=>company===fixtureCompany)).toBe(true)
 fireEvent.click(within(stock).getByRole('button',{name:'New item'}))
 const code=screen.getByLabelText('Code')
 const form=within(code.closest('form')!)
 fireEvent.change(code,{target:{value:'C-018'}})
 fireEvent.change(form.getByLabelText('Name'),{target:{value:'Synthetic stock'}})
 fireEvent.change(form.getByLabelText('Unit'),{target:{value:'kg'}})
 fireEvent.submit(code.closest('form')!)
 await waitFor(()=>expect(screen.getByLabelText('Company')).toBeDisabled())
 expect(inventory.postInventory).not.toHaveBeenCalled()
 const reads=api.report.mock.calls.length
 fireEvent.click(screen.getByRole('button',{name:'Confirm & save'}))
 await waitFor(()=>expect(inventory.postInventory).toHaveBeenCalledOnce())
 await waitFor(()=>expect(api.report.mock.calls.length).toBeGreaterThan(reads))
 expect(inventory.postInventory).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({company:fixtureCompany,code:'C-018',kind:'item',lines:[]}))
 // The refreshed report can render before Inventory's lock-release effect settles.
 const shortcut=await waitFor(()=>{
  const ledgers=screen.getAllByRole('button',{name:'Ledger'})
  const current=ledgers.find(x=>!nav.contains(x))!
  expect(current).toBeEnabled()
  return current
 })
 fireEvent.click(shortcut)
 expect(await screen.findByRole('button',{name:'Customer One Party'})).toBeVisible()
 expect(api.post).not.toHaveBeenCalled()
})

it('acceptance standalone expense locks owner switching and rereads exact company balances after one posting',async()=>{
 const {fixtureCompany,nav}=await mountScopedAccounting()
 fireEvent.click(within(nav).getByRole('button',{name:'Expenses'}))
 fireEvent.click(await screen.findByRole('button',{name:'＋ Add expense'}))
 fireEvent.change(screen.getByLabelText('Category'),{target:{value:'Rent'}})
 fireEvent.change(screen.getByLabelText('Amount'),{target:{value:'78.91'}})
 fireEvent.change(screen.getByLabelText('Settlement'),{target:{value:'bank'}})
 fireEvent.click(screen.getByRole('button',{name:'Review & save'}))
 await waitFor(()=>expect(screen.getByLabelText('Company')).toBeDisabled())
 expect(api.postExpense).not.toHaveBeenCalled()
 api.postExpense.mockResolvedValue(undefined)
 const reads=api.report.mock.calls.length
 fireEvent.click(screen.getByRole('button',{name:'Save'}))
 await waitFor(()=>expect(api.postExpense).toHaveBeenCalledOnce())
 expect(api.postExpense).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({company:fixtureCompany,kind:'charge',category:'Rent',amount:'7891',method:'bank'}))
 await waitFor(()=>expect(api.report.mock.calls.length).toBeGreaterThan(reads))
 expect(api.report.mock.calls.every(([id])=>id===fixtureCompany)).toBe(true)
})

it('acceptance reloads standalone accounting settings only after the scoped save succeeds',async()=>{
 const reload=vi.fn()
 const original=window
 const request=vi.fn(async(operation,input)=>{
  if(operation==='workspace'&&input.action==='settings')return defaultSettings()
  if(operation==='workspace'&&input.action==='settings-save'&&input.settings.production)throw Error('Unavailable')
  return []
 })
 render(<BookServicesContext.Provider value={{request} as unknown as BookServices}><Accounting userId="u" language="en"/></BookServicesContext.Provider>)
 await screen.findByText('ORBIS / Shop')
 fireEvent.click(within(screen.getByRole('navigation',{name:'Accounts'})).getByRole('button',{name:'Settings'}))
 const mode=await screen.findByLabelText('Enable production mode')
 fireEvent.click(mode)
 fireEvent.click(screen.getByRole('button',{name:'Save settings'}))
 await screen.findByText('Not saved. Retry.')
 expect(reload).not.toHaveBeenCalled()
 fireEvent.click(mode)
 vi.stubGlobal('window',{document:original.document,location:{reload},getComputedStyle:original.getComputedStyle.bind(original)})
 try{
  fireEvent.click(screen.getByRole('button',{name:'Save settings'}))
  await waitFor(()=>expect(reload).toHaveBeenCalledOnce())
  expect(request).toHaveBeenCalledWith('workspace',expect.objectContaining({company:'c',action:'settings-save',settings:expect.objectContaining({production:false})}))
 }finally{vi.stubGlobal('window',original);vi.unstubAllGlobals()}
})
