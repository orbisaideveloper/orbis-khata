import { LedgerDocumentActions } from '../daily-ledger/LedgerDocumentActions';
import type {Language} from '../i18n';
import type {WorkspaceSettings} from './workspace-contract';
import {LedgerExplorer,type LedgerEntity} from './LedgerExplorer';
import { RecordSettlement } from './RecordSettlement';
import { RecordLines } from './RecordLines';
import {lineAmount,settlementMinor} from './record-line-amount';
import { useRecordDialog } from './use-record-dialog';
import type { RecordDetailProps } from './record-detail-props';
import { useEffect, useRef, useState } from 'react';
import { inLanguage } from '../localize';
import { confirmDelete } from '../confirm-delete';
import { money, minor, type Voucher } from './model';
import { quantity, displayQuantity, type InventoryCommand } from '../inventory/model';
import { amountFromRate, rateMinor } from '../billing/amounts';
import { useWorkspaceSettings } from './use-settings';
import { billError } from './business-error';
import { PaperPreview } from '../demo/PaperPreview';
import { BillShare } from '../billing/BillShare';
import { readBillTemplate } from '../billing/bill-preference';
type Detail = {
    voucher: Voucher | null;
    bill: (InventoryCommand & {
        total: string;
    }) | null;
    payments: {
        amount_minor: string;
        account?: string;
    }[];
    company_name?: string;
    party_name?: string;
    item_names?: Record<string, string>;
    account?: string;
};
function recordAdjustment(value:string,legacy:string){try{return value===''?BigInt(legacy):-BigInt(minor(value));}catch{return 0n;}}
export function RecordDetail({ company, id, mode, language, onClose, onChanged }: RecordDetailProps) {
    const [ledger,setLedger] = useState<LedgerEntity|null>(null);
    const inFlight = useRef(false);
    const tryClose = () => { if (!inFlight.current) onClose(); };
    const dialog = useRecordDialog(() => {
        if (inFlight.current) return;
        if (ledger) setLedger(null);
        else tryClose();
    });
    const { request, settings } = useWorkspaceSettings(company), [data, setData] = useState<Detail | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(false), [editing, setEditing] = useState(mode === 'edit'), [paid, setPaid] = useState('0'),[discount,setDiscount]=useState(''), [amount, setAmount] = useState(''), [date, setDate] = useState(''), [reference, setReference] = useState(''), [note, setNote] = useState(''), [account, setAccount] = useState('cash'), [lines, setLines] = useState<{
        key: string;
        item: string;
        warehouse: string;
        quantity: string;
        rate: string;
    }[]>([]), [operationId] = useState(() => crypto.randomUUID()), [replacementId] = useState(() => crypto.randomUUID());
    const t = { close: inLanguage(language, 'বন্ধ করুন', 'बंद करें', 'Close'), save: inLanguage(language, 'পরিবর্তন যাচাই ও সংরক্ষণ', 'बदलाव जाँचें और सहेजें', 'Review & save changes'), remove: inLanguage(language, 'ডিলিট', 'मिटाएँ', 'Delete'), edit: inLanguage(language, 'এডিট', 'बदलें', 'Edit'), failed: inLanguage(language, 'তথ্য পড়া বা সংরক্ষণ হয়নি। আবার চেষ্টা করুন।', 'डेटा पढ़ा या सहेजा नहीं गया। फिर कोशिश करें।', 'Could not load or save this entry. Retry.') };
    useEffect(() => {
        let alive = true;
        void request<Detail>('workspace', { company, action: 'detail', id }).then(value => {
            if (alive && value?.voucher) {
                setData(value);
                setPaid(String((value.payments ?? []).reduce((sum,p)=>sum+BigInt(p.amount_minor),0n)/100n)+'.'+String((value.payments ?? []).reduce((sum,p)=>sum+BigInt(p.amount_minor),0n)%100n).padStart(2,'0'));
                const adjustment=BigInt(value.bill?.roundoff??'0');if(adjustment<0n)setDiscount(String(-adjustment/100n)+'.'+String(-adjustment%100n).padStart(2,'0'));
                const v = value.voucher;
                setDate(v.effective_date);
                setReference(v.reference);
                setNote(v.note);
                setAmount((BigInt(v.amount_minor) / 100n) + '.' + String(BigInt(v.amount_minor) % 100n).padStart(2, '0'));
                setAccount(value.account ?? value.payments?.[0]?.account ?? 'cash');
                setLines(value.bill?.lines.map(line => ({ key: crypto.randomUUID(), item: line.item, warehouse: line.warehouse, quantity: displayQuantity(line.quantity), rate: line.unit_rate ?? (BigInt(line.rate) / 100n) + '.' + String(BigInt(line.rate) % 100n).padStart(2, '0') })) ?? []);
            }
            else if (alive) {
                setError(t.failed);
            }
        }, () => {
            if (alive) {
                setError(t.failed);
            }
        });
        return () => { alive = false; };
    }, [company, id, request, t.failed]);
    async function mutate(remove: boolean) {
        if (!data?.voucher || inFlight.current) {
            return;
        }
        const v = data.voucher;
        let replacement: Record<string, unknown> | null = null;
        try {
            if (remove) {
                if (!confirmDelete(language, reference || id)) {
                    return;
                }
            }
            else {
                if (data.bill) {
                    const bill = { id: replacementId, company, kind: data.bill.kind, code: '', name: '', unit: '', party: data.bill.party, date, reference, note, lines: lines.map(line => ({ item: line.item, warehouse: line.warehouse, to: null, quantity: quantity(line.quantity), rate: rateMinor(line.rate), unit_rate: line.rate })) };
                    const command = bill;
                    replacement = { company, action: 'bill', bill: command, paid: settlementMinor(paid), account, roundoff: discount===''?data.bill.roundoff??'0':String(-BigInt(settlementMinor(discount))) };
                }
                else {
                    replacement = { company, action: 'payment', id: replacementId, party: v.party_id, kind: v.kind, date, amount: minor(amount), account, reference, note };
                }
                if (!window.confirm(inLanguage(language, 'আগের ও নতুন তথ্য দেখে পরিবর্তন নিশ্চিত করবেন?', 'पुराना और नया डेटा देखकर बदलाव की पुष्टि करें?', 'Confirm the reviewed changes?')) || !window.confirm(inLanguage(language, 'শেষবার নিশ্চিত করুন—পরিবর্তন সেভ করবেন?', 'अंतिम पुष्टि—बदलाव सहेजें?', 'Final confirmation — save these changes?'))) {
                    return;
                }
            }
            inFlight.current = true;
            setBusy(true);
            setError('');
            await request('workspace', { company, action: 'correct', id: operationId, target: id, type: 'voucher', reason: remove ? 'Deleted by owner' : 'Edited by owner', replacement });
            onChanged();
        }
        catch (e) {
            setError(billError(e, language, t.failed));
        }
        finally {
            inFlight.current = false;
            setBusy(false);
        }
    }
    const v = data?.voucher;

    return <dialog ref={dialog} onCancel={event => { event.preventDefault(); tryClose(); }} className="record-detail record-page books-card" aria-modal="true" aria-label={inLanguage(language, 'এন্ট্রির বিস্তারিত', 'एंट्री विवरण', 'Entry details')}><button disabled={busy} type="button" onClick={tryClose}>{t.close}</button>{error && <output role="alert">{error}</output>}{!v && !error && <p>…</p>}{v && ledger && <LedgerExplorer key={ledger.id} company={company} language={language} from="0001-01-01" to={v.effective_date} version={0} parties={[]} initialSelection={ledger} onBack={()=>setLedger(null)}/>}<span className="record-ledger-hint">{v && ledger && inLanguage(language,'বিলের তারিখ পর্যন্ত হিসাব','बिल की तारीख तक हिसाब','Ledger as of the bill date')}</span>{v && !ledger && <><h2 className="record-company">{data?.company_name}</h2><h3><button type="button" className="record-entity-link" onClick={()=>setLedger({id:v.party_id,name:data?.party_name||v.party_name,type:'party'})}>{data?.party_name || v.party_name || reference}</button></h3><p>{v.effective_date} · {v.reference} · {money(v.amount_minor)}</p>{editing ? <><div className="record-header-fields"><label>{inLanguage(language, 'তারিখ', 'तारीख', 'Date')}<input type="date" value={date} onChange={e => setDate(e.target.value)}/></label><label>{inLanguage(language, 'বিল নম্বর', 'बिल नंबर', 'Bill number')}<input maxLength={80} value={reference} onChange={e => setReference(e.target.value)}/></label></div>{data?.bill ? <RecordLines lines={lines} names={data.item_names ?? {}} language={language} onChange={(index,field,value)=>setLines(old=>old.map((row,i)=>i===index?{...row,[field]:value}:row))}/> : <label>{inLanguage(language, 'টাকা', 'रकम', 'Amount')}<input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)}/></label>}{data?.bill && <><label className="record-discount">{inLanguage(language,'লেস / ডিসকাউন্ট','छूट','Less / discount')}<input inputMode="decimal" value={discount} placeholder="0.00" onChange={e=>setDiscount(e.target.value)}/></label><RecordSettlement total={lines.reduce((sum,line)=>sum+lineAmount(line),0n)+recordAdjustment(discount,data.bill.roundoff??'0')} paid={paid} onPaid={setPaid} language={language}/></>}<label>{inLanguage(language, 'অ্যাকাউন্ট', 'खाता', 'Account')}<select value={account} onChange={e => setAccount(e.target.value)}>{settings.accounts.filter(a => a.active).map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label><label>{inLanguage(language, 'বিবরণ', 'विवरण', 'Description')}<input maxLength={500} value={note} onChange={e => setNote(e.target.value)}/></label><button disabled={busy} type="button" onClick={() => { void mutate(false); }}>{t.save}</button></> : <RecordPreview data={data} settings={settings} language={language} onLedger={setLedger}/>}{v.kind !== 'reversal' && <div className="books-buttons"><button disabled={busy} type="button" onClick={() => setEditing(true)}>{t.edit}</button><button disabled={busy} type="button" onClick={() => { void mutate(true); }}>{t.remove}</button></div>}</>}</dialog>;
}

