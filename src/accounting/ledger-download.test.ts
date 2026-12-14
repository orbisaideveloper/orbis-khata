import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { exportLedger } from './ledger-export';
const pdf = vi.hoisted(() => vi.fn());
vi.mock('../billing/bill-pdf', () => ({ createBillPdf: pdf, numberedA4SheetHeight: 1023 }));
const data = { name: 'দোকান', from: '2026-10-01', to: '2026-10-28', headings: ['Date', 'Bill'], rows: Array.from({ length: 30 }, (_, i) => ['2026-10-20', 'S' + i]), opening: '₹0.00', totals: ['Total', '₹100.00'] };
beforeEach(() => { vi.useFakeTimers(); vi.spyOn(window, 'open').mockReturnValue(null); pdf.mockResolvedValue(new File(['pdf'], 'ledger.pdf', { type: 'application/pdf' })); vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:test'), revokeObjectURL: vi.fn() })); vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => { }); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
it('downloads multipage ledger PDF and cleans temporary DOM and object URLs', async () => { await exportLedger(data, 'pdf'); expect(pdf).toHaveBeenCalled(); expect(pdf.mock.calls[0][0]).toHaveLength(2); expect(document.querySelector('section')).toBeNull(); vi.runAllTimers(); expect(URL.revokeObjectURL).toHaveBeenCalled(); });
it('downloads a real workbook and uses native PDF sharing when supported', async () => { await exportLedger(data, 'xlsx'); Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true }); const share = vi.fn().mockResolvedValue(undefined); Object.defineProperty(navigator, 'share', { configurable: true, value: share }); await exportLedger({ ...data, rows: [] }, 'share'); expect(share).toHaveBeenCalled(); });
it('ignores share cancellation and propagates genuine failures', async () => { Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true }); Object.defineProperty(navigator, 'share', { configurable: true, value: vi.fn().mockRejectedValue(Object.assign(Error('cancel'), { name: 'AbortError' })) }); await expect(exportLedger(data, 'share')).resolves.toBeUndefined(); Object.defineProperty(navigator, 'share', { configurable: true, value: vi.fn().mockRejectedValue(Error('broken')) }); await expect(exportLedger(data, 'share')).rejects.toThrow('broken'); });

it('keeps the last wrapped A4 row with totals, repeating the header without losing a row', async () => {
    const bounds = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        if (this.matches('table')) return { top: 0, bottom: 80 + 80 * this.children.length } as DOMRect;
        if (this.matches('table + p')) return { top: 0, bottom: 150 + 86 * (this.previousElementSibling?.children.length ?? 0) } as DOMRect;
        return { top: 0, bottom: 0 } as DOMRect;
    });
    pdf.mockClear();
    const rows = data.rows.slice(0, 19);
    try {
        await exportLedger({ ...data, numberedA4: true, rows }, 'pdf');
        const [pages, , numbered] = pdf.mock.lastCall as [HTMLElement[], string, boolean];
        expect(numbered).toBe(true);
        expect(pages.map(page => page.querySelectorAll('td:last-child').length)).toEqual([10, 8, 1]);
        expect(pages.map(page => [...page.querySelectorAll('th')].map(th => th.textContent))).toEqual([data.headings, data.headings, data.headings]);
        expect(pages.flatMap(page => [...page.querySelectorAll('td:last-child')].map(td => td.textContent))).toEqual(rows.map(row => row[1]));
        expect(pages.slice(0, 2).every(page => !page.querySelector('table + p'))).toBe(true);
        expect(pages[2].querySelector('table + p')?.textContent).toBe('Total · ₹100.00');
        expect(document.querySelector('section')).toBeNull();
    } finally {
        bounds.mockRestore();
    }
});
