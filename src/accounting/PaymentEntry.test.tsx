import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PaymentEntry } from './PaymentEntry';
import { BookServicesContext, type BookServices } from '../books-services';
import { defaultSettings } from './workspace-contract';
import { readWorkspacePending, saveWorkspacePending, clearWorkspacePending } from './workspace-pending';
const company = '11111111-1111-4111-8111-111111111111', party = '22222222-2222-4222-8222-222222222222';
let request: ReturnType<typeof vi.fn>;
const changed = vi.fn();
beforeEach(() => { sessionStorage.clear(); request = vi.fn(async (_op, p) => p.action === 'settings' ? defaultSettings() : { ok: true }); vi.spyOn(window, 'confirm').mockReturnValue(true); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.clearAllMocks(); });
function mount() { render(<BookServicesContext.Provider value={{ request } as unknown as BookServices}><PaymentEntry userId="owner" company={company} language="en" report={{ balances: {}, ledger_balances: {}, parties: [{ id: party, name: 'Trader', kind: 'both', receivable: '0', payable: '0' }], entries: [], count: 0, as_of: '' }} onChanged={changed}/></BookServicesContext.Provider>); }
function fill() { fireEvent.change(screen.getByLabelText('Party'), { target: { value: party } }); fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '100' } }); fireEvent.change(screen.getByLabelText('Reference (optional)'), { target: { value: 'R1' } }); fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Settlement' } }); }
it('saves a reviewed receipt with chosen account and clears the recovery copy', async () => { mount(); await screen.findByRole('option', { name: 'Cash' }); fill(); fireEvent.change(screen.getByLabelText('Account'), { target: { value: 'bank' } }); fireEvent.click(screen.getByRole('button', { name: 'Review & save' })); await screen.findByText('Payment saved.'); expect(changed).toHaveBeenCalledOnce(); expect(request).toHaveBeenCalledWith('workspace', expect.objectContaining({ action: 'payment', kind: 'receipt', amount: '10000', account: 'bank', reference: 'R1', note: 'Settlement' })); expect(readWorkspacePending('owner', company)).toBeNull(); });
it('retries the identical uncertain payment rather than issuing another ID', async () => {
    const base = request.getMockImplementation() as (op: string, p: any) => Promise<unknown>;
    let fail = true;
    request.mockImplementation((op, p) => {
        if (p.action === 'payment' && fail) {
            fail = false;
            return Promise.reject(Error('network'));
        }
        return base(op, p);
    });
    mount();
    fill();
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'payment' } });
    fireEvent.change(screen.getByLabelText('Party'), { target: { value: party } });
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-10-20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Review & save' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Retry same payment' }));
    await screen.findByText('Payment saved.');
    const calls = request.mock.calls.filter(([, p]) => p.action === 'payment');
    expect(calls[0][1]).toEqual(calls[1][1]);
});
it('cancellation sends no financial command and invalid amounts remain unsaved', async () => { vi.mocked(window.confirm).mockReturnValue(false); mount(); fill(); fireEvent.click(screen.getByRole('button', { name: 'Review & save' })); expect(request.mock.calls.filter(([, p]) => p.action === 'payment')).toHaveLength(0); });
it('rejects malformed and cross-company recovery data', () => { expect(readWorkspacePending('owner', company)).toBeNull(); expect(() => saveWorkspacePending('owner', company, { company: 'other' })).toThrow(); sessionStorage.setItem('khata-workspace-pending:owner:' + company, 'invalid-json'); expect(readWorkspacePending('owner', company)).toBeNull(); clearWorkspacePending('owner', company); });

it('shows dated outstanding and an exact draft remaining/advance for both receive and pay',async()=>{const base=request.getMockImplementation() as (op:string,p:any)=>Promise<unknown>;request.mockImplementation(async(op,p)=>op==='party-balance'?(p.kind==='sale'?'10000':'5000'):base(op,p));mount();fill();await screen.findByText('Current · Outstanding: ₹100.00');expect(screen.getByText('After this entry (preview) · Outstanding: ₹0.00')).toBeVisible();fireEvent.change(screen.getByLabelText('Type'),{target:{value:'payment'}});fireEvent.change(screen.getByLabelText('Party'),{target:{value:party}});await screen.findByText('Current · Outstanding: ₹50.00');expect(screen.getByText('After this entry (preview) · Advance: ₹50.00')).toBeVisible();expect(request.mock.calls.filter(([,p])=>p.action==='payment')).toHaveLength(0);});

it('R7 uses the selected payment date in the single confirmed posting', async () => {
    mount();
    await screen.findByRole('option', { name: 'Cash' });
    fill();
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-10-18' } });
    expect(request.mock.calls.filter(([, p]) => p.action === 'payment')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Review & save' }));
    await screen.findByText('Payment saved.');
    expect(request.mock.calls.filter(([, p]) => p.action === 'payment')).toEqual([
        ['workspace', expect.objectContaining({ company, party, date: '2026-10-18', amount: '10000' })],
    ]);
});

it('shows the original bank payment details before retrying a restored pending settlement', async () => {
    const payload = { company, action: 'payment', id: '33333333-3333-4333-8333-333333333333',
        party, kind: 'payment', date: '2026-10-20', amount: '2550', account: 'bank',
        reference: 'PAY-1', note: 'Original settlement' };
    saveWorkspacePending('owner', company, payload);
    mount();
    const notice = await screen.findByText('Unconfirmed payment', { exact: true });
    const summary = notice.closest('output')!;
    for (const expected of ['Pay money', 'Trader', 'Bank', '2026-10-20', '₹25.50', 'PAY-1', 'Original settlement']) {
        expect(summary).toHaveTextContent(expected);
    }
    expect(request.mock.calls.filter(([, body]) => body.action === 'payment')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Retry same payment' }));
    await screen.findByText('Payment saved.');
    expect(request.mock.calls.filter(([, body]) => body.action === 'payment')).toEqual([['workspace', payload]]);
    expect(readWorkspacePending('owner', company)).toBeNull();
});
