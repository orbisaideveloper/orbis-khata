import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { OverviewDetails } from './OverviewDetails';
import { BookServicesContext, type BookServices } from '../books-services';
import type { Report } from './model';
import { strFromU8, unzipSync } from 'fflate';
import { exportLedger, ledgerWorkbook } from './ledger-export';
import type { ExpenseReport } from './expense-model';
vi.mock('./LedgerExplorer', () => ({ LedgerExplorer: ({ initialSelection, onBack }: {
        initialSelection?: {
            name: string;
        };
        onBack?: () => void;
    }) => <section><h3>Ledger: {initialSelection?.name}</h3><button type="button" onClick={onBack}>Back to list</button></section> }));
vi.mock('./ledger-export', async importOriginal => ({
    ...await importOriginal<typeof import('./ledger-export')>(),
    exportLedger: vi.fn().mockResolvedValue(undefined),
}));
afterEach(() => { cleanup(); vi.clearAllMocks(); });
const report: Report = { balances: { cash: { opening: '1000', movement: '100', closing: '1100' } }, ledger_balances: {}, parties: [
        { id: 'a', name: 'Customer A', kind: 'customer', receivable: '1000', payable: '0' },
        { id: 'b', name: 'Customer B', kind: 'customer', receivable: '2000', payable: '0' },
        { id: 'z', name: 'Settled customer', kind: 'customer', receivable: '0', payable: '0' },
    ], entries: [], count: 0, as_of: '2026-10-26' };
const expenses: ExpenseReport = { balances: {}, bills: [], categories: [{ name: 'Rent', amount: '2500' }], entries: [], count: 0 };
function mount(kind: 'receivable' | 'payable' | 'cash' | 'bank' | 'liquidity' | 'expenses', request = vi.fn(), r = report) {
    const services: BookServices = { request, saveParty: vi.fn(), saveItem: vi.fn(), deleteParty: vi.fn(), deleteItem: vi.fn(), previous: vi.fn(), expenseBill: vi.fn() };
    const back = vi.fn();
    render(<BookServicesContext.Provider value={services}><OverviewDetails company="company" language="en" from="2026-10-01" to="2026-10-26" version={0} report={r} expenses={expenses} kind={kind} title="Overview" onBack={back}/></BookServicesContext.Provider>);
    return back;
}
it('lists every due party and drills into the selected ledger, then returns to the same list', () => {
    const back = mount('receivable');
    expect(screen.getByText('₹30.00')).toBeInTheDocument();
    expect(screen.queryByText('Settled customer')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Customer B/ }));
    expect(screen.getByRole('heading', { name: 'Ledger: Customer B' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back to list' }));
    expect(screen.getByRole('button', { name: /Customer A/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Back to home/ }));
    expect(back).toHaveBeenCalledOnce();
});
it('opens the expense category ledger and handles a due list with no parties', () => {
    mount('expenses');
    fireEvent.click(screen.getByRole('button', { name: /Rent/ }));
    expect(screen.getByText('Ledger: Rent')).toBeInTheDocument();
    cleanup();
    mount('payable');
    expect(screen.getByText(/No entries for this period/)).toBeInTheDocument();
});
it('loads all cash pages and opens the party behind a receipt', async () => {
    const voucher = { id: 'last', party_id: 'a', party_name: 'Customer A', kind: 'receipt' as const, effective_date: '2026-10-25', amount_minor: '100', debit_account: 'cash' as const, credit_account: 'receivable' as const, reference: 'R51', note: '', reversed: false };
    const request = vi.fn().mockResolvedValue({ ...report, entries: [voucher], count: 51 });
    mount('cash', request, { ...report, count: 51 });
    fireEvent.click(await screen.findByRole('button', { name: 'Customer A' }));
    expect(screen.getByText('Ledger: Customer A')).toBeInTheDocument();
    expect(request).toHaveBeenCalledWith('report', { company: 'company', from: '2026-10-01', to: '2026-10-26', party: null, offset: 50 });
});
it('fails closed when a later page fails, then retries instead of showing an incomplete cash ledger', async () => {
    let failed = false;
    const request = vi.fn(async (operation) => {
        if (operation !== 'report') {
            return null;
        }
        if (!failed) {
            failed = true;
            throw new Error('offline');
        }
        return { ...report, entries: [], count: 51 };
    });
    mount('cash', request, { ...report, count: 51 });
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByText(/No entries for this period/)).toBeInTheDocument();
    expect(request.mock.calls.filter(([operation]) => operation === 'report')).toHaveLength(2);
});

