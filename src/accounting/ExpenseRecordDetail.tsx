import { LedgerDocumentActions } from '../daily-ledger/LedgerDocumentActions';
import {LedgerExplorer,type LedgerEntity} from './LedgerExplorer';
import {ExpenseLines} from './ExpenseLines';
import {settlementMinor} from './record-line-amount';
import { useRecordDialog } from './use-record-dialog';
import type { RecordDetailProps } from './record-detail-props';
import { useEffect, useRef, useState } from 'react';
import { inLanguage } from '../localize';
import { confirmDelete } from '../confirm-delete';
import { money, minor } from './model';
import { quantity, displayQuantity } from '../inventory/model';
import { amountFromRate, rateMinor } from '../billing/amounts';
import { useWorkspaceSettings } from './use-settings';
import { billError } from './business-error';
import type { ExpenseCommand } from './expense-model';
type ExpenseDetail = {
    expense: ExpenseCommand & {
        effective_date?: string;
        amount_minor?: string;
        parent_id?: string | null;
    };
    lines: {
        description: string;
        quantity: string;
        unit: string;
        rate: string;
        unit_rate?: string;
    }[] | null;
};
export function ExpenseRecordDetail({ company, id, mode, language, onClose, onChanged }: RecordDetailProps) {
    const [ledger,setLedger] = useState<LedgerEntity|null>(null);
    const correcting = useRef(false);
    const close = () => { if (!correcting.current) onClose(); };
    const dialog = useRecordDialog(ledger ? () => { if (!correcting.current) setLedger(null); } : close);
    const { request } = useWorkspaceSettings(company), [data, setData] = useState<ExpenseDetail | null>(null), [editing, setEditing] = useState(mode === 'edit'), [amount, setAmount] = useState(''),[discount,setDiscount]=useState('0'), [date, setDate] = useState(''), [reference, setReference] = useState(''), [note, setNote] = useState(''), [lines, setLines] = useState<{
        key: string;
        description: string;
        qty: string;
        rate: string;
        unit: string;
    }[]>([]), [error, setError] = useState(''), [busy, setBusy] = useState(false), [operation] = useState(() => crypto.randomUUID()), [replacementId] = useState(() => crypto.randomUUID());
    const l = (bn: string, hi: string, en: string) => inLanguage(language, bn, hi, en);
    useEffect(() => {
        let alive = true;
        void request<ExpenseDetail>('workspace', { company, action: 'detail', id }).then(value => {
            if (!alive) {
                return;
            }
            if (!value?.expense) {
                setError('Entry unavailable');
                return;
            }
            const e = value.expense;
            const gross=(value.lines??[]).reduce((sum,row)=>sum+BigInt(row.unit_rate?amountFromRate(displayQuantity(row.quantity),row.unit_rate):String((BigInt(row.quantity)*BigInt(row.rate)+500000n)/1000000n)),0n),less=gross-BigInt(e.amount_minor??e.amount);if(value.lines?.length&&less>=0n)setDiscount(String(less/100n)+'.'+String(less%100n).padStart(2,'0'));
            setData(value);
            setDate(e.effective_date ?? e.date);
            setReference(e.reference);
            setNote(e.note);
            const n = BigInt(e.amount_minor ?? e.amount);
            setAmount((n / 100n) + '.' + String(n % 100n).padStart(2, '0'));
            setLines((value.lines ?? []).map(row => ({ key: crypto.randomUUID(), description: row.description, qty: displayQuantity(row.quantity), rate: row.unit_rate ?? String(BigInt(row.rate) / 100n) + '.' + String(BigInt(row.rate) % 100n).padStart(2, '0'), unit: row.unit })));
        }, () => {
            if (alive) {
                setError('Entry unavailable');
            }
        });
        return () => { alive = false; };
    }, [company, id, request]);
    async function correct(remove: boolean) {
        if (!data || correcting.current) {
            return;
        }
        try {
            let replacement = null;
            if (remove) {
                if (!confirmDelete(language, reference || id)) {
                    return;
                }
            }
            else {
                const editedLines = lines.map(row => ({ description: row.description, quantity: quantity(row.qty), unit: row.unit, rate: rateMinor(row.rate), unit_rate: row.rate }));
                const total = lines.length ? String(lines.reduce((sum, row) => sum + BigInt(amountFromRate(row.qty, row.rate)), 0n)-BigInt(settlementMinor(discount))) : minor(amount);if(BigInt(total)<=0n)throw new Error('INVALID_DISCOUNT');
                const old = data.expense;
                const command: ExpenseCommand = { id: replacementId, company, date, kind: old.kind, amount: total, category: old.category, payee: old.payee, method: old.method, parent: old.parent_id ?? old.parent ?? null, reference, note };
                replacement = { company, action: 'expense', id: replacementId, command, lines: editedLines,...(lines.length?{discount:settlementMinor(discount)}:{}) };
                if (!window.confirm(l('পরিবর্তিত খরচ যাচাই করেছেন?', 'बदला खर्च जाँचा है?', 'Have you reviewed the changed expense?')) || !window.confirm(l('শেষবার নিশ্চিত করে সেভ করুন।', 'अंतिम पुष्टि करें।', 'Final confirmation — save changes?'))) {
                    return;
                }
            }
            correcting.current = true;
            setBusy(true);
            await request('workspace', { company, action: 'correct', id: operation, target: id, type: 'expense', reason: remove ? 'Expense deleted by owner' : 'Expense edited by owner', replacement });
            onChanged();
        }
        catch (e) {
            setError(billError(e, language, l('সেভ হয়নি। আবার চেষ্টা করুন।', 'सहेजा नहीं गया। फिर कोशिश करें।', 'Not saved. Retry.')));
        }
        finally {
            correcting.current = false;
            setBusy(false);
        }
    }
    function expenseDocument(record: ExpenseDetail) {
        const expense = record.expense;
        const effectiveDate = expense.effective_date ?? expense.date;
        return {
            name: [l('খরচ', 'खर्च', 'Expense'), expense.reference || id, expense.payee || expense.category].join(' · '),
            from: effectiveDate, to: effectiveDate,
            headings: [l('বিবরণ', 'विवरण', 'Description'), l('পরিমাণ', 'मात्रा', 'Quantity'), l('একক', 'इकाई', 'Unit'),
                l('দর', 'दर', 'Rate'), l('টাকা', 'रकम', 'Amount')],
            rows: (record.lines ?? []).map(line => {
                const qty = displayQuantity(line.quantity);
                const total = line.unit_rate ? amountFromRate(qty, line.unit_rate) : (BigInt(line.quantity) * BigInt(line.rate) + 500000n) / 1000000n;
                return [line.description, qty, line.unit, line.unit_rate ?? money(line.rate), money(total)];
            }),
            totals: [l('মোট', 'कुल', 'Total'), money(expense.amount_minor ?? expense.amount), expense.method ?? '', expense.note].filter(Boolean),
        };
    }
    return <dialog ref={dialog} onCancel={event => { event.preventDefault(); close(); }} className="record-detail record-page books-card" aria-modal="true" aria-label={l('খরচের বিস্তারিত', 'खर्च विवरण', 'Expense details')}><button disabled={busy} type="button" onClick={close}>{l('বন্ধ করুন', 'बंद करें', 'Close')}</button>{error && <output role="alert">{error}</output>}{data && ledger && <LedgerExplorer key={ledger.id} company={company} language={language} from="0001-01-01" to={date} version={0} parties={[]} initialSelection={ledger} onBack={()=>setLedger(null)}/>}{data && !ledger && <><h3><button type="button" className="record-entity-link" onClick={()=>setLedger({id:'expense:'+id,name:data.expense.payee||data.expense.category,type:'expense',...(data.expense.payee?{payee:data.expense.payee}:{category:data.expense.category})})}>{data.expense.payee || data.expense.category}</button></h3><p>{date} · {reference} · {money(data.expense.amount_minor ?? data.expense.amount)}</p>{!editing&&lines.length>0&&<><ExpenseLines lines={lines} language={language}/><p>{l('লেস / ডিসকাউন্ট','छूट','Less / discount')}: {money(settlementMinor(discount))}</p></>}{!editing && <LedgerDocumentActions language={language} document={() => expenseDocument(data)}/>}
    {editing && <><label>{l('তারিখ', 'तारीख', 'Date')}<input type="date" value={date} onChange={e => setDate(e.target.value)}/></label><label>{l('রেফারেন্স (ঐচ্ছিক)', 'संदर्भ (वैकल्पिक)', 'Reference (optional)')}<input maxLength={80} value={reference} onChange={e => setReference(e.target.value)}/></label>{lines.length ? <ExpenseLines lines={lines} language={language} onChange={(index,field,value)=>setLines(old=>old.map((r,i)=>i===index?{...r,[field]:value}:r))}/> : <label>{l('টাকা', 'रकम', 'Amount')}<input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)}/></label>}{lines.length>0&&<label>{l('লেস / ডিসকাউন্ট','छूट','Less / discount')}<input inputMode="decimal" value={discount} onChange={e=>setDiscount(e.target.value)}/></label>}<label>{l('নোট', 'टिप्पणी', 'Note')}<input value={note} onChange={e => setNote(e.target.value)}/></label><button disabled={busy} type="button" onClick={() => { void correct(false); }}>{l('যাচাই ও সেভ', 'जाँचें और सहेजें', 'Review & save')}</button></>}<div className="books-buttons"><button disabled={busy} type="button" onClick={() => setEditing(true)}>{l('এডিট', 'बदलें', 'Edit')}</button><button disabled={busy} type="button" onClick={() => { void correct(true); }}>{l('ডিলিট', 'मिटाएँ', 'Delete')}</button></div></>}</dialog>;
}
