import { expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { ledgerWorkbook } from './ledger-export';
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