it('exports account balances and explicitly reconciles a historical journal adjustment', async () => {
    const voucher = (id: string, party_name: string, amount_minor: string) => ({
        id, party_id: id, party_name, amount_minor, kind: 'receipt' as const, effective_date: '2026-10-10',
        debit_account: 'cash' as const, credit_account: 'receivable' as const, reference: id, note: '', reversed: false,
    });
    const result = { ...report, entries: [voucher('r1', 'Selected receipt', '2500'), voucher('r2', 'Other account receipt', '9000')], count: 2 };
    const request = vi.fn(async (operation, input) => {
        if (operation === 'report') return result;
        if (operation === 'expense-report') return expenses;
        if (input.action === 'accounts') return [{
            id: 'register', kind: 'cash', name: 'Register', entry_ids: ['r1'],
            balance: input.to === '2026-09-30' ? '10000' : '11000',
        }];
        return null;
    });
    mount('cash', request, result);
    fireEvent.click(await screen.findByRole('button', { name: /Register/ }));
    expect(await screen.findByText('Journal change minus listed transactions')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Download statement' }));
    await waitFor(() => expect(exportLedger).toHaveBeenCalledOnce());
    const [document, kind] = vi.mocked(exportLedger).mock.calls[0];
    expect(kind).toBe('xlsx');
    const sheet = strFromU8(unzipSync(ledgerWorkbook(document))['xl/worksheets/sheet1.xml']);
    for (const expected of ['Register', '2026-10-01', '2026-10-26', 'Selected receipt', '₹100.00', '₹110.00',
        'Balance change according to journal · ₹10.00', 'Net of listed transactions · ₹25.00',
        'Journal change minus listed transactions · −₹15.00']) {
        expect(sheet).toContain(expected);
    }
    expect(sheet).not.toContain('Other account receipt');
});

it('sorts combined cash and bank movements and handles unavailable account opening', async () => {
    const cash = { ...report, entries: [{
        id: 'cash-in', party_id: 'cash-in', party_name: 'Cash receipt', kind: 'receipt' as const,
        effective_date: '2026-10-08', amount_minor: '100', debit_account: 'cash' as const,
        credit_account: 'receivable' as const, reference: 'C1', note: '', reversed: false,
    }, {
        id: 'bank-out', party_id: 'bank-out', party_name: 'Bank payment', kind: 'payment' as const,
        effective_date: '2026-10-10', amount_minor: '50', debit_account: 'payable' as const,
        credit_account: 'bank' as const, reference: 'B1', note: '', reversed: false,
    }], count: 2, balances: { ...report.balances, bank: { opening: '5000', closing: '4950', movement: '-50' } } };
    const request = vi.fn(async (operation, input) => {
        if (operation === 'report') return cash;
        if (operation === 'expense-report') return expenses;
        if (input.action === 'accounts' && input.to === '2026-10-26') {
            return [{ id: 'bank', kind: 'bank', name: 'Main bank', entry_ids: ['bank-out'], balance: '4950' }];
        }
        return [];
    });
    mount('liquidity', request, cash);
    const rows = await screen.findAllByRole('row');
    expect(rows[1]).toHaveTextContent('Bank payment');
    expect(rows[2]).toHaveTextContent('Cash receipt');
    expect(screen.queryByText('Journal change minus listed transactions')).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: /Main bank/ }));
    expect(screen.queryByText('Balance change according to journal')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cash receipt' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Download statement' }));
    await waitFor(() => expect(exportLedger).toHaveBeenCalledOnce());
    expect(vi.mocked(exportLedger).mock.calls[0][0]).toMatchObject({ opening: undefined, totals: ['Money in', '₹0.00', 'Money out', '₹0.50', 'Closing balance', '₹49.50'] });
});
