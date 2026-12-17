import {OutstandingPreview} from './OutstandingPreview';
import {ExpensePayment} from './ExpensePayment';
import {TutorialNote} from '../tutorial';
import { readWorkspacePending, saveWorkspacePending, clearWorkspacePending } from './workspace-pending';
import { rejected } from './api';
import { useEffect, useRef, useState } from 'react';
import type { Language } from '../i18n';
import { inLanguage } from '../localize';
import { money, minor, today, type Report } from './model';
import { useWorkspaceSettings } from './use-settings';
import { billError } from './business-error';
export function PaymentEntry({ company, language, report, onChanged, userId = 'demo-owner' }: Readonly<{
    company: string;
    language: Language;
    report: Report | null;
    onChanged: () => void;
    userId?: string;
}>) {
    const { request, settings } = useWorkspaceSettings(company), [kind, setKind] = useState<'receipt' | 'payment' | 'expense'>('receipt'), [party, setParty] = useState(''), [amount, setAmount] = useState(''), [account, setAccount] = useState('cash'), [date, setDate] = useState(today), [reference, setReference] = useState(''), [note, setNote] = useState(''), [message, setMessage] = useState(''), [busy, setBusy] = useState(false), [pending, setPending] = useState<Record<string, unknown> | null>(() => {
        const saved = readWorkspacePending(userId, company);
        return saved?.action === 'payment' ? saved : null;
    });
    const guard = useRef(false);
    const l = (bn: string, hi: string, en: string) => inLanguage(language, bn, hi, en);
    const [balance,setBalance]=useState<{key:string;due:bigint}|null>(null),[balanceRefresh,setBalanceRefresh]=useState(0);
    const balanceKey=JSON.stringify([company,party,date,kind,balanceRefresh]);
    useEffect(() => {
        let active = true;
        if (!party || kind === 'expense') { return; }
        void request<string>('party-balance', {company, party, date, kind: kind === 'receipt' ? 'sale' : 'purchase'}).then(value => {
            if (typeof value !== 'string' || !/^-?\d+$/u.test(value)) { return; }
            if (active) { setBalance({key: balanceKey, due: BigInt(value)}); }
        }, () => {});
        return () => { active = false; };
    }, [company, party, date, kind, balanceKey, request]);
    async function save() {
        if (guard.current) return;
        guard.current = true;
        setBusy(true);
        try {
            const command = pending ?? { company, action: 'payment', id: crypto.randomUUID(), party, kind, date, amount: minor(amount), account, reference, note };
            if (!pending && !window.confirm(l('এই পেমেন্ট সেভ করবেন?', 'यह भुगतान सहेजें?', 'Save this payment?') + '\n' + money(String(command.amount)))) {
                return;
            }
            saveWorkspacePending(userId, company, command);
            setPending(command);
            await request('workspace', command);
            clearWorkspacePending(userId, company);
            setPending(null);
            setAmount('');
            setBalanceRefresh(n=>n+1);
            setReference('');
            setNote('');
            setMessage(l('পেমেন্ট সেভ হয়েছে।', 'भुगतान सहेजा गया।', 'Payment saved.'));
            onChanged();
        }
        catch (error) {
            if (rejected(error)) {
                clearWorkspacePending(userId, company);
                setPending(null);
            }
            setMessage(billError(error, language, l('সেভ নিশ্চিত হয়নি। একই এন্ট্রি আবার চেষ্টা করুন।', 'सेव निश्चित नहीं है। वही एंट्री फिर कोशिश करें।', 'Save not confirmed. Retry the same entry.')));
        }
        finally {
            guard.current = false;
            setBusy(false);
        }
    }
    const restoredDetails = pending ? [
        pending.kind === 'receipt' ? l('টাকা জমা', 'पैसे प्राप्त', 'Receive money') : l('টাকা দেওয়া', 'पैसे देना', 'Pay money'),
        report?.parties.find(row => row.id === pending.party)?.name ?? l('পার্টির নাম পাওয়া যায়নি', 'पार्टी का नाम उपलब्ध नहीं', 'Party name unavailable'),
        settings.accounts.find(row => row.id === pending.account)?.name ?? String(pending.account),
        String(pending.date), money(String(pending.amount)), pending.reference, pending.note,
    ].filter(Boolean).join(' · ') : '';
    return <section className="books-card workspace-settings"><h2>{l('জমা / পেমেন্ট', 'जमा / भुगतान', 'Receive / pay')}</h2>{!pending&&<label>{l('ধরন','प्रकार','Type')}<select disabled={busy||Boolean(pending)} value={kind} onChange={e=>{setKind(e.target.value as typeof kind);setParty('');}}><option value="receipt">{l('টাকা জমা','पैसे प्राप्त','Receive money')}</option><option value="payment">{l('টাকা দেওয়া','पैसे देना','Pay money')}</option><option value="expense">{l('খরচের পেমেন্ট','खर्च भुगतान','Expense payment')}</option></select></label>}{kind==='expense'?<ExpensePayment {...{company,userId,language,onChanged}}/>:<form onSubmit={event => { event.preventDefault(); void save(); }}> {pending?<output className="books-hint"><strong>{l('পেমেন্ট সেভ নিশ্চিত নয়', 'भुगतान की पुष्टि नहीं हुई', 'Unconfirmed payment')}</strong>{' · '}{restoredDetails}</output>:<fieldset disabled={busy || Boolean(pending)}><label>{l('পার্টি', 'पार्टी', 'Party')}<select required value={party} onChange={e => setParty(e.target.value)}><option value="">{l('বেছে নিন', 'चुनें', 'Choose')}</option>{report?.parties.filter(p => p.kind === 'both' || p.kind === (kind === 'receipt' ? 'customer' : 'supplier')).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>{party&&<>{balance?.key===balanceKey?<OutstandingPreview due={balance.due} amount={amount} language={language}/>:<small>{l('বাকি যাচাই হচ্ছে / পাওয়া যায়নি','बकाया जाँच / अनुपलब्ध','Checking outstanding / unavailable')}</small>}</>}<label>{l('তারিখ', 'तारीख', 'Date')}<input required type="date" max={today()} value={date} onChange={e => setDate(e.target.value)}/></label><label>{l('টাকা', 'रकम', 'Amount')}<input required inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)}/></label><label>{l('অ্যাকাউন্ট', 'खाता', 'Account')}<select value={account} onChange={e => setAccount(e.target.value)}>{settings.accounts.filter(a => a.active).map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label><label>{l('রেফারেন্স (ঐচ্ছিক)', 'संदर्भ (वैकल्पिक)', 'Reference (optional)')}<input maxLength={80} value={reference} onChange={e => setReference(e.target.value)}/></label><label>{l('বিবরণ', 'विवरण', 'Description')}<input maxLength={500} value={note} onChange={e => setNote(e.target.value)}/></label></fieldset>}<TutorialNote><p>{l('টাকা কম থাকলেও পেমেন্ট হবে; ব্যালেন্স মাইনাস দেখাবে।', 'रकम कम होने पर भी भुगतान होगा; बैलेंस ऋणात्मक दिखेगा।', 'Payments can make the account balance negative.')}</p></TutorialNote><button type="submit" disabled={busy}>{pending ? l('একই পেমেন্ট আবার পাঠান', 'वही भुगतान फिर भेजें', 'Retry same payment') : l('যাচাই ও সেভ', 'जाँचें और सहेजें', 'Review & save')}</button></form>}{message && <output>{message}</output>}</section>;
}
