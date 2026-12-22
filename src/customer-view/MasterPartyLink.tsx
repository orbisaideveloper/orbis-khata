import { inLanguage } from '../localize';
import type { Language } from '../i18n';
import { shareCopy, type ShareText } from './copy';
import type { MasterLink } from './useMasterPartyLink';
import './customer-view.css';
export function MasterPartyLink({ link, language }: Readonly<{
    link: MasterLink;
    language: Language;
}>) {
    if (!link.available) return null;
    const t = (key: ShareText) => shareCopy(language, key);
    if (link.existingOnly) return <fieldset className="master-party-link"><legend>{t('masterLink')}</legend>
        <p>{inLanguage(language,'এই টেস্ট অ্যাপে শুধু আগে অনুমোদিত লিঙ্ক দেখা যাবে।','इस टेस्ट ऐप में केवल पहले से स्वीकृत लिंक देखा जा सकता है।','This test app can only view the previously approved link.')}</p>
        {link.active.map(item => <div className="master-link-row" key={item.id}><span><strong>{item.recipient}</strong><small>{t(item.status)}</small></span></div>)}
        {!link.ready && !link.error && <output>{t('busy')}</output>}
        {link.ready && !link.active.length && <p>{inLanguage(language,'এই পার্টির জন্য বিদ্যমান লিঙ্ক মেলেনি।','इस पार्टी के लिए मौजूदा लिंक नहीं मिला।','No existing link matched this party.')}</p>}
        {link.error && <p role="alert">{inLanguage(language,'বিদ্যমান টেস্ট লিঙ্ক যাচাই করা যায়নি। কোনো লিঙ্ক বদলানো হয়নি।','मौजूदा टेस्ट लिंक की पुष्टि नहीं हुई। कोई लिंक नहीं बदला गया।','Could not verify the existing test link. No link was changed.')} QA-LINK: {link.qaLookupFailure?.phase ?? 'unknown'}{link.qaLookupFailure?.http && <> · {link.qaLookupFailure.http}</>}</p>}
    </fieldset>;
    return <fieldset className="master-party-link"><legend>{t('masterLink')}</legend>
 <p>{t('masterHint')}</p>
 {link.active.map(item => <div className="master-link-row" key={item.id}><span><strong>{item.recipient}</strong><small>{t(item.status)}</small></span><button type="button" disabled={link.busy} onClick={() => link.setConfirm(item)}>{t('remove')}</button></div>)}
 {!link.active.length && <label>{t('recipient')}<input aria-invalid={!link.valid} value={link.draft} disabled={!link.ready || link.busy} maxLength={14} pattern="ORB-U-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{8}" placeholder="ORB-U-…" onChange={event => link.setDraft(event.target.value.toUpperCase().trim())}/></label>}
 {!link.ready && !link.error && <output>{t('busy')}</output>}
 {link.error && <p role="alert">{t('masterError')}</p>}
 {link.confirm && <div role="alertdialog" aria-label={t('confirm')}><p>{t('confirm')}</p><button type="button" disabled={link.busy} onClick={() => void link.revoke()}>{t('remove')}</button><button type="button" onClick={() => link.setConfirm(null)}>{t('cancel')}</button></div>}
 </fieldset>;
}
