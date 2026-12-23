import { StrictMode } from 'react';
import { cleanup, act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import CustomerView from './CustomerView';
import { requestKhata, requestOnlineCustomerView } from '../accounting/api';
vi.mock('../accounting/api', () => ({ requestKhata: vi.fn(), requestOnlineCustomerView: vi.fn() }));
const native = vi.hoisted(() => vi.fn(() => false));
vi.mock('../native-local/route', () => ({ androidLocalFirst: native }));
afterEach(() => { cleanup(); native.mockReturnValue(false); });
const request = vi.mocked(requestKhata);
const incoming = { id: 'in', organizationId: 'legacy-org', partyId: 'legacy-party', organization: 'Original books', party: 'Own party', partyType: 'SELLER', recipient: 'ORB-U-23456789', status: 'pending', outgoing: false };
const outgoing = { ...incoming, id: 'out', party: 'Other party', outgoing: true, status: 'accepted' };
const statement = { party: 'Own party', source: 'Original books', sourceRole: 'Stockist', direction: 'pay', from: '2026-10-01', to: '2026-10-31', opening: '-501', balance: '1000', rows: [{ id: 'payment', date: '2026-10-31', reference: 'P1', kind: 'payment', business: '0', money: '1000', balance: '1000', split: { cashPaise: '500', pwtPaise: '500' } }, { id: 'sale', date: '2026-10-31', reference: 'S1', kind: 'POSTED', business: '2000', money: '0', quantity: '4', returned: '1',netQuantity:'3',gross:'2000', rate: '500', commission: '50', tds: '5', balance: '1000' }], total: 101, next: 100 };
let links: unknown[];
beforeEach(() => {
    links = [];
    request.mockReset().mockImplementation(async (_op, input) => {
        const command = input as {
            action: string;
            id: string;
        };
        if (command.action === 'list')
            return links;
        if (command.action === 'choices')
            return [{ organizationId: 'org', organization: 'Original books', partyId: 'party', party: 'Own party', partyType: 'SELLER' }];
        if (command.action === 'statement')
            return statement;
        return { saved: true };
    });
});
function mount(language: 'en' | 'bn' | 'hi' = 'en') { const onBack = vi.fn(), onBooks = vi.fn(); render(<CustomerView language={language} onBack={onBack} onBooks={onBooks}/>); return { onBack, onBooks }; }
function management() {
    const details = screen.getByText('Links and other options').closest('details')!;
    details.open = true;
    return within(details);
}
async function openFirstStatement() {
    const list = document.querySelector('.lottery-customer-senders') as HTMLElement;
    const button = await within(list).findByRole('button', { name: /View statement/ });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
}
it('opens a lightweight view without any full workspace request and keeps own books separate', async () => { const { onBack, onBooks } = mount(); await screen.findByText('No statements yet.'); expect(request).toHaveBeenCalledExactlyOnceWith('party-sharing', { action: 'list' }); expect(screen.queryByText('Your statement — read only')).not.toBeInTheDocument(); const bar = screen.getByRole('navigation', { name: 'Customer view navigation' }); fireEvent.click(screen.getByRole('button', { name: 'Back' })); fireEvent.click(within(bar).getByRole('button', { name: 'Home' })); fireEvent.click(within(bar).getByRole('button', { name: 'Lottery' })); expect(onBack).toHaveBeenCalledTimes(2); expect(onBooks).toHaveBeenCalledOnce(); });
it('accepts invitations, shows read-only statements and paginates without edit/payment actions', async () => { links = [incoming, outgoing]; mount(); fireEvent.click(await screen.findByRole('button', { name: 'Accept' })); await waitFor(() => expect(request).toHaveBeenCalledWith('party-sharing', { action: 'accept', id: 'in' })); links = [{ ...incoming, status: 'accepted' }, outgoing]; fireEvent.click(management().getByRole('button', { name: 'Refresh' })); await openFirstStatement(); await screen.findByRole('table'); expect(screen.getByText('−₹5.01')).toBeVisible(); expect(screen.getByText(/Original books · Stockist/)).toBeVisible(); expect(screen.queryByRole('button', { name: /Pay ₹|Save|Edit/ })).not.toBeInTheDocument(); fireEvent.click(screen.getByRole('button', { name: 'Next page' })); await waitFor(() => expect(request).toHaveBeenCalledWith('party-sharing', expect.objectContaining({ action: 'statement', id: 'in', offset: 100 }))); fireEvent.click(screen.getByRole('button', { name: 'Previous page' })); await waitFor(() => expect(request).toHaveBeenLastCalledWith('party-sharing', expect.objectContaining({ offset: 0 }))); });
it('requires confirmation for revoke and removes stale statement on access error', async () => { links = [{ ...incoming, status: 'accepted' }, outgoing]; mount(); await within(document.querySelector('.lottery-customer-senders') as HTMLElement).findByRole('button', { name: /View statement/ }); fireEvent.click(management().getByRole('button', { name: 'Remove link' })); const dialog = screen.getByRole('alertdialog'); fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' })); expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument(); fireEvent.click(screen.getByRole('button', { name: 'Remove link' })); fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove link' })); await waitFor(() => expect(request).toHaveBeenCalledWith('party-sharing', { action: 'decline', id: 'in' })); await openFirstStatement(); await screen.findByRole('table'); request.mockRejectedValueOnce(new Error('revoked')); fireEvent.click(screen.getByRole('button', { name: 'Show' })); await screen.findByRole('alert'); expect(screen.queryByRole('table')).not.toBeInTheDocument(); });
it('declines an invitation and supports Bengali/Hindi labels', async () => { links = [incoming]; mount('bn'); fireEvent.click(await screen.findByRole('button', { name: 'বাদ দিন' })); await waitFor(() => expect(request).toHaveBeenCalledWith('party-sharing', { action: 'decline', id: 'in' })); expect(screen.getByRole('heading', { name: 'গ্রাহক ভিউ' })).toBeVisible(); });
it('does not submit twice while a request is pending or retain a response after unmount', async () => { let resolve!: (value: unknown) => void; request.mockReturnValueOnce(new Promise(done => { resolve = done; })); const result = render(<CustomerView language="hi" onBack={() => { }} onBooks={() => { }}/>); screen.getByText('लिंक और अन्य विकल्प').closest('details')!.open = true; expect(screen.getByRole('button', { name: 'रीफ़्रेश' })).toBeDisabled(); result.unmount(); await act(async () => resolve([])); expect(request).toHaveBeenCalledTimes(1); });
it('loads correctly under React StrictMode effect replay', async () => { render(<StrictMode><CustomerView language="en" onBack={() => { }} onBooks={() => { }}/></StrictMode>); await screen.findByText('No statements yet.'); expect(screen.queryByRole('status')).not.toBeInTheDocument(); });

