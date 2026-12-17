import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ExpenseRecordDetail } from './ExpenseRecordDetail';
import { exportLedger } from './ledger-export';
vi.mock('./ledger-export', () => ({ exportLedger: vi.fn() }));
import { BookServicesContext, type BookServices } from '../books-services';
import { defaultSettings } from './workspace-contract';
const company = '11111111-1111-4111-8111-111111111111', id = '22222222-2222-4222-8222-222222222222';
let request: ReturnType<typeof vi.fn>;
const changed = vi.fn();
const expense = { id, company, kind: 'charge', date: '2026-10-20', amount: '10000', category: 'Power', payee: 'Power office', method: null, parent: null, reference: 'E1', note: 'Original' };
beforeEach(() => { request = vi.fn(async (_op, p) => p.action === 'settings' ? defaultSettings() : p.action === 'detail' ? { expense, lines: [{ description: 'Power bill', quantity: '1000000', unit: '', rate: '10000', unit_rate: '100' }] } : { ok: true }); vi.spyOn(window, 'confirm').mockReturnValue(true); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.clearAllMocks(); });
function mount(mode: 'view' | 'edit' | 'delete' = 'view') { render(<BookServicesContext.Provider value={{ request } as unknown as BookServices}><ExpenseRecordDetail company={company} id={id} mode={mode} language="en" onClose={() => { }} onChanged={changed}/></BookServicesContext.Provider>); }
it('edits expense lines and reconciles their exact amount before confirmation', async () => { mount('edit'); await screen.findByLabelText('Quantity'); fireEvent.change(screen.getByLabelText('Quantity'), { target: { value: '2' } }); fireEvent.change(screen.getByLabelText('Rate'), { target: { value: '60' } }); fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Corrected power' } }); fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-10-19' } }); fireEvent.change(screen.getByLabelText('Reference (optional)'), { target: { value: 'E2' } }); fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'Correction' } }); fireEvent.click(screen.getByRole('button', { name: 'Review & save' })); await waitFor(() => expect(changed).toHaveBeenCalled()); expect(request).toHaveBeenCalledWith('workspace', expect.objectContaining({ type: 'expense', replacement: expect.objectContaining({ command: expect.objectContaining({ amount: '12000', reference: 'E2', date: '2026-10-19', note: 'Correction' }) }) })); });
it('deletes only after both confirmations', async () => { mount('delete'); await screen.findByText('Power office'); fireEvent.click(screen.getByRole('button', { name: 'Delete' })); await waitFor(() => expect(changed).toHaveBeenCalled()); expect(window.confirm).toHaveBeenCalledTimes(2); });
it('handles entries without lines and keeps cancellation safe', async () => { request.mockImplementation(async (_op, p) => p.action === 'settings' ? defaultSettings() : { expense, lines: null }); mount(); await screen.findByText('Power office'); fireEvent.click(screen.getByRole('button', { name: 'Edit' })); fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '90' } }); vi.mocked(window.confirm).mockReturnValue(false); fireEvent.click(screen.getByRole('button', { name: 'Review & save' })); expect(changed).not.toHaveBeenCalled(); });
it('shows failures rather than claiming a financial correction succeeded', async () => { request.mockRejectedValue(Error('offline')); mount(); await screen.findByRole('alert'); expect(changed).not.toHaveBeenCalled(); });

it('exports exact old-rate and precise-rate lines, a canonical effective date, and sanitized fallback labels', async () => {
    request.mockImplementation(async (_op, p) => p.action === 'settings' ? defaultSettings() : {
        expense: { ...expense, date: '2026-10-20', effective_date: '2026-10-19', reference: '', payee: '', amount: '1',
            amount_minor: '254', method: 'bank', note: '' },
        lines: [
            { description: 'Legacy units', quantity: '1500000', unit: 'kg', rate: '100' },
            { description: 'Precise units', quantity: '2000000', unit: 'kg', rate: '52', unit_rate: '0.525' },
        ],
    });
    mount();
    await screen.findByRole('button', { name: 'Power' });
    expect(screen.getByText(/Less \/ discount:/)).toHaveTextContent('₹0.01');
    await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Download statement' }));
        await vi.dynamicImportSettled();
    });
    expect(exportLedger).toHaveBeenCalledExactlyOnceWith({
        name: 'Expense · '+id+' · Power', from: '2026-10-19', to: '2026-10-19',
        headings: ['Description', 'Quantity', 'Unit', 'Rate', 'Amount'],
        rows: [['Legacy units', '1.5', 'kg', '₹1.00', '₹1.50'], ['Precise units', '2', 'kg', '0.525', '₹1.05']],
        totals: ['Total', '₹2.54', 'bank'],
        numberedA4: true,
    }, 'xlsx');
    expect(request.mock.calls.some(([, p]) => p.action === 'correct')).toBe(false);
});

