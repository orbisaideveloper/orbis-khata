import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AccountBreakdown } from './AccountBreakdown';
import { BookServicesContext, type BookServices } from '../books-services';
import { defaultSettings } from './workspace-contract';
afterEach(cleanup);
it('returns the selected account opening and closing from their respective statement dates', async () => {
    const select = vi.fn();
    const request = vi.fn(async (_op, input) => input.action === 'settings' ? defaultSettings() : [
        { id: 'b', name: 'Bank two', kind: 'bank', balance: input.to === '2026-09-30' ? '340' : '-100', entry_ids: ['v'] },
    ]);
    render(<BookServicesContext.Provider value={{ request } as unknown as BookServices}>
        <AccountBreakdown company="c" language="en" kind="bank" from="2026-10-01" to="2026-10-28" onSelect={select}/>
    </BookServicesContext.Provider>);
    fireEvent.click(await screen.findByRole('button', { name: /Bank two/ }));
    expect(select).toHaveBeenCalledWith(expect.objectContaining({ entry_ids: ['v'], opening: '340', balance: '-100' }));
    fireEvent.click(screen.getByRole('button', { name: 'All accounts' }));
    expect(select).toHaveBeenLastCalledWith(null);
});
it('reports unavailable account data', async () => { const request = vi.fn().mockRejectedValue(Error('offline')); render(<BookServicesContext.Provider value={{ request } as unknown as BookServices}><AccountBreakdown company="c" language="en" kind="cash" from="2026-10-01" to="2026-10-28" onSelect={() => { }}/></BookServicesContext.Provider>); expect(await screen.findByText('Account details unavailable.')).toBeInTheDocument(); });
