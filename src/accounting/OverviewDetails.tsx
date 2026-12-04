import { LedgerDocumentActions } from '../daily-ledger/LedgerDocumentActions';
import { useBooksBack } from '../books-navigation';
import { AccountBreakdown, type AccountRow } from './AccountBreakdown';
import { useEffect, useState } from 'react';
import type { Language } from '../i18n';
import { inLanguage } from '../localize';
import { useBookServices } from '../books-services';
import { requestKhata } from './api';
import { demoRequest } from '../demo/store';
import { balance, money, type Report } from './model';
import type { ExpenseReport } from './expense-model';
import { allPages } from './report-pages';
import { dueRows, moneyRows, overviewAmount, type OverviewKind } from './overview-model';
import { LedgerExplorer, type LedgerEntity } from './LedgerExplorer';
import { accountingCopy } from './copy';
type OverviewProps = Readonly<{
    company: string;
    language: Language;
    from: string;
    to: string;
    version: number;
    report: Report;
    expenses: ExpenseReport;
    kind: OverviewKind;
    title: string;
    onBack: () => void;
}>;

export function OverviewDetails({ company, language, from, to, version, report, expenses, kind, title, onBack }: OverviewProps) {
    const services = useBookServices(), request = services?.request ?? (import.meta.env.DEV ? demoRequest : requestKhata);
    const [selection, setSelection] = useState<{ query: string; account: AccountRow }>();
    const a = accountingCopy[language], [selected, setSelected] = useState<LedgerEntity | null>(null);
    useBooksBack(!selected,onBack);
    const { query, loaded, failed, cash, retry } = useOverviewSnapshot({ company, from, to, version, report, expenses, kind, request });
    const account = selection?.query === query ? selection.account : undefined;
    if (selected) {
        return <LedgerExplorer {...{ company, language, from, to, version }} parties={report.parties} initialSelection={selected} onBack={() => setSelected(null)}/>;
    }
    const rows = kind === 'receivable' || kind === 'payable' ? dueRows(report, expenses, kind) : expenses.categories.filter(c => BigInt(c.amount) !== 0n).map(c => ({ id: 'category:' + c.name, name: c.name, type: 'expense' as const, category: c.name, amount: c.amount }));
    const movements = scopedMovements(kind, loaded, account);
    const description = inLanguage(language, 'নাম / বিবরণ', 'नाम / विवरण', 'Name / description');
    const incoming = inLanguage(language, 'জমা', 'जमा', 'Money in');
    const outgoing = inLanguage(language, 'পরিশোধ', 'भुगतान', 'Money out');
    const closingLabel = inLanguage(language, 'শেষ ব্যালেন্স', 'अंतिम बैलेंस', 'Closing balance');
    const opening = overviewOpening(report, kind);
    const closing = overviewAmount(report, expenses, kind);
    const selectedOpening = account ? account.opening : opening;
    const selectedClosing = account ? account.balance : closing;
    const displayed = movements.reduce((totals, row) => {
        const amount = BigInt(row.amount);
        if (amount > 0n) totals.received += amount;
        else totals.paid -= amount;
        return totals;
    }, { received: 0n, paid: 0n });
    const reconciliation = reconcileMovements(language, selectedOpening, selectedClosing, displayed.received - displayed.paid);
    const exportDocument = () => {
        if (!cash) return {
            name: title, from: kind === 'receivable' || kind === 'payable' ? to : from, to,
            headings: [description, title], rows: rows.map(row => [row.name, money(row.amount)]),
            totals: [title, money(closing)],
        };
        const documentRows = movements.map(row => {
            const amount = BigInt(row.amount);
            return [row.date, row.name, row.reference, amount > 0n ? money(amount) : '—', amount < 0n ? money(-amount) : '—'];
        });
        return {
            name: account ? title + ' · ' + account.name : title, from, to,
            headings: [a.date, description, inLanguage(language, 'রেফারেন্স', 'संदर्भ', 'Reference'), incoming, outgoing], rows: documentRows,
            opening: selectedOpening === undefined ? undefined : money(selectedOpening),
            totals: [incoming, money(displayed.received), outgoing, money(displayed.paid),
                ...reconciliation.map(row => row.label + ' · ' + money(row.amount)), closingLabel, money(selectedClosing)],
        };
    };
    function renderCashDetails() {
        if (kind !== 'cash' && kind !== 'bank' && kind !== 'liquidity') return null;
        return <>
            <AccountBreakdown key={query} company={company} language={language} kind={kind} from={from} to={to}
                onSelect={value => setSelection(value ? { query, account: value } : undefined)}/>
            <div className="overview-opening">
                <span>{a.opening}: {selectedOpening === undefined ? '—' : money(selectedOpening)}</span>
                <span>{closingLabel}: {money(selectedClosing)}</span>
            </div>
            {failed && <output role="alert">{a.error} <button type="button" onClick={retry}>{a.retry}</button></output>}
            {!failed && !loaded && <output>{a.loading}</output>}
            {loaded && !movements.length && <p>{a.empty}</p>}
            {loaded && movements.length > 0 && <div className="overview-transactions">
                <table><thead><tr><th>{a.date}</th><th>{description}</th><th>{incoming}</th><th>{outgoing}</th></tr></thead>
                    <tbody>{movements.map(row => <tr key={row.id}>
                        <td>{row.date}</td>
                        <td><button className="overview-party-link" type="button" onClick={() => setSelected(row.ledger)}>{row.name}</button><small>{row.reference}</small></td>
                        <td>{BigInt(row.amount) > 0n ? money(row.amount) : '—'}</td>
                        <td>{BigInt(row.amount) < 0n ? money(-BigInt(row.amount)) : '—'}</td>
                    </tr>)}</tbody>
                </table>
            </div>}
            {loaded && reconciliation.length > 0 && <dl className="overview-opening">
                {reconciliation.map(row => <div key={row.label}><dt>{row.label}</dt><dd>{money(row.amount)}</dd></div>)}
            </dl>}
        </>;
    }
    const back = inLanguage(language, 'হোমে ফিরুন', 'होम पर लौटें', 'Back to home');
    return <section className="books-card overview-details" aria-label={title}>
    <button className="overview-back" type="button" onClick={onBack}>← {back}</button>
    <div className="overview-heading"><h2>{title}</h2><strong>{money(overviewAmount(report, expenses, kind))}</strong></div>
    <p className="books-hint">{kind === 'receivable' || kind === 'payable' ? inLanguage(language, 'এই তারিখ পর্যন্ত বাকি: ', 'इस तारीख तक बकाया: ', 'Outstanding as of: ') + to : from + ' — ' + to}</p>
    {!cash && <><p className="books-hint">{inLanguage(language, 'বিস্তারিত দেখতে নামের উপর চাপুন', 'विवरण के लिए नाम दबाएँ', 'Select a name to view its ledger')}</p>{!rows.length && <p>{a.empty}</p>}{rows.map(row => <button className="overview-ledger-row" type="button" key={row.id} onClick={() => setSelected(row)}><span>{row.name}</span><strong>{money(row.amount)}</strong><span aria-hidden="true">›</span></button>)}</>}
    {cash && renderCashDetails()}
    <LedgerDocumentActions language={language} empty={cash ? !loaded : !rows.length} document={exportDocument}/>
  </section>;
}

