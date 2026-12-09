import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ItemStatement } from './ItemStatement';
import { exportLedger } from './ledger-export';
import type { InventoryReport } from '../inventory/model';

vi.mock('./ledger-export', () => ({ exportLedger: vi.fn() }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const selected = { id: 'milk', code: 'M', name: 'Milk', unit: 'litre' };
const warehouses = [{ id: 'stock', code: 'ST', name: 'Stock room' }, { id: 'sale', code: 'SA', name: 'Storefront' }];
const line = { item: selected.id, warehouse: 'stock', to: null, quantity: '1500000', rate: '125' };
const options = { language: 'en' as const, from: '2026-10-01', to: '2026-10-31', item: selected, warehouses };
const document = (fields: Partial<InventoryReport['documents'][number]> = {}): InventoryReport['documents'][number] => ({
    id: 'sale-id', company: 'company', kind: 'sale', code: '', name: '', unit: '', party: null,
    date: '2026-10-10', reference: '', note: '', lines: [line], total: '188', party_name: null, reversed: false, ...fields,
});

it('exports only the selected item with exact quantities, legacy rounding and both transfer godowns', async () => {
    render(<ItemStatement {...options} stocks={[{ item: selected.id, warehouse: 'stock', opening: '5000000', incoming: '1000000', outgoing: '3500000', closing: '2500000' }]} documents={[
        document({ lines: [line, { ...line, item: 'other', quantity: '99000000' }] }),
        document({ id: 'move-id', kind: 'transfer', reference: 'T1', party_name: 'Warehouse office',
            lines: [{ ...line, to: 'sale', quantity: '2000000', rate: '0' }] }),
        document({ id: 'precise-id', reference: 'S2', lines: [{ ...line, quantity: '1000000', rate: '15', unit_rate: '0.155' }] }),
    ]}/>);
    const history = screen.getByRole('table', { name: 'Bills & stock history' });
    expect(within(history).getAllByRole('row')).toHaveLength(4);
    expect(history).not.toHaveTextContent('99');
    expect(history).toHaveTextContent('Stock room → Storefront');
    expect(history).toHaveTextContent('₹1.25');
    expect(screen.getByRole('table', { name: 'Stock' })).toHaveTextContent('2.5 litre');
    fireEvent.click(screen.getByRole('button', { name: 'Download statement' }));
    await waitFor(() => expect(exportLedger).toHaveBeenCalledWith(expect.objectContaining({
        name: 'Milk', from: options.from, to: options.to,
        rows: [
            ['Stock room', '5', '1', '3.5', '2.5'],
            ['Date', 'Bill / reference', 'Party', 'Godown', 'Quantity', 'Rate (INR / unit)'],
            ['2026-10-10', '—', '—', 'Stock room', '1.5', '₹1.25'],
            ['2026-10-10', 'T1', 'Warehouse office', 'Stock room → Storefront', '2', '₹0.00'],
            ['2026-10-10', 'S2', '—', 'Stock room', '1', '₹0.16'],
        ], totals: ['Unit: litre'],
    }), 'xlsx'));
});

it('disables downloads when no item, stock, or movement exists', () => {
    render(<ItemStatement {...options} item={undefined} stocks={[]} documents={[]}/>);
    expect(screen.getByRole('button', { name: 'Download statement' })).toBeDisabled();
    expect(screen.queryByRole('table', { name: 'Bills & stock history' })).not.toBeInTheDocument();
    expect(exportLedger).not.toHaveBeenCalled();
});

it('labels unknown historic godown IDs without fabricating a present-day godown name', async () => {
    render(<ItemStatement {...options} warehouses={[]} item={{ ...selected, unit: '' }} stocks={[]} documents={[document()]}/>);
    fireEvent.click(screen.getByRole('button', { name: 'Download statement' }));
    await waitFor(() => expect(exportLedger).toHaveBeenCalledWith(expect.objectContaining({
        totals: [], rows: [expect.any(Array), ['2026-10-10', '—', '—', '—', '1.5', '₹1.25']],
    }), 'xlsx'));
});