it('shows only incoming personal statements and keeps owner management out of Customer view',async()=>{links=[incoming,outgoing];mount();await screen.findByText('Original books · Own party');expect(screen.queryByText(/Other party/)).not.toBeInTheDocument();expect(screen.queryByRole('button',{name:'Link account'})).not.toBeInTheDocument();expect(screen.queryByRole('heading',{name:'Accounts you shared'})).not.toBeInTheDocument();});

it('refreshes the open statement from saved source data and returns to page one without changing dates',async()=>{
 links=[{...incoming,status:'accepted'}];mount();await openFirstStatement();await screen.findByRole('table');
 const initial=request.mock.calls.find(([,input])=>(input as {action:string}).action==='statement')![1];
 fireEvent.click(screen.getByRole('button',{name:'Next page'}));await waitFor(()=>expect(request).toHaveBeenLastCalledWith('party-sharing',expect.objectContaining({offset:100})));
 const updated=structuredClone(statement);updated.balance='123456';updated.rows[0].money='2500';request.mockImplementation(async(_op,input)=>(input as {action:string}).action==='list'?links:updated);
 fireEvent.click(screen.getByRole('button',{name:'Refresh'}));await screen.findByText('₹25.00');expect(request).toHaveBeenLastCalledWith('party-sharing',{...initial as object,offset:0});expect(screen.getByText('₹1,234.56')).toBeVisible();expect(screen.getByRole('button',{name:'Previous page'})).toBeDisabled();expect(screen.getByText(/Last checked:/)).toBeVisible();
});
it('includes the previous month by default and supports explicit monthly and custom periods',async()=>{
 vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-11-02T10:00:00Z'));
 try{links=[{...incoming,status:'accepted'}];mount();await openFirstStatement();await screen.findByRole('table');
 expect(request).toHaveBeenLastCalledWith('party-sharing',{action:'statement',id:'in',from:'2026-10-04',to:'2026-11-02',offset:0});
 for(const [label,from,to] of [['This month','2026-11-01','2026-11-02'],['Previous month','2026-10-01','2026-10-31'],['Last 30 days','2026-10-04','2026-11-02']]){
 fireEvent.click(screen.getByRole('button',{name:label}));expect(screen.queryByRole('table')).not.toBeInTheDocument();expect(screen.queryByText(/Last checked:/)).not.toBeInTheDocument();fireEvent.click(screen.getByRole('button',{name:'Show'}));await screen.findByRole('table');expect(request).toHaveBeenLastCalledWith('party-sharing',expect.objectContaining({from,to}));}
 fireEvent.change(screen.getByLabelText('From'),{target:{value:'2026-10-30'}});fireEvent.change(screen.getByLabelText('To'),{target:{value:'2026-11-01'}});fireEvent.click(screen.getByRole('button',{name:'Show'}));await screen.findByRole('table');expect(request).toHaveBeenLastCalledWith('party-sharing',expect.objectContaining({from:'2026-10-30',to:'2026-11-01'}));
 }finally{vi.useRealTimers();}
});
it('removes a revoked statement on refresh without requesting its financial data',async()=>{
 links=[{...incoming,status:'accepted'}];mount();await openFirstStatement();await screen.findByRole('table');links=[{...incoming,status:'revoked'}];request.mockClear();fireEvent.click(screen.getByRole('button',{name:'Refresh'}));await screen.findByText('No statements yet.');expect(management().getByText(/Closed/)).toBeInTheDocument();expect(screen.queryByRole('table')).not.toBeInTheDocument();expect(request).toHaveBeenCalledExactlyOnceWith('party-sharing',{action:'list'});
});
it('returns to account selection before leaving Customer view',async()=>{
 links=[{...incoming,status:'accepted'}];const {onBack}=mount();await openFirstStatement();await screen.findByRole('table');fireEvent.click(screen.getByRole('button',{name:'Back'}));expect(screen.queryByRole('table')).not.toBeInTheDocument();expect(onBack).not.toHaveBeenCalled();expect(within(document.querySelector('.lottery-customer-senders') as HTMLElement).getByRole('button',{name:/View statement/})).toBeVisible();
});
it('hides stale balances and checked time after a failed refresh',async()=>{
 links=[{...incoming,status:'accepted'}];mount();await openFirstStatement();await screen.findByRole('table');request.mockImplementation(async(_op,input)=>{if((input as {action:string}).action==='list')return links;throw new Error('offline');});fireEvent.click(screen.getByRole('button',{name:'Refresh'}));await screen.findByRole('alert');expect(screen.queryByRole('table')).not.toBeInTheDocument();expect(screen.queryByText(/Last checked:/)).not.toBeInTheDocument();
});
it('does not fetch financial data after unmount during a refresh',async()=>{
 links=[{...incoming,status:'accepted'}];mount();await openFirstStatement();await screen.findByRole('table');let resolve!:(value:unknown)=>void;request.mockReturnValueOnce(new Promise(done=>{resolve=done;}));request.mockClear();fireEvent.click(screen.getByRole('button',{name:'Refresh'}));expect(screen.getByRole('button',{name:'Refresh'})).toBeDisabled();cleanup();await act(async()=>resolve(links));expect(request).toHaveBeenCalledExactlyOnceWith('party-sharing',{action:'list'});
});
it('keeps four direct shortcuts on the bottom bar and exposes settings in the shared R3 dialog', async () => {
 const help=vi.fn(), onBack=vi.fn(), onBooks=vi.fn(), select=vi.fn();
 render(<CustomerView language="en" onBack={onBack} onBooks={onBooks} onSelect={select}
   menu={{settings:<button type="button">Profile</button>,onHelp:help,onLogout:vi.fn()}}/>);
 await screen.findByText('No statements yet.');
 const nav=screen.getByRole('navigation',{name:'Customer view navigation'});
 expect(within(nav).getAllByRole('button').map(button=>button.textContent)).toEqual(['Home','Khata Boi','Lottery','Lottery results']);
 fireEvent.click(within(nav).getByRole('button',{name:'Khata Boi'}));
 fireEvent.click(within(nav).getByRole('button',{name:'Lottery results'}));
 expect(select.mock.calls).toEqual([['khata'],['results']]);
 fireEvent.click(screen.getByRole('button',{name:'Open navigation'}));
 const menu=screen.getByRole('dialog',{name:'Menu'});
 fireEvent.click(within(menu).getByRole('button',{name:'Settings'}));
 const settings=screen.getByRole('dialog',{name:'Settings'});
 expect(within(settings).getByRole('button',{name:'Profile'})).toBeVisible();
 expect(within(settings).getByText(/Version: Web/)).toBeVisible();
 fireEvent.click(within(settings).getByRole('button',{name:'Close'}));
 expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
 expect(request).toHaveBeenCalledExactlyOnceWith('party-sharing',{action:'list'});
});

