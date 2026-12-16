import { expect, it, vi } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { exportLedger, ledgerWorkbook } from './ledger-export';
it('exports a real XLSX with Bengali, all rows, totals and no formula execution', () => { const zipped = ledgerWorkbook({ name: 'দুধের দোকান', from: '2026-01-01', to: '2026-10-28', headings: ['Date', 'Bill'], rows: [['2026-10-28', '=WEBSERVICE("evil")'], ['<test>', '₹1,000.00']], opening: '−₹100.00', totals: ['Total', '₹900.00'] }); const files = unzipSync(zipped); expect(Object.keys(files)).toContain('xl/workbook.xml'); const sheet = strFromU8(files['xl/worksheets/sheet1.xml']); expect(sheet).toContain('দুধের দোকান'); expect(sheet).toContain('&lt;test&gt;'); expect(sheet).toContain('WEBSERVICE'); expect(sheet).not.toContain('<f>'); expect(sheet).toContain('₹900.00'); });

it.each([
    ['supplier', ['₹3,850.00', '₹3,350.00', '−₹500.00'], [['12 December', '', 'Payment', 'Cash', '₹0.00', '₹350.00', '−₹500.00']]],
    ['customer', ['₹500.00', '₹200.00', '₹300.00'], [['1 December', '3', 'Sale', '', '₹500.00', '₹100.00', '₹400.00'], ['2 December', '', 'Receipt', '', '₹0.00', '₹100.00', '₹300.00']]],
    ['empty', ['₹0.00', '₹0.00', '₹0.00'], []],
])('aligns %s workbook totals under Bill, Received/paid and Balance', (name, amounts, rows) => {
    const files = unzipSync(ledgerWorkbook({
        name, from: '2026-12-01', to: '2026-12-12', opening: '₹0.00',
        headings: ['Date', 'Bill no.', 'Type', 'Description', 'Bill', 'Received/paid', 'Balance'],
        rows, totals: ['Total', ...amounts], workbookTotals: ['Total', '', '', '', ...amounts],
    }));
    const sheet = strFromU8(files['xl/worksheets/sheet1.xml']);
    const end = rows.length + 5;
    expect(sheet).toContain('r="E4" t="inlineStr"><is><t xml:space="preserve">Bill<');
    expect(sheet).toContain('r="F4" t="inlineStr"><is><t xml:space="preserve">Received/paid<');
    expect(sheet).toContain('r="G4" t="inlineStr"><is><t xml:space="preserve">Balance<');
    for (const [index, amount] of amounts.entries()) {
        expect(sheet).toContain('r="' + 'EFG'[index] + end + '" t="inlineStr"><is><t xml:space="preserve">' + amount+'<');
        expect(sheet).toContain('r="' + 'BCD'[index] + end + '" t="inlineStr"><is><t xml:space="preserve"></t>');
    }
});

it('prints a full-width budget document with one line and right-aligned amounts without altering other reports', async () => {
    const printer = await import('../native/ledger-print');
    const print = vi.spyOn(printer, 'printLedgerHtml').mockResolvedValue(undefined);
    try {
        const doc = { name: 'Home / Repairs', from: '2026-12-01', to: '2026-12-12', headings: ['Date', 'Description', 'Amount'],
            rows: [['2026-12-02', 'Repair & fittings', '₹800.00']], totals: ['Spent: ₹800.00'] };
        await exportLedger({...doc, layout:'budget-statement', singleLineColumns:[1]}, 'print');
        const html = print.mock.lastCall?.[1];
        expect(html).toContain('<colgroup><col style="width:16%"><col><col style="width:18%"></colgroup>');
        expect(html).toContain('td:last-child{text-align:right;white-space:nowrap}');
        expect(html).toContain('<td class="one-line">Repair &amp; fittings</td><td>₹800.00</td>');
        await exportLedger(doc, 'print');
        expect(print.mock.lastCall?.[1]).not.toContain('<colgroup>');
    } finally {
        print.mockRestore();
    }
});


