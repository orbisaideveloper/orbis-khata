import { useEffect, useState } from 'react';
import type { Language } from '../i18n';
import { inLanguage } from '../localize';
import { money } from './model';
import { useWorkspaceSettings } from './use-settings';
export type AccountRow = {
    id: string;
    name: string;
    kind: string;
    balance: string;
    opening?: string;
    entry_ids: string[];
};
export function AccountBreakdown({ company, language, kind, from, to, onSelect }: Readonly<{
    company: string;
    language: Language;
    kind: 'cash' | 'bank' | 'liquidity';
    from: string;
    to: string;
    onSelect: (row: AccountRow | null) => void;
}>) {
    const { request } = useWorkspaceSettings(company), [rows, setRows] = useState<AccountRow[]>([]), [selected, setSelected] = useState(''), [failed, setFailed] = useState(false);
    useEffect(() => {
        let alive = true;
        const start = new Date(from + 'T00:00:00Z');
        start.setUTCDate(start.getUTCDate() - 1);
        const before = start.toISOString().slice(0, 10);
        const load = (startDate: string, endDate: string) =>
            request<AccountRow[]>('workspace', { company, action: 'accounts', from: startDate, to: endDate });
        const opening = before < '0001-01-01' ? Promise.resolve(null) : load(before, before).catch(() => undefined);
        void Promise.all([load(from, to), opening]).then(([closingRows, openingRows]) => {
            if (!alive || !Array.isArray(closingRows)) return;
            const prior = new Map(Array.isArray(openingRows) ? openingRows.map(row => [row.id, row.balance]) : []);
            setRows(closingRows.filter(row => kind === 'liquidity' || row.kind === kind).map(row => ({
                ...row, opening: openingRows === null ? '0' : prior.get(row.id),
            })));
            setFailed(false);
        }, () => {
            if (alive) setFailed(true);
        });
        return () => { alive = false; };
    }, [company, kind, from, to, request]);
    return <div className="account-breakdown">{failed && <output>{inLanguage(language, 'অ্যাকাউন্টের বিস্তারিত পড়া যায়নি।', 'खाते का विवरण नहीं पढ़ा गया।', 'Account details unavailable.')}</output>}<button type="button" aria-pressed={!selected} onClick={() => { setSelected(''); onSelect(null); }}>{inLanguage(language, 'সব অ্যাকাউন্ট', 'सभी खाते', 'All accounts')}</button>{rows.map(row => <button type="button" aria-pressed={selected === row.id} key={row.id} onClick={() => { setSelected(row.id); onSelect(row); }}>{row.name} <strong>{money(row.balance)}</strong></button>)}</div>;
}
