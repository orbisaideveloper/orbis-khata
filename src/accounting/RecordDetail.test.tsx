import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { BookServicesContext, type BookServices } from '../books-services';
import { RecordDetail } from './RecordDetail';
import { defaultSettings } from './workspace-contract';
import { requestBooksBack } from '../books-navigation';
const company = '11111111-1111-4111-8111-111111111111', id = '22222222-2222-4222-8222-222222222222';
const voucher = { id, party_id: id, party_name: 'Trader', kind: 'payment', effective_date: '2026-10-20', amount_minor: '10000', reference: 'P1', note: 'Original', debit_account: 'payable', credit_account: 'bank', reversed: false };
let request: ReturnType<typeof vi.fn>;
const changed = vi.fn(), close = vi.fn();
beforeEach(() => {
    request = vi.fn(async (_op, input) => {
        if (input.action === 'settings') {
            return defaultSettings();
        }
        if (input.action === 'detail') {
            return { voucher, bill: null, payments: [], account: 'bank' };
        }
        return { ok: true };
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.clearAllMocks(); });
function mount(mode: 'view' | 'edit' | 'delete' = 'view') { render(<BookServicesContext.Provider value={{ request } as unknown as BookServices}><RecordDetail company={company} id={id} mode={mode} language="en" onClose={close} onChanged={changed}/></BookServicesContext.Provider>); }
it('requires both deletion confirmations and submits a stable audited correction', async () => { mount('delete'); await screen.findByText('Trader'); fireEvent.click(screen.getByRole('button', { name: 'Delete' })); await waitFor(() => expect(changed).toHaveBeenCalledOnce()); expect(window.confirm).toHaveBeenCalledTimes(2); expect(request).toHaveBeenCalledWith('workspace', expect.objectContaining({ action: 'correct', target: id, replacement: null })); });
it('cancelling either confirmation leaves the record untouched', async () => { vi.mocked(window.confirm).mockReturnValueOnce(true).mockReturnValueOnce(false); mount(); await screen.findByText('Trader'); fireEvent.click(screen.getByRole('button', { name: 'Delete' })); expect(request.mock.calls.filter(([, p]) => p.action === 'correct')).toHaveLength(0); fireEvent.click(screen.getByRole('button', { name: 'Close' })); expect(close).toHaveBeenCalledOnce(); });
it('edits payment amount, date and account with reviewed double confirmation', async () => { mount('edit'); await screen.findByLabelText('Amount'); fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '75' } }); fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-10-19' } }); fireEvent.change(screen.getByLabelText('Bill number'), { target: { value: 'P2' } }); fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Fixed' } }); fireEvent.change(screen.getByLabelText('Account'), { target: { value: 'cash' } }); fireEvent.click(screen.getByRole('button', { name: 'Review & save changes' })); await waitFor(() => expect(changed).toHaveBeenCalled()); expect(request).toHaveBeenCalledWith('workspace', expect.objectContaining({ replacement: expect.objectContaining({ action: 'payment', amount: '7500', date: '2026-10-19', account: 'cash', reference: 'P2', note: 'Fixed' }) })); });
it('shows loading failures without an invented empty record', async () => { request.mockRejectedValue(new Error('offline')); mount(); expect(await screen.findByRole('alert')).toBeInTheDocument(); expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull(); });
it('keeps failed edits open and shows a safe error instead of reporting success', async () => {
    const original = request.getMockImplementation() as (op: string, input: {
        action: string;
    }) => Promise<unknown>;
    request.mockImplementation(async (op, input) => input.action === 'correct' ? Promise.reject(new Error('private secret')) : original(op, input));
    mount('edit');
    await screen.findByLabelText('Amount');
    fireEvent.click(screen.getByRole('button', { name: 'Review & save changes' }));
    await screen.findByRole('alert');
    expect(changed).not.toHaveBeenCalled();
    expect(screen.queryByText('private secret')).toBeNull();
});
it('edits exact saved invoice rows and retains the original party and warehouse', async () => { const original = request.getMockImplementation() as (op: string, p: any) => Promise<unknown>; request.mockImplementation((op, p) => p.action === 'detail' ? Promise.resolve({ voucher: { ...voucher, kind: 'purchase' }, bill: { id, company, kind: 'purchase', date: '2026-10-20', party: id, code: '', name: '', unit: '', reference: 'P1', note: '', total: '10000', lines: [{ item: id, warehouse: id, to: null, quantity: '1000000', rate: '10000', unit_rate: '100' }] }, payments: [], item_names: { [id]: 'Milk' }, company_name: 'Shop', party_name: 'Trader' }) : original(op, p)); mount('edit'); await screen.findByLabelText('Quantity'); fireEvent.change(screen.getByLabelText('Quantity'), { target: { value: '2' } }); fireEvent.change(screen.getByLabelText('Rate'), { target: { value: '50' } }); fireEvent.click(screen.getByRole('button', { name: 'Review & save changes' })); await waitFor(() => expect(changed).toHaveBeenCalled()); expect(request).toHaveBeenCalledWith('workspace', expect.objectContaining({ replacement: expect.objectContaining({ bill: expect.objectContaining({ lines: [expect.objectContaining({ quantity: '2000000', unit_rate: '50' })] }) }) })); });