it('Home returns from the statement before leaving the module, and ignores its late reply', async () => {
    links = [{ ...incoming, status: 'accepted' }];
    let resolve!: (value: unknown) => void;
    request.mockImplementation(async (_op,input) =>
        (input as { action: string }).action === 'list' ? links : await new Promise(done => { resolve = done; }));
    const { onBack } = mount();
    await openFirstStatement();
    expect(request).toHaveBeenLastCalledWith('party-sharing', expect.objectContaining({ action:'statement',id:'in' }));
    const home = within(screen.getByRole('navigation', { name:'Customer view navigation' })).getByRole('button',{name:'Home'});
    fireEvent.click(home);
    expect(onBack).not.toHaveBeenCalled();
    await act(async () => resolve(statement));
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /Original books.*View statement/ })).toBeEnabled();
    fireEvent.click(home);
    expect(onBack).toHaveBeenCalledOnce();
});

it('opens linked statements inside Android using the authenticated online view', async () => {
    native.mockReturnValue(true);
    const online = vi.mocked(requestOnlineCustomerView);
    online.mockResolvedValueOnce([{ ...incoming, status: 'accepted' }]).mockResolvedValueOnce(statement);
    render(<CustomerView actor="customer-id" language="en" onBack={vi.fn()} onBooks={vi.fn()}/>);
    await openFirstStatement();
    expect(await screen.findByRole('table')).toBeVisible();
    expect(online).toHaveBeenNthCalledWith(1, 'customer-id', { action: 'list' });
    expect(online).toHaveBeenNthCalledWith(2, 'customer-id', expect.objectContaining({ action: 'statement', id: 'in' }));
    expect(request).not.toHaveBeenCalled();
});

