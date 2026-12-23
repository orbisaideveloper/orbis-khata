import { RelayPanel } from './relay/RelayPanel';
import { androidLocalFirst } from '../native-local/route';
import { CustomerBottom, CustomerHeader, type CustomerShortcut } from './CustomerChrome';
import { CustomerR3Menu } from './CustomerR3Menu';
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
export default function CustomerView({ actor, language, onBack, onBooks, onSelect, menu }: Readonly<{
    actor?: string;
    menu?: Readonly<{settings: ReactNode; onHelp: () => void; onLogout: () => void}>;
    language: Language;
    onBack: () => void;
    onBooks: () => void;
    onSelect?: (module: CustomerShortcut) => void;
}>) {
    const qaOnly = import.meta.env.VITE_KHATA_QA_CENTRE === 'true' && androidLocalFirst();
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
    const [relaySelection,setRelaySelection]=useState<{actor?:string;id:string}|null>(null);
    const relayId=relaySelection?.actor===actor ? relaySelection?.id ?? null : null;
    const openRelay=(id:string|null)=>{setRelaySelection(id?{actor,id}:null); window.scrollTo(0,0);};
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
        const incoming = qaOnly ? Promise.resolve<Share[]>([]) : request<Share[]>({ action: 'list' });
        void incoming.then(rows => {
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
        return () => { revision.current++; };
    }, [request, qaOnly]);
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
        // Leaving a statement cancels display of any late reply, without changing the server request.
        revision.current++;
        pending.current = false;
        setBusy(false);
        setError(false);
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
    const refreshAction = <button type="button" disabled={busy} onClick={() => void perform(refresh)}>{t('refresh')}</button>;
    const home = active === null;
    const statementEpoch = revision.current;
    const afterPdfOpened = () => { if (revision.current === statementEpoch) closeStatement(); };
    const hasRecentLink = links.some(link => link.recentStatement === true);
    const showLegacyIntro = !home && !hasRecentLink;
    const shareProps = {
        links, outgoing:false, busy, language, onRemove:setRemove,
        onCommand: (link: Share, action: 'accept' | 'decline') => void perform(() => command(link, action)),
        onOpen: (id: string) => void perform(() => open(id)),
    };
    const relay = actor && !compact ? <RelayPanel key={actor} actor={actor} language={language}/> : null;
    const backLabel = compact
        ? inLanguage(language, '‹ স্টেটমেন্ট তালিকা', '‹ विवरण सूची', '‹ Statement list')
        : t('back');
    const leaveStatement = home ? onBack : closeStatement;
    const returnToList = relayId ? () => openRelay(null) : leaveStatement;
    return <section className="scene light-scene active customer-view lottery-customer-shell" aria-label={t('title')}>
 <CustomerHeader language={language} menu={menu && <CustomerR3Menu language={language} onHome={onBack} {...menu}/>}
   backLabel={backLabel} onBack={returnToList}/>
 {!home && !compact && <div className="customer-actions lottery-customer-statement-actions">{refreshAction}</div>}
 {showLegacyIntro && <div className="customer-intro"><strong>{t('readonlyTitle')}</strong><p>{t('readonly')}</p></div>}
 {busy && <output>{t('busy')}</output>}{error && <p role="alert">{t('error')}</p>}
 {home && <LotteryStatementHome key={actor} actor={actor} language={language} selection={relayId} onSelect={openRelay}
   incoming={{ ...shareProps, showEmpty: !busy && !error }}/>}
 {home && !relayId && <details className="lottery-customer-management">
 <summary>{inLanguage(language, 'লিঙ্ক ও অন্যান্য অপশন', 'लिंक और अन्य विकल्प', 'Links and other options')}</summary>
 {!qaOnly && <><div className="customer-actions">{refreshAction}</div>
 <ShareList {...shareProps} links={links.filter(link => link.status !== 'pending')}/></>}{relay}
 </details>}
 {remove && <section role="alertdialog" aria-label={t('confirm')}><p>{t('confirm')}</p><button type="button" disabled={busy} onClick={() => void perform(() => command(remove, 'decline'))}>{t('remove')}</button><button type="button" onClick={() => setRemove(null)}>{t('cancel')}</button></section>}
 {active && !compact && <form className="customer-period" onSubmit={event => { event.preventDefault(); void perform(() => open(active)); }}>
 <div className="customer-period-presets"><button type="button" disabled={busy} onClick={() => changePeriod(recentFrom, today)}>{t('last30')}</button><button type="button" disabled={busy} onClick={() => changePeriod(today.slice(0, 7) + '-01', today)}>{t('thisMonth')}</button><button type="button" disabled={busy} onClick={previousMonth}>{t('previousMonth')}</button></div>
 <label>{t('from')}<input type="date" required disabled={busy} value={from} max={to} onChange={event => changePeriod(event.target.value, to)}/></label><label>{t('to')}<input type="date" required disabled={busy} value={to} min={from} onChange={event => changePeriod(from, event.target.value)}/></label><button type="submit" disabled={busy}>{t('apply')}</button><small>{t('periodHint')}</small></form>}
 {statement && <>{!compact && <p className="customer-checked">{t('checked')}: {checkedAt?.toLocaleString({bn:'bn-IN',hi:'hi-IN',en:'en-IN'}[language], {timeZone:'Asia/Kolkata'})} IST · {t('refreshHint')}</p>}{compact ? <RecentLotteryStatement statement={statement} language={language} onPdfOpened={afterPdfOpened}/> : <StatementView statement={statement} language={language} busy={busy} offset={offset} onPage={page => void perform(() => open(active!, page))}/>}</>}
 {!home && relay}
 <CustomerBottom language={language} onHome={returnToList} onBooks={onBooks} onSelect={onSelect}/>
 </section>;
}