it('corrects a saved bill settlement using exact minor units without persisting UI line keys',async()=>{
 const original=request.getMockImplementation() as (op:string,p:any)=>Promise<unknown>;
 request.mockImplementation((op,p)=>p.action==='detail'?Promise.resolve({voucher:{...voucher,kind:'sale'},bill:{id,company,kind:'sale',date:'2026-10-20',party:id,code:'',name:'',unit:'',reference:'S1',note:'',total:'10000',roundoff:'0',lines:[{item:id,warehouse:id,to:null,quantity:'1000000',rate:'10000',unit_rate:'100'}]},payments:[{amount_minor:'2500',account:'cash'}],item_names:{[id]:'Milk'}}):original(op,p));
 mount('edit');expect(await screen.findByLabelText('Received / paid')).toHaveValue('25.00');fireEvent.change(screen.getByLabelText('Received / paid'),{target:{value:'40'}});fireEvent.click(screen.getByRole('button',{name:'Review & save changes'}));await waitFor(()=>expect(changed).toHaveBeenCalled());const correction=request.mock.calls.find(([,p])=>p.action==='correct')?.[1];expect(correction.replacement.paid).toBe('4000');expect(correction.replacement.bill.lines[0]).not.toHaveProperty('key');
});

it.each(['sale','purchase'] as const)('shows exact historical %s quantity, amounts and partial settlement without a write',async kind=>{
    const original=request.getMockImplementation() as (op:string,input:{action:string})=>Promise<unknown>;
    request.mockImplementation(async (op,p)=>p.action==='detail'?{
      voucher:{...voucher,kind,party_name:'Original trader',amount_minor:'12500',reference:'D-08'},
      bill:{...voucher,kind,party:id,company,total:'12500',roundoff:'-2500',
        lines:[{item:'Stored item',warehouse:id,to:null,quantity:'1500000',rate:'10000'}]},
      company_name:'Owner shop',payments:[{amount_minor:'4500',account:'bank'},{amount_minor:'1750',account:'bank'}],
    }:original(op,p));
    mount();
    expect(await screen.findByRole('button',{name:'Original trader'})).toBeVisible();
    expect(screen.getByRole('heading',{name:'Owner shop',level:2})).toBeVisible();
    const historicalCells=screen.getByRole('button',{name:'Stored item'}).closest('tr');
    expect(historicalCells).toHaveTextContent('1.5');
    expect(historicalCells).toHaveTextContent('150.00');
    expect(screen.getByText(/Remaining:.*62.50/u)).toBeVisible();
    fireEvent.click(screen.getByText('Print preview'));
    expect(screen.getByText(kind==='sale'?/Sales invoice/u:/Purchase invoice/u)).toBeInTheDocument();
    expect(request.mock.calls.some(([,p])=>p.action==='correct')).toBe(false);
});

