import type { Language } from '../i18n';
import type { Share } from './contract';
import { shareCopy, type ShareText } from './copy';

type ShareListProps = Readonly<{
    links: Share[];
    compact?: boolean;
    outgoing: boolean;
    busy: boolean;
    language: Language;
    onCommand: (link: Share, action: 'accept' | 'decline') => void;
    onOpen: (id: string) => void;
    onRemove: (link: Share) => void;
}>;

export function ShareList(props: ShareListProps) {
    const t = (key: ShareText) => shareCopy(props.language, key);
    const accepted = props.links.filter(link => !link.outgoing && link.status === 'accepted' && link.recentStatement === true);
    const duplicatedNames = new Set(accepted.map(link => link.organization)
        .filter((name, index, names) => names.indexOf(name) !== index));
    if (props.compact) return <section className="lottery-customer-senders">
        {accepted.map(link =>
            <button className="lottery-customer-sender" type="button" key={link.id} disabled={props.busy} onClick={() => props.onOpen(link.id)}>
                <span className="lottery-customer-avatar" aria-hidden="true">{Array.from(link.organization)[0]}</span>
                <span><strong>{link.organization}</strong><small>{duplicatedNames.has(link.organization) ? link.party + ' · ' : ''}{t('open')}</small></span>
                <span aria-hidden="true" className="lottery-customer-chevron">›</span>
            </button>)}
    </section>;
    return <section><h2>{t(props.outgoing ? 'outgoing' : 'incoming')}</h2>
        {props.links.filter(link => link.outgoing === props.outgoing).map(link =>
            <section key={link.id} className={link.recentStatement ? 'lottery-customer-source' : undefined}>
                {link.recentStatement && <h3>{link.organization}</h3>}
                <ShareRow {...props} link={link}/>
            </section>)}
    </section>;
}

function ShareRow({ link, language, busy, onCommand, onOpen, onRemove }: ShareListProps & { link: Share }) {
    const t = (key: ShareText) => shareCopy(language, key);
    return <article className="customer-link">
        <strong>{link.recentStatement ? link.party : link.organization + ' · ' + link.party}</strong>
        <small>{link.recipient} · {t(link.status)}</small>
        <div className="customer-actions">
            {!link.outgoing && link.status === 'pending' && <><button disabled={busy} onClick={() => onCommand(link, 'accept')}>{t('accept')}</button>
                <button disabled={busy} onClick={() => onCommand(link, 'decline')}>{t('decline')}</button></>}
            {!link.outgoing && link.status === 'accepted' && <button disabled={busy} onClick={() => onOpen(link.id)}>{t('open')}</button>}
            {(link.status === 'accepted' || link.outgoing && link.status === 'pending') && <button disabled={busy} onClick={() => onRemove(link)}>{t('remove')}</button>}
        </div>
    </article>;
}
