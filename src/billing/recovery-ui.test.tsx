import {defaultSettings} from '../accounting/workspace-contract';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { BookServicesContext, type BookServices } from '../books-services';
import { InvoicePage } from '../demo/InvoicePage';
import { retainBill, restoreBill } from './recovery';
import type { KhataOperation } from '../accounting/server-gateway';
const id = '11111111-1111-4111-8111-111111111111', other = '22222222-2222-4222-8222-222222222222';
const bill: KhataOperation = { operation: 'inventory-post', input: { id, company: id, kind: 'purchase', date: '2026-10-25', code: '', name: '', unit: '', party: id, reference: 'Exact retry', note: '', lines: [{ item: id, warehouse: id, to: null, quantity: '3000000', rate: '3333', unit_rate: '33.33333333' }] } };
afterEach(() => { cleanup(); sessionStorage.clear(); });
function mount(company = id) { retainBill('owner', bill); const request = vi.fn().mockRejectedValueOnce(new Error('network')).mockResolvedValue(undefined), saved = vi.fn(), back = vi.fn(); const services = { request } as unknown as BookServices; render(<BookServicesContext.Provider value={services}><InvoicePage userId="owner" kind="purchase" language="en" company={company} companyName="Original shop" items={[]} parties={[]} warehouses={[]} onSaved={saved} onBack={back}/></BookServicesContext.Provider>); return { request, saved, back }; }
it('shows the retained total and retries the identical payload until confirmed, then clears recovery', async () => { const s = mount(); expect(screen.getByText(/₹100.00/)).toBeInTheDocument(); fireEvent.click(screen.getByRole('button', { name: 'Confirm & save' })); await waitFor(() => expect(s.request).toHaveBeenCalledOnce()); await waitFor(() => expect(screen.getByRole('button', { name: 'Confirm & save' })).not.toBeDisabled()); expect(restoreBill('owner')).toEqual(bill); fireEvent.click(screen.getByRole('button', { name: 'Confirm & save' })); await waitFor(() => expect(s.back).toHaveBeenCalledOnce()); expect(s.request.mock.calls.filter(([operation]) => operation === bill.operation)).toEqual([[bill.operation, bill.input], [bill.operation, bill.input]]); expect(restoreBill('owner')).toBeNull(); expect(s.saved).toHaveBeenCalledOnce(); });
it('blocks the retry while a different company is selected', () => { const s = mount(other); expect(screen.getByRole('button', { name: 'Confirm & save' })).toBeDisabled(); expect(screen.getByRole('heading', { name: 'Choose the previous bill’s company' })).toBeInTheDocument(); expect(s.request).not.toHaveBeenCalled(); });
it('saves a real expense bill with exact descriptive lines after its party balance loads', async () => {
    const { emptyPartyDetails } = await import('../demo/master-model');
    const party = { id, company: id, name: 'Power company', kind: 'expense' as const, receivable: '0', payable: '0', ...emptyPartyDetails };
    const request = vi.fn().mockImplementation(async(_op,p)=>p.action==='settings'?defaultSettings():p.action==='number-preview'?'1':undefined), previous = vi.fn().mockResolvedValue('5000'), saved = vi.fn();
    vi.spyOn(window, 'scrollTo').mockImplementation(() => { });
    render(<BookServicesContext.Provider value={{ request, previous } as unknown as BookServices}><InvoicePage userId="owner" kind="expense" language="en" company={id} companyName="Original shop" items={[]} parties={[party]} warehouses={[]} onSaved={saved} onBack={() => { }}/></BookServicesContext.Provider>);
    fireEvent.change(screen.getByLabelText('Party'), { target: { value: id } });
    fireEvent.change(screen.getByLabelText('Description 1'), { target: { value: 'October power' } });
    fireEvent.change(screen.getByLabelText('Quantity 1'), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText('Amount 1'), { target: { value: '100' } });
    fireEvent.change(screen.getByLabelText('Payment'), { target: { value: 'bank' } });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Review bill' })).not.toBeDisabled());
    fireEvent.click(screen.getByRole('button', { name: 'Review bill' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm & save' }));
    await screen.findByText('Bill saved.');
    expect(request).toHaveBeenCalledWith('workspace',expect.objectContaining({action:'invoice-save',command:expect.objectContaining({command:expect.objectContaining({company:id,payee:'Power company',amount:'10000',method:'bank'}),lines:[expect.objectContaining({description:'October power',quantity:'3000000',unit_rate:'33.33333333'})]})}));
    expect(restoreBill('owner')).toBeNull();
    expect(saved).toHaveBeenCalledOnce();
    vi.restoreAllMocks();
});

it('R7 leaves pending invoice intact when backing out from recovery in another company',()=>{
 const {back,request,saved}=mount(other)
 fireEvent.click(screen.getByRole('button',{name:'Back'}))
 expect(back).toHaveBeenCalledOnce()
 expect(saved).not.toHaveBeenCalled()
 expect(request).not.toHaveBeenCalled()
 expect(restoreBill('owner')).toEqual(bill)
})