it('blocks a second period submit while the first is pending and unlocks after an error', async () => {
    links = [{ ...incoming, status: 'accepted' }];
    mount();
    await openFirstStatement();
    await screen.findByRole('table');
    const show = screen.getByRole('button', { name: 'Show' });
    const form = show.closest('form')!;
    let reject!: (error: Error) => void;
    request.mockClear();
    request.mockReturnValueOnce(new Promise((_, fail) => { reject = fail; }));
    act(() => {
        fireEvent.submit(form);
        fireEvent.submit(form);
    });
    expect(show).toBeDisabled();
    expect(request).toHaveBeenCalledExactlyOnceWith('party-sharing',
        expect.objectContaining({ action: 'statement', id: 'in', offset: 0 }));
    await act(async () => reject(new Error('fixture network failure')));
    await screen.findByRole('alert');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(show).toBeEnabled();
    fireEvent.click(show);
    await screen.findByRole('table');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(request).toHaveBeenCalledTimes(2);
});

it('keeps pending invitations actionable and does not merge accepted same-name suppliers', async () => {
    const current = { ...incoming, status: 'accepted', recentStatement: true };
    links = [current, { ...current, id: 'different', party: 'Second party' }, { ...incoming, id: 'pending', recentStatement: true }];
    mount();
    expect(await screen.findByRole('button', { name: 'Accept' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Sent to me' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Pending invitations' })).toBeVisible();
    expect(screen.getAllByRole('button', { name: /Original books.*View statement/ })).toHaveLength(2);
    links = [current, { ...current, id: 'different', party: 'Second party' }];
    fireEvent.click(management().getByRole('button', { name: 'Refresh' }));
    const cards = await screen.findAllByRole('button', { name: /Original books.*View statement/ });
    expect(cards).toHaveLength(2);
    expect(cards[0]).toHaveTextContent('Own party');
    expect(cards[1]).toHaveTextContent('Second party');
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Pending invitations' })).not.toBeInTheDocument());
});
it('does not touch legacy incoming or link-management APIs in the dedicated Android test build', async () => {
    vi.stubEnv('VITE_KHATA_QA_CENTRE','true');
    native.mockReturnValue(true);
    const online = vi.mocked(requestOnlineCustomerView);
    online.mockClear();
    try {
        mount();
        await screen.findByText('No statements yet.');
        expect(management().queryByRole('button', { name: 'Refresh' })).not.toBeInTheDocument();
        expect(online).not.toHaveBeenCalled();
        expect(request).not.toHaveBeenCalled();
    } finally { vi.unstubAllEnvs(); }
});
