import type { Language } from '../i18n';
import { inLanguage } from '../localize';
import type { Share } from './contract';
import { shareCopy, type ShareText } from './copy';

type ShareListProps = Readonly<{
    links: Share[];
    compact?: boolean;
    showEmpty?: boolean;
    outgoing: boolean;
    busy: boolean;
    language: Language;
    onCommand: (link: Share, action: 'accept' | 'decline') => void;
    onOpen: (id: string) => void;
    onRemove: (link: Share) => void;
}>;

export function ShareList(props: ShareListProps) {
    const t = (key: ShareText) => shareCopy(props.language, key);
    if (props.compact) return <IncomingCards {...props}/>;
    return <section><h2>{t(props.outgoing ? 'outgoing' : 'incoming')}</h2>
        {props.links.filter(link => link.outgoing === props.outgoing).map(link =>
            <section key={link.id} className={link.recentStatement ? 'lottery-customer-source' : undefined}>
                {link.recentStatement && <h3>{link.organization}</h3>}
                <ShareRow {...props} link={link}/>
            </section>)}
    </section>;
}

function IncomingCards(props: ShareListProps) {
    const t = (key: ShareText) => shareCopy(props.language, key);
    const accepted = props.links.filter(link => !link.outgoing && link.status === 'accepted');
    const invitations = props.links.filter(link => !link.outgoing && link.status === 'pending');
    const duplicatedNames = new Set(accepted.map(link => link.organization)
        .filter((name, index, names) => names.indexOf(name) !== index));
    return <section className="lottery-customer-senders">
        {props.showEmpty && accepted.length === 0 && invitations.length === 0 && <p className="lottery-customer-empty">
            {inLanguage(props.language, 'এখনও কোনো স্টেটমেন্ট নেই।', 'अभी कोई विवरण नहीं है।', 'No statements yet.')}
        </p>}
        {accepted.length > 0 && <div className="lottery-customer-accepted">{accepted.map(link =>
            <button className="lottery-customer-sender" type="button" key={link.id} disabled={props.busy} onClick={() => props.onOpen(link.id)}>
                <span className="lottery-customer-avatar" aria-hidden="true">{Array.from(link.organization)[0]}</span>
                <span><strong>{link.organization}</strong><small>{duplicatedNames.has(link.organization) ? link.party + ' · ' : ''}{t('open')}</small></span>
                <span aria-hidden="true" className="lottery-customer-chevron">›</span>
            </button>)}</div>}
        {invitations.length > 0 && <section className="lottery-customer-invitations">
            <h3>{inLanguage(props.language, 'অপেক্ষায় থাকা আমন্ত্রণ', 'लंबित निमंत्रण', 'Pending invitations')}</h3>
            {invitations.map(link => <ShareRow key={link.id} {...props} link={link}/>)}
        </section>}
    </section>;
}

function ShareRow({ link, language, busy, compact, onCommand, onOpen, onRemove }: ShareListProps & { link: Share }) {
    const t = (key: ShareText) => shareCopy(language, key);
    return <article className="customer-link">
        <strong>{!compact && link.recentStatement ? link.party : link.organization + ' · ' + link.party}</strong>
        {!compact && <small>{link.recipient} · {t(link.status)}</small>}
        <div className="customer-actions">
            {!link.outgoing && link.status === 'pending' && <><button disabled={busy} onClick={() => onCommand(link, 'accept')}>{t('accept')}</button>
                <button disabled={busy} onClick={() => onCommand(link, 'decline')}>{t('decline')}</button></>}
            {!link.outgoing && link.status === 'accepted' && <button disabled={busy} onClick={() => onOpen(link.id)}>{t('open')}</button>}
            {(link.status === 'accepted' || link.outgoing && link.status === 'pending') && <button disabled={busy} onClick={() => onRemove(link)}>{t('remove')}</button>}
        </div>
    </article>;
}
