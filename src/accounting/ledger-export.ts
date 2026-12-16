import { createBillPdf, landscapeA4RasterWidth, numberedA4LandscapeHeight, numberedA4SheetHeight } from '../billing/bill-pdf';
import { strToU8, zipSync } from 'fflate';
import { canShareFile, shareCancelled, shareFile } from '../native/share-file';
import { downloadDocument, openDocument } from '../native/open-document';
export type LedgerExport = {
    name: string;
    from: string;
    to: string;
    headings: string[];
    rows: string[][];
    opening?: string;
    totals: string[];
    workbookTotals?: string[];
    layout?: 'party-statement' | 'budget-statement' | 'budget-summary' | 'range-statement' | 'today-statement';
    singleLineColumns?: readonly number[];
    fullRows?: boolean;
    numberedA4?: boolean;
    landscape?: boolean;
    exportNote?: string;
    statementSummary?: readonly { label: string; amount: string }[];
    statementHeading?: { issuer: string; partyLabel: string };
};
function xml(value: string) { return value.replace(/[&<>"']/gu, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[char]!)).split('').filter(char => { const n = char.codePointAt(0) ?? 0; return n >= 32 || n === 9 || n === 10 || n === 13; }).join(''); }
export function ledgerWorkbook(data: LedgerExport): Uint8Array {
    const rows = [[data.name], [data.from + ' — ' + data.to], ...(data.opening === undefined ? [] : [['Opening', data.opening]]), data.headings, ...data.rows, data.workbookTotals ?? data.totals];
    const sheet = '<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' + rows.map((row, i) => '<row r="' + (i + 1) + '">' + row.map((cell, j) => '<c r="' + String.fromCodePoint(65 + j) + (i + 1) + '" t="inlineStr"><is><t xml:space="preserve">' + xml(cell) + '</t></is></c>').join('') + '</row>').join('') + '</sheetData></worksheet>';
    return zipSync({
        '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'),
        '_rels/.rels': strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'),
        'xl/workbook.xml': strToU8('<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Ledger" sheetId="1" r:id="rId1"/></sheets></workbook>'),
        'xl/_rels/workbook.xml.rels': strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'),
        'xl/worksheets/sheet1.xml': strToU8(sheet),
    });
}
const budgetDateWidth = '16%';
const budgetAmountWidth = '18%';
const budgetColumns = '<colgroup><col style="width:' + budgetDateWidth + '"><col><col style="width:' + budgetAmountWidth + '"></colgroup>';

const rangeWidths = [16, 18, 17, 33, 16];
const todayWidths = [13, 30, 14, 15, 14, 14];
const todayColumns = '<colgroup>' + todayWidths.map(width => '<col style="width:' + width + '%">').join('') + '</colgroup>';
const rangeColumns = '<colgroup>' + rangeWidths.map(width => '<col style="width:' + width + '%">').join('') + '</colgroup>';

function budgetPdfCellStyle(index: number, header: boolean) {
    if (index === 2) return 'text-align:right;white-space:nowrap;' + (header ? 'width:' + budgetAmountWidth + ';' : '');
    return index === 0 && header ? 'width:' + budgetDateWidth + ';' : '';
}

function ledgerDateLabel(data: LedgerExport) {
    return data.layout === 'today-statement' ? data.from : data.from + ' — ' + data.to;
}

function statementSummary(data: LedgerExport) {
    const summary = document.createElement('dl');
    summary.className = 'ledger-statement-summary';
    summary.style.cssText = 'display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px;'
        + 'border-block:1px solid #adc5d9;padding:9px 0;margin:0 0 14px;font-size:11px;break-inside:avoid;';
    for (const { label, amount } of data.statementSummary ?? []) {
        const group = document.createElement('div');
        const term = document.createElement('dt');
        const value = document.createElement('dd');
        term.textContent = label;
        value.textContent = amount;
        value.style.cssText = 'margin:3px 0 0;font-weight:bold;overflow-wrap:anywhere;';
        group.append(term,value);
        summary.append(group);
    }
    return summary;
}

function pdfHeading(sheet: HTMLElement, data: LedgerExport, first: boolean) {
    const heading = document.createElement('h1');
    const party = data.statementHeading;
    heading.textContent = party?.issuer ?? data.name;
    sheet.append(heading);
    if (party) {
        const subject = document.createElement('h2');
        subject.textContent = party.partyLabel + ': ' + data.name;
        subject.style.cssText = 'font-size:17px;margin:0 0 12px;overflow-wrap:anywhere;';
        heading.style.overflowWrap = 'anywhere';
        sheet.append(subject);
    }
    const dates = document.createElement('p');
    if (data.layout === 'party-statement') {
        sheet.style.color = '#12324d';
        heading.style.cssText = 'font-size:26px;margin:0 0 12px;overflow-wrap:anywhere;';
        dates.style.cssText = 'display:inline-block;background:#ecf6ff;border:1px solid #cce5f8;border-radius:20px;padding:5px 12px;margin:0 0 16px;';
    }
    dates.textContent = ledgerDateLabel(data) + (data.opening === undefined ? '' : ' · Opening ' + data.opening);
    sheet.append(dates);
    if (data.exportNote) {
        const note = document.createElement('p');
        note.textContent = data.exportNote;
        sheet.append(note);
    }
    if (data.landscape) {
        heading.style.cssText = 'margin:0 0 5px;font-size:19px;';
        if (party) (sheet.querySelector('h2'))?.style.setProperty('margin', '0 0 3px');
        for (const note of sheet.querySelectorAll('p')) note.style.cssText = 'margin:0 0 4px;font-size:10px;';
    }
    if (first && data.statementSummary) sheet.append(statementSummary(data));
}

function alignPdfCell(cell: HTMLTableCellElement, data: LedgerExport, index: number, header: boolean) {
    switch (data.layout) {
    case 'budget-statement':
        cell.style.cssText += budgetPdfCellStyle(index, header);
        break;
    case 'range-statement':
        if (header) cell.style.width = rangeWidths[index] + '%';
        if (index === 4) {
            cell.style.textAlign = 'right';
            cell.style.whiteSpace = 'nowrap';
        }
        break;
    case 'today-statement':
        if (header) cell.style.width = todayWidths[index] + '%';
        if (index >= data.headings.length - 2) cell.style.textAlign = 'right';
        break;
    case 'budget-summary':
        if (index > 0) cell.style.textAlign = 'right';
        break;
    }
}

function pdfRow(row: string[], data: LedgerExport, header: boolean) {
    const tr = document.createElement('tr');
    for (const [index, value] of row.entries()) {
        const cell = document.createElement(header ? 'th' : 'td');
        cell.textContent = value;
        cell.style.cssText = 'border-bottom:1px solid #d6e7dc;padding:8px 3px;overflow-wrap:anywhere;font-size:11px;text-align:left;';
        if (data.landscape) cell.style.cssText = 'border-bottom:1px solid #d8e4f3;padding:3px;overflow-wrap:anywhere;font-size:10px;line-height:1.35;text-align:right;';
        if (data.landscape && header) cell.style.background = '#ecf3fd';
        alignPdfCell(cell, data, index, header);
        if (!header && data.singleLineColumns?.includes(index)) cell.style.cssText += 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
        tr.append(cell);
    }
    return tr;
}

function pdfBodyBottom(sheet: HTMLElement, child: HTMLElement) {
    return child.getBoundingClientRect().bottom - sheet.getBoundingClientRect().top;
}

function fillPdfTable(sheet: HTMLElement, table: HTMLTableElement, data: LedgerExport, offset: number, limit: number, bodyBottom?: number) {
    table.append(pdfRow(data.headings, data, true));
    let consumed = 0;
    while (consumed < limit) {
        const tr = pdfRow(data.rows[offset + consumed], data, false);
        table.append(tr);
        const used = pdfBodyBottom(sheet, table);
        // Keep the next whole wrapped row for the next sheet; always make progress.
        if (bodyBottom !== undefined && consumed > 0 && used > bodyBottom) {
            tr.remove();
            break;
        }
        consumed++;
    }
    return consumed;
}

function finishPdfSheet(sheet: HTMLElement, table: HTMLTableElement, data: LedgerExport, offset: number, consumed: number, bodyBottom: number) {
    if (offset + consumed < data.rows.length || data.statementSummary) return consumed;
    const total = document.createElement('p');
    total.textContent = data.totals.join(' · ');
    if (data.layout === 'party-statement') total.style.cssText = 'background:#ecf6ff;border-top:2px solid #8bbde5;line-height:1.6;padding:10px;';
    sheet.append(total);
    if (data.numberedA4 === true && consumed > 1 && pdfBodyBottom(sheet, total) > bodyBottom) {
        // Keep the final complete row with the totals on the next page.
        table.lastElementChild?.remove();
        total.remove();
        return consumed - 1;
    }
    return consumed;
}

function buildPdfSheet(wrapper: HTMLElement, data: LedgerExport, offset: number) {
    const numbered = data.numberedA4 === true;
    const portraitHeight = numbered ? numberedA4SheetHeight : 960;
    const sheetHeight = data.landscape ? numberedA4LandscapeHeight : portraitHeight;
    const padding = data.landscape ? 20 : 30;
    const bodyBottom = numbered ? sheetHeight - padding : 910;
    const sheet = document.createElement('section');
    sheet.style.cssText = 'width:' + (data.landscape ? landscapeA4RasterWidth : 720) + 'px;min-height:' + sheetHeight + 'px;padding:' + padding + 'px;box-sizing:border-box;background:white;color:#173e30;font:14px "Noto Sans Bengali",sans-serif;';
    pdfHeading(sheet, data, offset === 0);
    const table = document.createElement('table');
    table.style.cssText = 'width:100%;border-collapse:collapse;table-layout:fixed;';
    sheet.append(table);
    wrapper.append(sheet);
    const remaining = data.rows.length - offset;
    const legacyRowLimit = data.layout === 'today-statement' ? 12 : 26;
    const limit = numbered ? remaining : Math.min(legacyRowLimit, remaining);
    const fitRows = numbered || data.fullRows || data.layout === 'today-statement' || data.layout === 'range-statement' || data.layout === 'budget-statement';
    const consumed = fillPdfTable(sheet, table, data, offset, limit, fitRows ? bodyBottom : undefined);
    return { sheet, consumed: finishPdfSheet(sheet, table, data, offset, consumed, bodyBottom) };
}

async function ledgerPdf(data: LedgerExport) {
    const wrapper = document.createElement('div');
    wrapper.style.cssText = 'position:fixed;left:-10000px;top:0;width:' + (data.landscape ? landscapeA4RasterWidth : 720) + 'px;background:white;';
    document.body.append(wrapper);
    try {
        await document.fonts?.ready;
        const sheets: HTMLElement[] = [];
        for (let offset = 0; offset < Math.max(1, data.rows.length);) {
            const { sheet, consumed } = buildPdfSheet(wrapper, data, offset);
            offset += Math.max(1, consumed);
            sheets.push(sheet);
        }
        return await createBillPdf(sheets, data.name + '-ledger', data.numberedA4 === true, data.landscape ? 'landscape' : 'portrait');
    }
    finally {
        wrapper.remove();
    }
}

function printLayout(layout: LedgerExport['layout']) {
    const fixedStyle = 'table{table-layout:fixed}.one-line{max-width:none}th:last-child,td:last-child{text-align:right;white-space:nowrap}';
    switch (layout) {
    case 'today-statement':
        return { styles: 'table{table-layout:fixed}td:nth-last-child(-n+2),th:nth-last-child(-n+2){text-align:right}', columns: todayColumns };
    case 'budget-statement':
        return { styles: fixedStyle, columns: budgetColumns };
    case 'range-statement':
        return { styles: fixedStyle, columns: rangeColumns };
    case 'budget-summary':
        return { styles: 'th:not(:first-child),td:not(:first-child){text-align:right}', columns: '' };
    default:
        return { styles: '', columns: '' };
    }
}

async function printLedger(data: LedgerExport, signal?: AbortSignal) {
    const { printLedgerHtml } = await import('../native/ledger-print')
    const opening = data.opening === undefined ? '' : ' · Opening ' + xml(data.opening)
    const row = (cells: string[], tag: 'th' | 'td') => '<tr>' + cells.map((cell, index) => {
        const singleLine = tag === 'td' && data.singleLineColumns?.includes(index)
        return '<' + tag + (singleLine ? ' class="one-line"' : '') + '>' + xml(cell) + '</' + tag + '>'
    }).join('') + '</tr>'
    const party = data.statementHeading;
    const heading = party ? xml(party.issuer) + '</h1><h2>' + xml(party.partyLabel + ': ' + data.name) + '</h2>' : xml(data.name) + '</h1>';
    const { styles, columns } = printLayout(data.layout);
    const pageStyle = data.numberedA4
        ? '@page{size:A4;margin:10mm 10mm 16mm;@bottom-right{content:counter(page) " / " counter(pages);font:9pt sans-serif}}' : '';
    const html = '<!doctype html><html><head><meta charset="utf-8"><title>' + xml(data.name) +
        '</title><style>' + pageStyle + 'body{font:14px sans-serif}table{border-collapse:collapse;width:100%}thead{display:table-header-group}tr{break-inside:avoid}td,th{padding:6px;border-bottom:1px solid #bbb;text-align:start;overflow-wrap:anywhere}.one-line{white-space:nowrap;max-width:28em;overflow:hidden;text-overflow:ellipsis}' + styles + '</style></head><body><h1>' +
        heading + '<p>' + xml(ledgerDateLabel(data)) + opening +
        '</p>' + (data.statementSummary ? statementSummary(data).outerHTML : '') + '<table>' + columns + '<thead>' + row(data.headings, 'th') + '</thead><tbody>' + data.rows.map(cells => row(cells, 'td')).join('') +
        '</tbody></table>' + (data.statementSummary ? '' : '<p>' + xml(data.totals.join(' · ')) + '</p>') + '</body></html>'
    signal?.throwIfAborted();
    await printLedgerHtml(data.name, html)
}
export async function exportLedger(data: LedgerExport, kind: 'pdf' | 'xlsx' | 'share' | 'print', reserved?: Window | null, signal?: AbortSignal) {
    signal?.throwIfAborted();
    if (kind === 'print') return printLedger(data, signal)
    const name = data.name.replace(/[^\p{L}\p{M}\p{N}._-]/gu, '-').slice(0, 80) || 'ledger';
    const file = kind === 'xlsx' ? new File([ledgerWorkbook(data) as Uint8Array<ArrayBuffer>], name + '.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }) : await ledgerPdf(data);
    signal?.throwIfAborted();
    if (kind === 'pdf' || kind === 'xlsx') return openDocument(file, reserved);
    if (canShareFile(file)) {
        try {
            await shareFile(file, data.name);
        }
        catch (error) {
            if (!shareCancelled(error)) {
                throw error;
            }
        }
        return;
    }
    downloadDocument(file);
}