it('retains an expense payment parent and amount in minor units; second confirmation can cancel', async () => {
    request.mockImplementation(async (_op, p) => p.action === 'settings' ? defaultSettings() : p.action === 'detail' ? {
        expense: { ...expense, kind: 'payment', method: 'bank', parent_id: 'original-charge', parent: 'legacy-charge' }, lines: null,
    } : { ok: true });
    mount('edit');
    const amount = await screen.findByLabelText('Amount');
    fireEvent.change(amount, { target: { value: '17.53' } });
    vi.mocked(window.confirm).mockReturnValueOnce(true).mockReturnValueOnce(false);
    fireEvent.click(screen.getByRole('button', { name: 'Review & save' }));
    expect(request.mock.calls.some(([, p]) => p.action === 'correct')).toBe(false);
    expect(amount).toHaveValue('17.53');
    fireEvent.click(screen.getByRole('button', { name: 'Review & save' }));
    await waitFor(() => expect(changed).toHaveBeenCalledOnce());
    expect(request).toHaveBeenCalledWith('workspace', expect.objectContaining({ company, target: id, type: 'expense',
        replacement: expect.objectContaining({ command: expect.objectContaining({ amount: '1753', parent: 'original-charge', method: 'bank' }), lines: [] }),
    }));
});

it('rejects a discount that would eliminate the charged amount before confirmation or writing', async () => {
    mount('edit');
    fireEvent.change(await screen.findByLabelText('Less / discount'), { target: { value: '100' } });
    fireEvent.click(screen.getByRole('button', { name: 'Review & save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/discount|not saved/i);
    expect(window.confirm).not.toHaveBeenCalled();
    expect(request.mock.calls.some(([, p]) => p.action === 'correct')).toBe(false);
    expect(changed).not.toHaveBeenCalled();
});

it('does not expose edit or delete when a detail response is missing the scoped record', async () => {
    request.mockImplementation(async (_op, p) => p.action === 'settings' ? defaultSettings() : null);
    mount();
    expect(await screen.findByRole('alert')).toHaveTextContent('Entry unavailable');
    expect(screen.queryByRole('button', { name: /Edit|Delete/ })).not.toBeInTheDocument();
    expect(request.mock.calls.some(([, p]) => p.action === 'correct')).toBe(false);
});

it('R7 delegates both explicit dismissal and dialog cancellation without changing the expense',async()=>{
 const close=vi.fn()
 render(<BookServicesContext.Provider value={{request} as unknown as BookServices}><ExpenseRecordDetail company={company} id={id} mode="view" language="en" onClose={close} onChanged={changed}/></BookServicesContext.Provider>)
 await screen.findByText('Power office')
 const dialog=screen.getByRole('dialog',{name:'Expense details'})
 fireEvent.click(screen.getByRole('button',{name:'Close'}))
 expect(close).toHaveBeenCalledOnce()
 const cancel=new Event('cancel',{cancelable:true})
 fireEvent(dialog,cancel)
 expect(cancel.defaultPrevented).toBe(true)
 expect(close).toHaveBeenCalledTimes(2)
 expect(request.mock.calls.some(([,value])=>value.action==='correct')).toBe(false)
 expect(changed).not.toHaveBeenCalled()
})

it('R7 isolates the selected expense payee through its date and returns to original detail',async()=>{
 const original=request.getMockImplementation() as (op:string,input:{action?:string})=>Promise<unknown>
 request.mockImplementation((op,input)=>op==='expense-report'?Promise.resolve({balances:{},categories:[],bills:[],count:2,entries:[
  {...expense,effective_date:expense.date,amount:'10000',reference:'MATCH-EXP'},
  {...expense,effective_date:expense.date,id:company,payee:'Other payee',amount:'70000',reference:'HIDDEN-EXP'},
 ]}):original(op,input))
 mount()
 fireEvent.click(await screen.findByRole('button',{name:'Power office'}))
 expect(await screen.findByText('MATCH-EXP')).toBeInTheDocument()
 expect(screen.queryByText('HIDDEN-EXP')).toBeNull()
 expect(request).toHaveBeenCalledWith('expense-report',{company,from:'0001-01-01',to:expense.date,offset:0})
 fireEvent.click(screen.getByRole('button',{name:'Back to list'}))
 expect(screen.getByRole('button',{name:'Power office'})).toBeVisible()
 expect(screen.queryByText('MATCH-EXP')).toBeNull()
 expect(request.mock.calls.some(([,input])=>input.action==='correct')).toBe(false)
})

it('blocks dismissal during an expense correction and allows closing after a failed response', async () => {
    let rejectResponse!: (reason: Error) => void;
    const response = new Promise<unknown>((_resolve, reject) => { rejectResponse = reject; });
    const close = vi.fn();
    const original = request.getMockImplementation() as (op: string, input: { action: string }) => Promise<unknown>;
    request.mockImplementation((op, input) => input.action === 'correct' ? response : original(op, input));
    render(<BookServicesContext.Provider value={{ request } as unknown as BookServices}>
        <ExpenseRecordDetail company={company} id={id} mode="edit" language="en" onClose={close} onChanged={changed}/>
    </BookServicesContext.Provider>);
    const save = await screen.findByRole('button', { name: 'Review & save' });
    fireEvent.click(save);
    expect(save).toBeDisabled();
    const dialog = screen.getByRole('dialog', { name: 'Expense details' });
    const cancel = new Event('cancel', { cancelable: true });
    fireEvent(dialog, cancel);
    expect(cancel.defaultPrevented).toBe(true);
    const nativeBack = new Event('khata-back', { bubbles: true, cancelable: true });
    fireEvent(document, nativeBack);
    expect(nativeBack.defaultPrevented).toBe(true);
    expect(close).not.toHaveBeenCalled();
    expect(request.mock.calls.filter(([, input]) => input.action === 'correct')).toHaveLength(1);
    await act(async () => rejectResponse(new Error('offline')));
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(changed).not.toHaveBeenCalled();
    expect(save).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(close).toHaveBeenCalledOnce();
});
