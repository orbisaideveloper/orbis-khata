import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { WorkspaceSettings, RetiredCompanies } from './WorkspaceSettings';
import { BookServicesContext, type BookServices } from '../books-services';
import { defaultSettings } from './workspace-contract';
const company = '11111111-1111-4111-8111-111111111111';
let request: ReturnType<typeof vi.fn>;
const changed = vi.fn();
beforeEach(() => {
    request = vi.fn(async (_op, p) => {
        if (p.action === 'settings') {
            return defaultSettings();
        }
        if (p.action === 'accounts') {
            return [{ id: 'cash', balance: '-100' }];
        }
        if (_op === 'retired-companies') {
            return [{ id: company, name: 'Shop', purge_after: '2026-11-28' }];
        }
        return { ok: true };
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    vi.spyOn(window, 'prompt').mockReturnValue('Shop');
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.clearAllMocks(); });
function mount(language: 'en' | 'bn' | 'hi' = 'en') { render(<BookServicesContext.Provider value={{ request } as unknown as BookServices}><WorkspaceSettings company={company} name="Shop" language={language} onChanged={changed}/></BookServicesContext.Provider>); }
it('edits accounts, channels, activity and all numbering settings then saves them', async () => {
    mount();
    await screen.findByText('−₹1.00');
    fireEvent.change(screen.getAllByLabelText('Account name')[0], { target: { value: 'Till' } });
    fireEvent.change(screen.getAllByLabelText('Payment channel (optional)')[0], { target: { value: 'Cash desk' } });
    fireEvent.click(screen.getAllByLabelText('Active')[1]);
    fireEvent.click(screen.getByRole('button', { name: '＋ Add account' }));
    const names = screen.getAllByLabelText('Account name');
    fireEvent.change(names[2], { target: { value: 'Second bank' } });
    fireEvent.change(screen.getAllByLabelText('Type')[2], { target: { value: 'cash' } });
    fireEvent.change(screen.getAllByLabelText('Numbering mode')[0],{target:{value:'manual'}});
    fireEvent.change(screen.getByLabelText('Invoice company name (optional)'),{target:{value:'Printed shop'}});
    fireEvent.change(screen.getByLabelText('Address and phone (optional)'),{target:{value:'Nadia · 9876543210'}});
    fireEvent.click(screen.getByLabelText('Modern'));
    expect(screen.queryByLabelText('Prefix')).not.toBeInTheDocument();
    for (const field of screen.getAllByLabelText('Next serial')) {
        fireEvent.change(field, { target: { value: '10' } });
    }
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    await screen.findByText('Settings saved.');
    expect(request).toHaveBeenCalledWith('workspace', expect.objectContaining({ action: 'settings-save', settings: expect.objectContaining({ accounts:[{id:'cash',name:'Till',kind:'cash',channel:'Cash desk',active:true},{id:'bank',name:'Bank',kind:'bank',channel:'',active:false},{id:expect.any(String),name:'Second bank',kind:'cash',channel:'',active:true}], invoice:{template:'modern',name:'Printed shop',details:'Nadia · 9876543210'},mode:{sale:'manual',purchase:'auto',expense:'auto'},next: { sale: '10', purchase: '10', expense: '10' } }) }));
});
it('blocks invalid settings and keeps server failures visible', async () => { mount(); await screen.findByText('−₹1.00'); fireEvent.change(screen.getAllByLabelText('Account name')[0], { target: { value: '' } }); fireEvent.click(screen.getByRole('button', { name: 'Save settings' })); await screen.findByText('Check names and numbering.'); fireEvent.change(screen.getAllByLabelText('Account name')[0], { target: { value: 'Cash' } }); const original = request.getMockImplementation() as (op: string, p: any) => Promise<unknown>; request.mockImplementation((op, p) => p.action === 'settings-save' ? Promise.reject(Error('offline')) : original(op, p)); fireEvent.click(screen.getByRole('button', { name: 'Save settings' })); expect(await screen.findByText('Not saved. Retry.')).toBeInTheDocument(); });
it('requires two confirmations and exact company name for retirement', async () => { mount(); await screen.findByText('−₹1.00'); fireEvent.click(screen.getByRole('button', { name: 'Delete company' })); await waitFor(() => expect(changed).toHaveBeenCalled()); expect(window.confirm).toHaveBeenCalledTimes(2); expect(request).toHaveBeenCalledWith('workspace', { company, action: 'retire', name: 'Shop' }); });
it('cancels retirement if the typed name differs', async () => { vi.mocked(window.prompt).mockReturnValue('Other'); mount(); await screen.findByText('−₹1.00'); fireEvent.click(screen.getByRole('button', { name: 'Delete company' })); expect(changed).not.toHaveBeenCalled(); });
it('shows load errors without enabling an overwrite of unavailable settings', async () => { request.mockRejectedValue(Error('offline')); mount(); await screen.findByRole('alert'); expect(screen.getByRole('button', { name: 'Save settings' })).toBeDisabled(); });
it('restores deleted companies through the owner-confirmed action', async () => { render(<BookServicesContext.Provider value={{ request } as unknown as BookServices}><RetiredCompanies language="en" onChanged={changed}/></BookServicesContext.Provider>); fireEvent.click(await screen.findByRole('button', { name: 'Restore' })); await waitFor(() => expect(changed).toHaveBeenCalled()); expect(request).toHaveBeenCalledWith('workspace', { company, action: 'restore', name: 'Shop' }); });
it('saves production mode as a company setting while preserving the full existing configuration',async()=>{
 mount();await screen.findByText('−₹1.00');fireEvent.click(screen.getByLabelText('Enable production mode'));fireEvent.click(screen.getByRole('button',{name:'Save settings'}));await waitFor(()=>expect(request).toHaveBeenCalledWith('workspace',{company,action:'settings-save',settings:{...defaultSettings(),production:true}}));
});

it('returns from the accounting policy with the entered settings intact and no write', async () => {
    mount();
    await screen.findByText('−₹1.00');
    const accounts=screen.getByText('Payment accounts',{selector:'summary'});
    expect(accounts.closest('details')).not.toHaveAttribute('open');
    fireEvent.click(accounts);
    expect(accounts.closest('details')).toHaveAttribute('open');
    fireEvent.change(screen.getAllByLabelText('Account name')[0],{target:{value:'Draft till'}});
    fireEvent.click(screen.getByRole('button',{name:/Your accounts, clearly explained/u}));
    expect(screen.getByRole('heading',{name:'Your accounts, clearly explained'})).toBeVisible();
    fireEvent.click(screen.getByRole('button',{name:/Back to settings/u}));
    expect(screen.queryByRole('heading',{name:'Your accounts, clearly explained'})).toBeNull();
    expect(screen.getAllByLabelText('Account name')[0]).toHaveValue('Draft till');
    expect(request.mock.calls.some(([,p])=>p.action==='settings-save')).toBe(false);
    expect(changed).not.toHaveBeenCalled();
});

it('R7 opens independent company and bill disclosures without making a settings or retirement write', async () => {
    mount();
    await screen.findByText('−₹1.00');
    const manage = screen.getByText('Company management', { selector: 'summary' });
    const bill = screen.getByText('Bill settings', { selector: 'summary' });
    expect(manage.closest('details')).not.toHaveAttribute('open');
    expect(bill.closest('details')).not.toHaveAttribute('open');
    fireEvent.click(manage);
    expect(screen.getByRole('button', { name: 'Delete company' })).toBeVisible();
    expect(bill.closest('details')).not.toHaveAttribute('open');
    fireEvent.click(bill);
    expect(bill.closest('details')).toHaveAttribute('open');
    fireEvent.click(manage);
    expect(manage.closest('details')).not.toHaveAttribute('open');
    expect(request.mock.calls.some(([, p]) => ['settings-save','retire'].includes(p.action))).toBe(false);
});
