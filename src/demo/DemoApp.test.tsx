import { cleanup, fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import DemoApp from './DemoApp';
import { demoRequest, resetDemo, saveDemoParty } from './store';
import { LedgerExplorer } from '../accounting/LedgerExplorer';
import { emptyPartyDetails } from './master-model';
import { today, type Report } from '../accounting/model';
import type {ExpenseReport} from '../accounting/expense-model';
const company = '11111111-1111-4111-8111-111111111111';
beforeEach(() => { resetDemo(); vi.stubEnv('DEV', true); vi.stubEnv('VITE_KHATA_DEMO', 'true'); vi.stubEnv('VITE_KHATA_PREVIEW', 'true'); vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Network forbidden')); vi.spyOn(window, 'scrollTo').mockImplementation(() => { }); });
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });
it('opens an invoice page directly from Purchase without an amount-only form or network', async () => {
    render(<DemoApp />);
    fireEvent.change(screen.getByLabelText('ভাষা'), { target: { value: 'en' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Purchase' }));
    expect(await screen.findByRole('region', { name: 'Purchase invoice' })).toBeInTheDocument();
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.queryByLabelText('Amount (INR)')).toBeNull();
    expect(globalThis.fetch).not.toHaveBeenCalled();
});
it('opens the simplified item master from navigation without network', async () => {
    render(<DemoApp />);
    fireEvent.change(screen.getByLabelText('ভাষা'), { target: { value: 'en' } });
    fireEvent.click(screen.getByRole('button', { name: 'Accounts & payments' }));
    await screen.findByRole('heading', { name: 'Receive / pay' });
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Accounts' })).getByRole('button', { name: 'Items' }));
    fireEvent.click(await screen.findByRole('button', { name: /Add item/ }));
    expect(screen.getByLabelText('Name')).toBeRequired();
    expect(screen.getByLabelText('Unit')).toBeRequired();
    expect(screen.getByLabelText('Code (optional)')).not.toBeRequired();
    expect(screen.getByLabelText('Rate (optional)')).not.toBeRequired();
    expect(globalThis.fetch).not.toHaveBeenCalled();
});
it('finds expense ledger details beyond the first page', async () => {
    for (let index = 0; index < 51; index++)
        await demoRequest('expense-post', { id: crypto.randomUUID(), company, date: '2026-10-25', kind: 'charge', amount: '10000', category: 'Power ' + index, payee: 'Demo payee', method: null, parent: null, reference: '', note: index === 50 ? 'AFTER_FIRST_PAGE' : '' });
    render(<LedgerExplorer company={company} language="en" from="2026-10-01" to="2026-10-25" version={0} parties={[]}/>);
    fireEvent.change(await screen.findByLabelText('Search by name or item code'), { target: { value: 'Power 50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Power 50 Expense' }));
    expect(screen.getByText('AFTER_FIRST_PAGE')).toBeInTheDocument();
    expect(globalThis.fetch).not.toHaveBeenCalled();
});
it('prints the company created by the user in the invoice heading', async () => {
    render(<DemoApp />);
    fireEvent.change(screen.getByLabelText('ভাষা'), { target: { value: 'en' } });
    fireEvent.click(screen.getByRole('button', { name: /Create \/ switch company/ }));
    fireEvent.click(await screen.findByRole('button', { name: /New company/ }));
    fireEvent.change(screen.getByLabelText('Company name'), { target: { value: 'Ajay Trading' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await screen.findByText('ORBIS / Ajay Trading');
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Main navigation' })).getByRole('button', { name: 'Home' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Purchase' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Ajay Trading' })).toBeInTheDocument();
    expect(globalThis.fetch).not.toHaveBeenCalled();
});
it('opens the redesigned dashboard with real demo totals and working business shortcuts', async () => {
    render(<DemoApp />);
    fireEvent.change(screen.getByLabelText('ভাষা'), { target: { value: 'en' } });
    expect(await screen.findByRole('heading', { name: 'At a glance' })).toBeInTheDocument();
    expect(screen.getByText('No entries yet')).toBeInTheDocument();
    expect(screen.getAllByText('₹0.00')).toHaveLength(6);
    expect(screen.getByRole('button', { name: 'Expense details' })).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('More options'));
    fireEvent.click(within(document.querySelector('.workspace-menu-panel') as HTMLElement).getByRole('button',{name:'Parties'}));
    expect(await screen.findByRole('button', { name: /Add party/ })).toBeInTheDocument();
    expect(globalThis.fetch).not.toHaveBeenCalled();
});
it('opens the demo profile, toggles help and requires both reset confirmations', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<DemoApp />);
    fireEvent.change(screen.getByLabelText('ভাষা'), { target: { value: 'en' } });
    fireEvent.click(screen.getByLabelText('More options'));
    fireEvent.click(screen.getByRole('button', { name: 'Account & profile' }));
    expect(screen.getByRole('heading', { name: 'Account & profile' })).toBeInTheDocument();
    const checks = screen.getAllByRole('checkbox');
    fireEvent.click(checks[0]);
    fireEvent.click(checks[checks.length - 1]);
    fireEvent.click(screen.getByRole('button', { name: 'Reset demo' }));
    expect(confirm).toHaveBeenCalledTimes(2);
    await screen.findByRole('heading', { name: 'At a glance' });
});
it('keeps the current draft when leaving bills is cancelled, then returns home when accepted', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<DemoApp />);
    fireEvent.change(screen.getByLabelText('ভাষা'), { target: { value: 'en' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Purchase' }));
    await screen.findByRole('region', { name: 'Purchase invoice' });
    fireEvent.click(screen.getAllByRole('button', { name: 'Home' })[0]);
    expect(screen.getByRole('region', { name: 'Purchase invoice' })).toBeInTheDocument();
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getAllByRole('button', { name: 'Home' })[0]);
    await screen.findByRole('heading', { name: 'At a glance' });
    expect(confirm).toHaveBeenCalledTimes(2);
});

function mountEnglishDemo(){
 const view=render(<DemoApp/>)
 fireEvent.change(screen.getByLabelText('ভাষা'),{target:{value:'en'}})
 return view
}

it('acceptance profile Tutorial checkbox enables actual bill help without an account operation',async()=>{
 const {container}=mountEnglishDemo()
 fireEvent.click(screen.getByLabelText('More options'))
 fireEvent.click(screen.getByRole('button',{name:'Account & profile'}))
 const profile=container.querySelector<HTMLElement>('.kh-profile-panel')!
 const setting=within(profile).getByRole('checkbox',{name:'Tutorial'})
 expect(setting).not.toBeChecked()
 fireEvent.click(setting)
 expect(setting).toBeChecked()
 fireEvent.click(await screen.findByRole('button',{name:'Purchase'}))
 expect(await screen.findByText(/Enter item, quantity and rate or amount/)).toBeVisible()
 expect(globalThis.fetch).not.toHaveBeenCalled()
})

it('acceptance isolated demo Production visibility follows successful company settings only',async()=>{
 const {container}=mountEnglishDemo()
 await screen.findByRole('heading',{name:'At a glance'})
 const menu=()=>within(container.querySelector<HTMLElement>('.workspace-menu-panel')!)
 function settings(){
  fireEvent.click(screen.getByLabelText('More options'))
  fireEvent.click(menu().getByRole('button',{name:'Settings'}))
 }
 settings()
 const enabled=await screen.findByLabelText('Enable production mode')
 expect(enabled).not.toBeChecked()
 fireEvent.click(enabled)
 fireEvent.click(screen.getByRole('button',{name:'Save settings'}))
 await screen.findByText('Settings saved.')
 fireEvent.click(screen.getByLabelText('More options'))
 expect(await menu().findByRole('button',{name:'Production'})).toBeVisible()
 fireEvent.click(screen.getByLabelText('More options'))
 settings()
 fireEvent.click(await screen.findByLabelText('Enable production mode'))
 fireEvent.click(screen.getByRole('button',{name:'Save settings'}))
 await screen.findByText('Settings saved.')
 fireEvent.click(screen.getByLabelText('More options'))
 await waitFor(()=>expect(menu().queryByRole('button',{name:'Production'})).toBeNull())
 expect(globalThis.fetch).not.toHaveBeenCalled()
})

it('acceptance isolated receipt refreshes dashboard money once and stores only the confirmed ledger entry',async()=>{
 const party={...emptyPartyDetails,id:crypto.randomUUID(),company,name:'Fixture Buyer',kind:'customer' as const,receivable:'0',payable:'0'}
 saveDemoParty(party)
 vi.spyOn(window,'confirm').mockReturnValue(true)
 const refresh=vi.fn()
 window.addEventListener('khata-refresh',refresh)
 try{
  mountEnglishDemo()
  fireEvent.click(await screen.findByRole('button',{name:'Accounts & payments'}))
  await screen.findByRole('heading',{name:'Receive / pay'})
  fireEvent.change(screen.getByLabelText('Party'),{target:{value:party.id}})
  fireEvent.change(screen.getByLabelText('Amount'),{target:{value:'25.34'}})
  fireEvent.change(screen.getByLabelText('Reference (optional)'),{target:{value:'ACCEPT-R-1'}})
  expect(refresh).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button',{name:'Review & save'}))
  await screen.findByText('Payment saved.')
  expect(refresh).toHaveBeenCalledOnce()
  const day=today()
  const report=await demoRequest<Report>('report',{company,from:day,to:day,party:party.id,offset:0})
  expect(report.entries).toEqual([expect.objectContaining({amount_minor:'2534',party_id:party.id,reference:'ACCEPT-R-1'})])
  fireEvent.click(within(screen.getByRole('navigation',{name:'Main navigation'})).getByRole('button',{name:'Home'}))
  await screen.findByRole('heading',{name:'At a glance'})
  expect((await screen.findAllByText('₹25.34')).length).toBeGreaterThan(0)
 }finally{window.removeEventListener('khata-refresh',refresh)}
})

it('acceptance wrapper locks demo expense navigation for review then publishes one refresh and persisted charge',async()=>{
 const refresh=vi.fn()
 window.addEventListener('khata-refresh',refresh)
 try{
  mountEnglishDemo()
  fireEvent.click(await screen.findByRole('button',{name:'Expense'}))
  const category=await screen.findByLabelText('Category')
  fireEvent.change(category,{target:{value:'Rent'}})
  fireEvent.change(screen.getByLabelText('Amount'),{target:{value:'37.89'}})
  fireEvent.change(screen.getByLabelText('Settlement'),{target:{value:'bank'}})
  fireEvent.click(screen.getByRole('button',{name:'Review & save'}))
  const nav=within(screen.getByRole('navigation',{name:'Accounts'}))
  await waitFor(()=>expect(nav.getByRole('button',{name:'Reports'})).toBeDisabled())
  const day=today(), range={company,from:day,to:day,offset:0}
  expect((await demoRequest<ExpenseReport>('expense-report',range)).entries).toHaveLength(0)
  fireEvent.click(screen.getByRole('button',{name:'Save'}))
  await screen.findByText('Expense records saved.')
  expect(refresh).toHaveBeenCalledOnce()
  await waitFor(()=>expect(nav.getByRole('button',{name:'Reports'})).toBeEnabled())
  expect((await demoRequest<ExpenseReport>('expense-report',range)).entries).toEqual([expect.objectContaining({amount:'3789',method:'bank',category:'Rent'})])
 }finally{window.removeEventListener('khata-refresh',refresh)}
})

it('acceptance Ledger-specific Reports shortcut opens a separate report view without mutating local records',async()=>{
 const {container}=mountEnglishDemo()
 await screen.findByRole('heading',{name:'At a glance'})
 const workspace=within(container.querySelector<HTMLElement>('.kh-workspace')!)
 const nav=within(workspace.getByRole('navigation',{name:'Accounts'}))
 fireEvent.click(nav.getByRole('button',{name:'Ledger'}))
 await screen.findByRole('heading',{name:'Ledger'})
 const shortcut=workspace.getAllByRole('button',{name:'Reports'}).find(button=>!button.closest('nav'))!
 expect(shortcut).toBeVisible()
 fireEvent.click(shortcut)
 expect(await screen.findByRole('region',{name:'Business reports'})).toBeVisible()
 expect(nav.getByRole('button',{name:'Reports'})).toHaveAttribute('aria-current','page')
 expect(globalThis.fetch).not.toHaveBeenCalled()
})