it('prints a flat Today summary above the category table with no duplicate footer', async () => {
    const printer = await import('../native/ledger-print');
    const print = vi.spyOn(printer, 'printLedgerHtml').mockResolvedValue(undefined);
    try {
        await exportLedger({
            name: 'Today', from: '13/12/2026', to: '13/12/2026', layout: 'today-statement', numberedA4: true,
            headings: ['Date','Description','Name','Category','Received','Paid'],
            rows: [['13/12/2026','Test & note','Named','Food','₹3.00','—']], totals: ['Do not repeat'],
            statementSummary: [
                {label:'Opening balance', amount:'₹6.00'}, {label:'Total received', amount:'₹3.00'},
                {label:'Total paid', amount:'₹0.00'}, {label:'Day total (net)', amount:'₹3.00'},
                {label:'Closing balance', amount:'₹9.00'},
            ],
        }, 'print');
        const { body, head } = new DOMParser().parseFromString(print.mock.lastCall![1], 'text/html');
        expect(head.querySelector('style')?.textContent).toContain('counter(page)');
        expect([...body.children].map(node=>node.tagName)).toEqual(['H1','P','DL','TABLE']);
        expect(body.querySelector('p')?.textContent).toBe('13/12/2026');
        expect(body.querySelector('tbody td:nth-child(2)')?.textContent).toBe('Test & note');
        expect(body.querySelector('tbody td:nth-child(4)')?.textContent).toBe('Food');
        expect([...body.querySelectorAll('dt')].map(term=>term.textContent)).toEqual([
            'Opening balance','Total received','Total paid','Day total (net)','Closing balance',
        ]);
        expect(body.querySelector('dd:last-child')?.textContent).toBe('₹6.00');
        expect(body.querySelector('dl div:last-child dd')?.textContent).toBe('₹9.00');
        expect(body.querySelector('tfoot')).toBeNull();
        expect(body.textContent).not.toContain('Do not repeat');
    } finally { print.mockRestore(); }
});

it.each([
    { landscape: false, numbered: false, width: 720, height: 960, padding: 30 },
    { landscape: false, numbered: true, width: 720, height: 1023, padding: 30 },
    { landscape: true, numbered: true, width: 1050, height: 693, padding: 20 },
    { landscape: true, numbered: false, width: 1050, height: 693, padding: 20 },
])('preserves PDF page dimensions for landscape=$landscape, numbered=$numbered', async ({ landscape, numbered, width, height, padding }) => {
    const pdfModule = await import('../billing/bill-pdf');
    const documents = await import('../native/open-document');
    const pdf = new File([], 'ledger.pdf', { type: 'application/pdf' });
    const render = vi.spyOn(pdfModule, 'createBillPdf').mockResolvedValue(pdf);
    const open = vi.spyOn(documents, 'openDocument').mockResolvedValue('downloaded');
    try {
        await expect(exportLedger({
            name: 'Ledger', from: '2026-12-15', to: '2026-12-16', headings: ['Date'], rows: [['2026-12-16']],
            totals: [], landscape, numberedA4: numbered,
        }, 'pdf')).resolves.toBe('downloaded');
        expect(render).toHaveBeenCalledExactlyOnceWith([expect.any(HTMLElement)], 'Ledger-ledger', numbered, landscape ? 'landscape' : 'portrait');
        const firstPage = render.mock.calls[0][0][0];
        expect(firstPage.style.width).toBe(width + 'px');
        expect(firstPage.style.minHeight).toBe(height + 'px');
        expect(firstPage.style.padding).toBe(padding + 'px');
        expect(firstPage.querySelector('tbody')?.textContent ?? firstPage.querySelector('table')?.textContent).toContain('2026-12-16');
    } finally {
        render.mockRestore();
        open.mockRestore();
    }
});