it('retains the legacy discount and blocks concurrent save/delete during one exact correction',async ()=>{
    const original=request.getMockImplementation() as (op:string,input:{action:string})=>Promise<unknown>;
    let complete!:()=>void;
    request.mockImplementation(async (op,p)=>{
      if (p.action==='correct') return new Promise(resolve=>{complete=()=>resolve({ok:true});});
      if (p.action==='detail') return {voucher:{...voucher,kind:'sale',reference:'LEGACY',amount_minor:'9750'},
        bill:{kind:'sale',party:id,roundoff:'-250',total:'9750',
          lines:[{item:id,warehouse:id,to:null,quantity:'1000000',rate:'10000'}]},
        payments:[{amount_minor:'2500',account:'bank'}]};
      return original(op,p);
    });
    mount('edit');
    expect(await screen.findByLabelText('Less / discount')).toHaveValue('2.50');
    expect(screen.getByLabelText('Rate')).toHaveValue('100.00');
    const save=screen.getByRole('button',{name:'Review & save changes'});
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    fireEvent.click(save);
    expect(request.mock.calls.some(([,p])=>p.action==='correct')).toBe(false);
    fireEvent.click(save);
    await waitFor(()=>expect(save).toBeDisabled());
    expect(screen.getByRole('button',{name:'Delete'})).toBeDisabled();
    expect(screen.getByRole('button',{name:'Close'})).toBeDisabled();
    const dialog = screen.getByRole('dialog',{name:'Entry details'});
    const cancel = new Event('cancel',{cancelable:true});
    fireEvent(dialog,cancel);
    const background = vi.fn();
    window.addEventListener('khata-back', background);
    try {
        expect(requestBooksBack()).toBe(true);
        expect(background).not.toHaveBeenCalled();
    } finally {
        window.removeEventListener('khata-back', background);
    }
    expect(cancel.defaultPrevented).toBe(true);
    expect(close).not.toHaveBeenCalled();
    expect(request.mock.calls.filter(([,p])=>p.action==='correct')).toHaveLength(1);
    expect(request).toHaveBeenCalledWith('workspace',expect.objectContaining({
      replacement:expect.objectContaining({roundoff:'-250',paid:'2500',account:'bank',
        bill:expect.objectContaining({reference:'LEGACY',lines:[expect.objectContaining({rate:'10000',quantity:'1000000'})]})}),
    }));
    complete();
    await waitFor(()=>expect(changed).toHaveBeenCalledOnce());
});

it('shows a recovery message for a completed read without a voucher; no delete controls are exposed',async ()=>{
    const original=request.getMockImplementation() as (op:string,input:{action:string})=>Promise<unknown>;
    request.mockImplementation((op,p)=>p.action==='detail'?Promise.resolve({voucher:null}):original(op,p));
    mount();
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load or save this entry. Retry.');
    expect(screen.queryByRole('button',{name:'Delete'})).toBeNull();
});

it('R7 prevents default record dialog cancellation and only calls the close callback',async()=>{
 mount()
 await screen.findByText('Trader')
 const dialog=screen.getByRole('dialog',{name:'Entry details'})
 const cancel=new Event('cancel',{cancelable:true})
 fireEvent(dialog,cancel)
 expect(cancel.defaultPrevented).toBe(true)
 expect(close).toHaveBeenCalledOnce()
 expect(changed).not.toHaveBeenCalled()
 expect(request.mock.calls.some(([,p])=>p.action==='correct')).toBe(false)
})

it('R7 drills down by distinct stable party and item identities without correcting the voucher',async()=>{
 const item='33333333-3333-4333-8333-333333333333'
 const original=request.getMockImplementation() as (op:string,input:{action?:string})=>Promise<unknown>
 request.mockImplementation((op,input)=>{
  if(op==='report')return Promise.resolve({entries:[],count:0,ledger_balances:{receivable:{closing:'7500'}}})
  if(op==='inventory-report')return Promise.resolve({items:[{id:item,name:'Ledger milk',unit:'L'}],warehouses:[],stocks:[],documents:[],count:0})
  if(input.action==='detail')return Promise.resolve({voucher:{...voucher,kind:'purchase'},payments:[],
   bill:{party:id,kind:'purchase',lines:[{item,warehouse:id,quantity:'1000000',rate:'10000'}]},item_names:{[item]:'Milk'}})
  return original(op,input)
 })
 mount()
 fireEvent.click(await screen.findByRole('button',{name:'Trader'}))
 expect(await screen.findByText(/₹75.00/)).toBeVisible()
 expect(request).toHaveBeenCalledWith('report',{company,party:id,from:'0001-01-01',to:voucher.effective_date,offset:0})
 expect(request.mock.calls.some(([op])=>op==='inventory-report')).toBe(false)
 fireEvent.click(screen.getByRole('button',{name:'Back to list'}))
 fireEvent.click(screen.getByRole('button',{name:'Milk'}))
 expect(await screen.findByRole('heading',{name:'Milk'})).toBeVisible()
 expect(request).toHaveBeenCalledWith('inventory-report',{company,from:'0001-01-01',to:voucher.effective_date,offset:0})
 fireEvent.click(screen.getByRole('button',{name:'Back to list'}))
 expect(screen.getByRole('button',{name:'Trader'})).toBeVisible()
 expect(changed).not.toHaveBeenCalled()
 expect(request.mock.calls.some(([,input])=>input.action==='correct')).toBe(false)
})