function useOverviewSnapshot({ company, from, to, version, report, expenses, kind, request }:
    Omit<OverviewProps, 'language' | 'title' | 'onBack'> & { request: typeof requestKhata }) {
    const [snapshot, setSnapshot] = useState<{
        query: string;
        report: Report;
        expenses: ExpenseReport;
    } | null>(null), [failure, setFailure] = useState(''), [retry, setRetry] = useState(0);
    const query = JSON.stringify([company, from, to, version, retry, kind]);
    const loaded = snapshot?.query === query ? snapshot : null, failed = failure === query;
    const cash = kind === 'cash' || kind === 'bank' || kind==='liquidity';
    useEffect(() => {
        if (!cash) {
            return;
        }
        let alive = true;
        void Promise.all([
            allPages(report, 'entries', offset => request<Report>('report', { company, from, to, party: null, offset })),
            allPages(expenses, 'entries', offset => request<ExpenseReport>('expense-report', { company, from, to, offset })),
        ]).then(([r, e]) => {
            if (alive) {
                setSnapshot({ query, report: r, expenses: e });
            }
        }, () => {
            if (alive) {
                setFailure(query);
            }
        });
        return () => { alive = false; };
    }, [cash, company, from, to, report, expenses, request, query]);
    return { query, loaded, failed, cash, retry: () => setRetry(n => n + 1) };
}

function overviewOpening(report: Report, kind: OverviewKind) {
    if (kind === 'liquidity') return balance(report, 'cash', 'opening') + balance(report, 'bank', 'opening');
    if (kind === 'cash' || kind === 'bank') return balance(report, kind, 'opening');
    return 0n;
}

function scopedMovements(kind: OverviewKind, snapshot: { report: Report; expenses: ExpenseReport } | null, account?: AccountRow) {
    if (!snapshot) return [];
    const { report, expenses } = snapshot;
    const rows = moneyRows(report, expenses, kind === 'bank' ? 'bank' : 'cash');
    if (kind === 'liquidity') {
        rows.push(...moneyRows(report, expenses, 'bank'));
        rows.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
    }
    if (!account) return rows;
    return rows.filter(row => row.id.startsWith('trade:')
        ? account.entry_ids.includes(row.id.slice(6))
        : account.id === account.kind && row.account === account.kind);
}

function reconcileMovements(language: Language, selectedOpening: string | bigint | undefined, selectedClosing: string | bigint, displayedNet: bigint) {
    const recordedNet = selectedOpening === undefined ? undefined : BigInt(selectedClosing) - BigInt(selectedOpening);
    const difference = recordedNet === undefined ? undefined : recordedNet - displayedNet;
    const recordedLabel = inLanguage(language, 'হিসাব অনুযায়ী ব্যালেন্সের পরিবর্তন', 'बही के अनुसार बैलेंस में बदलाव', 'Balance change according to journal');
    const displayedLabel = inLanguage(language, 'দেখানো লেনদেনের নিট', 'दिखाए गए लेनदेन का शुद्ध योग', 'Net of listed transactions');
    const differenceLabel = inLanguage(language, 'দেখানো লেনদেন ও হিসাবের পার্থক্য', 'दिखाए गए लेनदेन और बही के बीच अंतर', 'Journal change minus listed transactions');
    return recordedNet === undefined ? [] : [
        { label: recordedLabel, amount: recordedNet },
        { label: displayedLabel, amount: displayedNet },
        ...(difference ? [{ label: differenceLabel, amount: difference }] : []),
    ];
}