function RecordPreview({data,settings,language,onLedger}:Readonly<{data:Detail|null;settings:WorkspaceSettings;language:Language;onLedger:(entity:LedgerEntity)=>void}>){
 const v=data?.voucher;
 return data?.bill ? <><div className="record-items"><table><thead><tr>{['#', inLanguage(language,'আইটেম','आइटम','Item'),inLanguage(language,'পরিমাণ','मात्रा','Quantity'),inLanguage(language,'দর','दर','Rate'),inLanguage(language,'টাকা','रकम','Amount')].map(label=><th key={label}>{label}</th>)}</tr></thead><tbody>{data.bill.lines.map((line,index)=><tr key={line.item+':'+line.warehouse+':'+index}><td>{index+1}</td><td><button type="button" className="record-entity-link" onClick={()=>onLedger({id:line.item,name:data.item_names?.[line.item]??line.item,type:'item'})}>{data.item_names?.[line.item]??line.item}</button></td><td>{displayQuantity(line.quantity)}</td><td>{money(line.rate)}</td><td>{money(line.unit_rate?amountFromRate(displayQuantity(line.quantity),line.unit_rate):(BigInt(line.quantity)*BigInt(line.rate)+500000n)/1000000n)}</td></tr>)}</tbody><tfoot><tr><th colSpan={4}>{inLanguage(language,'মোট','कुल','Total')}</th><td>{money(v?.amount_minor??'0')}</td></tr></tfoot></table></div><div className="bill-review"><details className="record-print-preview"><summary>{inLanguage(language,'প্রিন্ট প্রিভিউ','प्रिंट प्रीव्यू','Print preview')}</summary><PaperPreview template={settings.invoice?.template??readBillTemplate()} companyDetails={v?.kind==='sale'?settings.invoice?.details??'':''} draft="" continuation="" companyName={v?.kind==='sale'?settings.invoice?.name.trim()||data.company_name||'':data.company_name??''} title={v?.kind === 'sale' ? 'Sales invoice' : 'Purchase invoice'} memo="" numberLabel="Bill" number={v?.reference ?? ''} dateLabel="Date" date={v?.effective_date ?? ''} partyName={data.party_name ?? ''} partyDetails="" headings={['#', 'Item', 'Qty', 'Rate', 'Amount']} rows={data.bill.lines.map((line, index) => [String(index + 1), data.item_names?.[line.item] ?? line.item, displayQuantity(line.quantity), money(line.rate), money(line.unit_rate ? amountFromRate(displayQuantity(line.quantity), line.unit_rate) : (BigInt(line.quantity) * BigInt(line.rate) + 500000n) / 1000000n)])} totals={[["Total", money(v?.amount_minor ?? '0')], ["Received / paid", money((data.payments ?? []).reduce((sum, p) => sum + BigInt(p.amount_minor), 0n))]]} note={v?.note ?? ''} thanks="" signatures={[inLanguage(language,'পার্টির স্বাক্ষর','पार्टी हस्ताक्षर','Party signature'),inLanguage(language,'অনুমোদিত স্বাক্ষর','अधिकृत हस्ताक्षर','Authorized signature')]}/></details><BillShare language={language} name={v?.reference || 'bill'} printLabel={inLanguage(language, 'বিল প্রিন্ট', 'बिल प्रिंट', 'Print bill')}/></div><div className="record-settlement"><p>{inLanguage(language,'জমা / দেওয়া','जमा / भुगतान','Received / paid')}: {money((data.payments??[]).reduce((sum,p)=>sum+BigInt(p.amount_minor),0n))}</p><p>{inLanguage(language,'বাকি','बाकी','Remaining')}: {money(BigInt(v?.amount_minor??'0')-(data.payments??[]).reduce((sum,p)=>sum+BigInt(p.amount_minor),0n))}</p></div></> : v && <><p>{v.note}</p>
   <LedgerDocumentActions language={language} document={() => ({
    name: [data?.company_name, v.reference || v.id, v.party_name].filter(Boolean).join(' · '),
    from: v.effective_date, to: v.effective_date,
    headings: [inLanguage(language, 'বিবরণ', 'विवरण', 'Description'), inLanguage(language, 'টাকা', 'रकम', 'Amount')],
    rows: [[v.note || v.reference || v.kind, money(v.amount_minor)]],
    totals: [inLanguage(language, 'মোট', 'कुल', 'Total'), money(v.amount_minor)],
   })}/>
 </>;
}
