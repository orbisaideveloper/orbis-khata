import { RelayPanel } from './relay/RelayPanel';
import { androidLocalFirst } from '../native-local/route';
import {ModulePicker,type ModuleTarget} from '../ModulePicker';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Language } from '../i18n';
import { requestKhata, requestOnlineCustomerView } from '../accounting/api';
import type { Share, ShareCommand } from './contract';
import { shareCopy, type ShareText } from './copy';
import type { PartyStatement } from './statement';
import { LotteryStatementHome } from './LotteryStatementHome';
import { RecentLotteryStatement } from './RecentLotteryStatement';
import { StatementView } from './StatementView';
import { ShareList } from './ShareList';
import { inLanguage } from '../localize';
import './customer-view.css';
export default function CustomerView({ actor, language, onBack, onBooks, onSelect, menuControl }: Readonly<{
    actor?: string;
    menuControl?: ReactNode;
    language: Language;
    onSelect?: (module: ModuleTarget) => void;
    onBack: () => void;
    onBooks: () => void;
}>) {
    const request = useCallback(<T,>(command: ShareCommand) => androidLocalFirst()
        ? requestOnlineCustomerView<T>(actor ?? '', command)
        : requestKhata<T>('party-sharing', command), [actor]);
    const t = (key: ShareText) => shareCopy(language, key);
    const [links, setLinks] = useState<Share[]>([]), [statement, setStatement] = useState<PartyStatement | null>(null), [active, setActive] = useState<string | null>(null), [busy, setBusy] = useState(true), [error, setError] = useState(false), [remove, setRemove] = useState<Share | null>(null);
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    const recent = new Date(today + 'T00:00:00Z');
    recent.setUTCDate(recent.getUTCDate() - 29);
    const recentFrom = recent.toISOString().slice(0, 10);
    const [from, setFrom] = useState(recentFrom), [to, setTo] = useState(today), [offset, setOffset] = useState(0);
    const [compact, setCompact] = useState(false);
    const [checkedAt, setCheckedAt] = useState<Date | null>(null);
    const revision = useRef(0), pending = useRef(false);
    async function perform(action: () => Promise<void>) {
        if (pending.current) {
            return;
        }
        pending.current = true;
        setBusy(true);
        setError(false);
        const version = revision.current;
        try {
            await action();
        }
        catch {
            if (version === revision.current) {
                setError(true);
                setStatement(null);
                setCheckedAt(null);
            }
        }
        finally {
            if (version === revision.current) {
                pending.current = false;
                setBusy(false);
            }
        }
    }
    async function load() {
        const version = revision.current;
        const rows = await request<Share[]>({ action: 'list' });
        if (version === revision.current) {
            setLinks(rows.filter(row => !row.outgoing));
        }
        return rows;
    }
    useEffect(() => {
        const version = ++revision.current;
        pending.current = true;
        void request<Share[]>({ action: 'list' }).then(rows => {
            if (version === revision.current) {
                setLinks(rows.filter(row => !row.outgoing));
            }
        }, () => {
            if (version === revision.current) {
                setError(true);
            }
        }).finally(() => {
            if (version === revision.current) {
                pending.current = false;
                setBusy(false);
            }
        });
        return () => { revision.current = version + 1; };
    }, [request]);
    async function command(link: Share, action: 'accept' | 'decline') {
        await request({ action, id: link.id });
        setStatement(null);
        setActive(null);
        setRemove(null);
        await load();
    }
    async function open(id: string, page = 0, availableLinks = links) {
        setStatement(null);
        setCheckedAt(null);
        setActive(id);
        const version = revision.current;
        const recent = availableLinks.some(link => link.id === id && link.recentStatement === true && !link.outgoing);
        setCompact(recent);
        const result = recent
            ? await request<PartyStatement>({ action: 'recent-statement', id })
            : await request<PartyStatement>({ action: 'statement', id, from, to, offset: page });
        if (version === revision.current) {
            setOffset(page);
            setStatement(result);
            setCheckedAt(new Date());
        }
    }
    function closeStatement() {
        setStatement(null);
        setActive(null);
        setCompact(false);
        setCheckedAt(null);
    }
    async function refresh() {
        const version = revision.current;
        setStatement(null);
        setCheckedAt(null);
        const rows = await load();
        if (version !== revision.current) return;
        if (active) {
            if (rows.some(row => row.id === active && !row.outgoing && row.status === 'accepted')) {
                await open(active, 0, rows);
            } else {
                closeStatement();
            }
        }
    }
    function changePeriod(start: string, end: string) {
        setFrom(start);
        setTo(end);
        setStatement(null);
        setCheckedAt(null);
    }
    function previousMonth() {
        const last = new Date(today.slice(0, 7) + '-01T00:00:00Z');
        last.setUTCDate(0);
        const end = last.toISOString().slice(0, 10);
        changePeriod(end.slice(0, 7) + '-01', end);
    }
    const supportsRecentStatements = links.some(link => link.recentStatement === true);
    const refreshAction = <button type="button" disabled={busy} onClick={() => void perform(refresh)}>{t('refresh')}</button>;
    const modernHome = !active && links.some(link => link.recentStatement === true && link.status === 'accepted')
        && !links.some(link => link.status === 'pending');
    const shareProps = {
        links, outgoing:false, busy, language, onRemove:setRemove,
        onCommand: (link: Share, action: 'accept' | 'decline') => void perform(() => command(link, action)),
        onOpen: (id: string) => void perform(() => open(id)),
    };
    const relay = actor && !compact ? <RelayPanel key={actor} actor={actor} language={language}/> : null;
    const books = !compact && <footer className="customer-own-books"><p>{t('ownHint')}</p><button type="button" onClick={onBooks}>{t('own')}</button></footer>;
    const modules = onSelect && !compact ? <div className="customer-module-control"><ModulePicker language={language} active="customer" onSelect={onSelect}/></div> : null;
    return <section className={supportsRecentStatements ? "scene light-scene active customer-view lottery-customer-shell" : "scene light-scene active customer-view"} aria-label={t('title')}>
 <header className="customer-heading">{compact || modernHome ? <><strong className="lottery-customer-brand">ORBIS</strong><h1>{t('title')}</h1></> : <>{menuControl}<button type="button" onClick={active ? closeStatement : onBack}>{t('back')}</button><h1>{t('title')}</h1>{refreshAction}</>}</header>
 {compact && <button type="button" className="lottery-customer-list-back" onClick={closeStatement}>
 {inLanguage(language, '‹ স্টেটমেন্ট তালিকা', '‹ विवरण सूची', '‹ Statement list')}</button>}
 {!modernHome && modules}
 {!supportsRecentStatements && <div className="customer-intro"><strong>{t('readonlyTitle')}</strong><p>{t('readonly')}</p></div>}
 {busy && <output>{t('busy')}</output>}{error && <p role="alert">{t('error')}</p>}
 {!links.length && !busy && <p className="customer-empty">{t('empty')}</p>}
 {modernHome && <LotteryStatementHome language={language} received={<ShareList {...shareProps} compact/>}/>}
 {!active && !modernHome && <ShareList links={links} outgoing={false} busy={busy} language={language}
        onCommand={(link, action) => void perform(() => command(link, action))}
        onOpen={id => void perform(() => open(id))} onRemove={setRemove}/>}
 {modernHome && <details className="lottery-customer-management">
 <summary>{inLanguage(language, 'লিঙ্ক ও অন্যান্য অপশন', 'लिंक और अन्य विकल्प', 'Links and other options')}</summary>
 <div className="customer-actions">{menuControl}<button type="button" onClick={onBack}>{t('back')}</button>{refreshAction}</div>
 {modules}<ShareList {...shareProps}/>{relay}{books}
 </details>}
 {modernHome && <footer className="lottery-customer-footer">ORBIS · {t('title')}</footer>}
 {remove && <section role="alertdialog" aria-label={t('confirm')}><p>{t('confirm')}</p><button type="button" disabled={busy} onClick={() => void perform(() => command(remove, 'decline'))}>{t('remove')}</button><button type="button" onClick={() => setRemove(null)}>{t('cancel')}</button></section>}
 {active && !compact && <form className="customer-period" onSubmit={event => { event.preventDefault(); void perform(() => open(active)); }}>
 <div className="customer-period-presets"><button type="button" disabled={busy} onClick={() => changePeriod(recentFrom, today)}>{t('last30')}</button><button type="button" disabled={busy} onClick={() => changePeriod(today.slice(0, 7) + '-01', today)}>{t('thisMonth')}</button><button type="button" disabled={busy} onClick={previousMonth}>{t('previousMonth')}</button></div>
 <label>{t('from')}<input type="date" required disabled={busy} value={from} max={to} onChange={event => changePeriod(event.target.value, to)}/></label><label>{t('to')}<input type="date" required disabled={busy} value={to} min={from} onChange={event => changePeriod(from, event.target.value)}/></label><button type="submit" disabled={busy}>{t('apply')}</button><small>{t('periodHint')}</small></form>}
 {statement && <>{!compact && <p className="customer-checked">{t('checked')}: {checkedAt?.toLocaleString({bn:'bn-IN',hi:'hi-IN',en:'en-IN'}[language], {timeZone:'Asia/Kolkata'})} IST · {t('refreshHint')}</p>}{compact ? <RecentLotteryStatement statement={statement} language={language}/> : <StatementView statement={statement} language={language} busy={busy} offset={offset} onPage={page => void perform(() => open(active!, page))}/>}</>}
 {!modernHome && relay}
 {!modernHome && books}
 </section>;
}
