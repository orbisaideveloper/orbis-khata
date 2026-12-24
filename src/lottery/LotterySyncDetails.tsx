import { usesPhoneSellerRecovery, type RecoveryMode } from './seller-recovery';
import type { RecoverySale, SellerRecoverySnapshot } from './seller-recovery-contract';
import { SellerRecoveryActions } from './SellerRecoveryActions';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { knownSellerFailureCode, type AccountingSellerWorkingRecord } from '../../vendor/foundation-lottery/src/admin/models/lotteryAccountingLocalStore';
import type { LotteryWorkspace } from '../../vendor/foundation-lottery/src/admin/models/lotteryAccountingTypes';
import { accountingBusinessDate } from '../../vendor/foundation-lottery/src/admin/models/lotteryAccountingBusinessDate';
import { useLotteryLanguage } from './language';
import { inLanguage } from '../localize';

type Props = Readonly<{
  label: string;
  records: AccountingSellerWorkingRecord[];
  workspace: LotteryWorkspace | null;
  warning: string | null;
  onRecover?: (record: AccountingSellerWorkingRecord, mode: RecoveryMode, reviewed?: RecoverySale | null) => Promise<'confirmed' | 'discarded'>;
  onInspect?: (record: AccountingSellerWorkingRecord) => Promise<SellerRecoverySnapshot>;
  onReview?: (record: AccountingSellerWorkingRecord) => Promise<boolean>;
  deviceLocal?: boolean;
  readFailure?: (record: AccountingSellerWorkingRecord) => Promise<string | undefined>;
}>;

type SyncText = (bn: string, hi: string, en: string) => string;

function describeSellerSyncFailure(reason: string, text: SyncText): string {
  if (reason === 'NEGATIVE_STOCK') {
    return text('বিল পোস্ট হয়নি: যথেষ্ট টিকিট স্টক নেই। স্টকিস্ট কেনা বা পাঠানো টিকিটের সংখ্যা মিলিয়ে আবার সেভ করুন।', 'बिल पोस्ट नहीं हुआ: टिकट स्टॉक कम है। स्टॉकिस्ट खरीद या भेजे गए टिकटों की संख्या जाँचकर फिर सेव करें।', 'Bill not posted: not enough ticket stock. Check Stockist Purchase or the dispatch quantity, then save again.');
  }
  if (reason === 'SELLER_DRAFT_CONFLICT' || reason === 'SELLER_FINAL_CONFLICT') {
    return text('ফোনের এন্ট্রি ও সার্ভারের সংস্করণ মেলেনি। আগে এন্ট্রিটি মিলিয়ে দেখুন।', 'फोन और सर्वर की एंट्री का संस्करण नहीं मिला। पहले जाँचें।', 'The local entry and server version differ. Review the entry first.');
  }
  return text('আগের সেভ নিশ্চিত হয়নি। এন্ট্রি খুলে বার্তাটি পরীক্ষা করুন।', 'पिछला सेव पक्का नहीं हुआ। एंट्री खोलकर संदेश जाँचें।', 'The earlier save was not confirmed. Open the entry to check the message.');
}

function describeRecoveryResult(phoneRecovery: boolean, result: string, text: SyncText): string {
  if (phoneRecovery && result === 'confirmed') return text('ফোনের লেজারে বিল আগেই সেভ ছিল। দ্বিতীয়বার সেভ হয়নি।','बिल फ़ोन लेजर में पहले से था। फिर सेव नहीं हुआ।','The phone ledger already contained this bill. It was not posted again.');
  if (phoneRecovery) return text('পুরোনো কাজের কপি আর্কাইভ হয়েছে। ফোনের লেজার বা পেমেন্ট বদলায়নি।','पुरानी कार्य प्रति संग्रहित है। फ़ोन का लेजर या भुगतान नहीं बदला।','The older working copy was archived. Phone ledger and receipts are unchanged.');
  if (result === 'confirmed') return text('সার্ভারে এন্ট্রি নিশ্চিত হয়েছে। পুনরায় পোস্ট হয়নি।', 'सर्वर पर एंट्री की पुष्टि हुई। दोबारा पोस्ट नहीं हुई।', 'The server entry is confirmed. No duplicate was posted.');
  return text('অপেক্ষমান কপি বাদ দেওয়া হয়েছে; recovery copy আছে। সার্ভারের হিসাব রাখা হয়েছে।', 'स्थानीय बदलाव हटे; रिकवरी कॉपी है। सर्वर का हिसाब सुरक्षित है।', 'Pending changes were discarded; a recovery copy is kept. Server accounting is unchanged.');
}

/** Displays local recovery data; never deletes or automatically resubmits a financial write. */
export function LotterySyncDetails({ label, records, workspace, warning, onReview, readFailure, onRecover, onInspect, deviceLocal = false }: Props) {
  const phoneRecovery = usesPhoneSellerRecovery();
  const [result, setResult] = useState('');
  const [open, setOpen] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [reviewBlocked, setReviewBlocked] = useState(false);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const dialog = useRef<HTMLDialogElement>(null);
  const language = useLotteryLanguage();
  const text = (bn: string, hi: string, en: string) => inLanguage(language, bn, hi, en);
  const statusLabels: Record<string, string> = {
    'Synced': text('সিঙ্ক সম্পন্ন','सिंक पूरा','Synced'),
    'Sync error': text('সিঙ্কে সমস্যা','सिंक में समस्या','Sync error'),
    'Syncing': text('সিঙ্ক হচ্ছে','सिंक जारी है','Syncing'),
    'Storage warning': text('সংরক্ষণে সতর্কতা','स्टोरेज चेतावनी','Storage warning'),
    'Device storage error': text('ফোনে সংরক্ষণে সমস্যা','डिवाइस स्टोरेज में समस्या','Device storage error'),
    'Device storage': text('ফোনের সংরক্ষণ','डिवाइस स्टोरेज','Device storage'),
    'Saved on device': text('ফোনে সংরক্ষিত','डिवाइस पर सहेजा','Saved on device'),
    'ERROR': text('ত্রুটি','त्रुटि','ERROR'),
    'PENDING': text('অপেক্ষমান','लंबित','PENDING'),
    'SYNCING': text('সিঙ্ক হচ্ছে','सिंक जारी है','SYNCING'),
    'LOCAL_SAVED': text('ফোনে সংরক্ষিত','डिवाइस पर सहेजा','LOCAL_SAVED'),
  };
  const pendingCount = /^Pending sync \((\d+)\)$/u.exec(label)?.[1];
  let displayLabel = statusLabels[label] ?? text('সিঙ্কের অবস্থা','सिंक की स्थिति',label);
  if (pendingCount && deviceLocal) {
    displayLabel = text(`ফোনের কাজের কপি (${pendingCount})`, `फ़ोन की कार्य प्रतियाँ (${pendingCount})`, `Phone working copies (${pendingCount})`);
  } else if (pendingCount) {
    displayLabel = text(`সিঙ্কের অপেক্ষায় (${pendingCount})`,`लंबित सिंक (${pendingCount})`,label);
  }
  const pending = records.filter(record => record.syncState !== 'SYNCED');
  const phoneStatus = phoneRecovery && (pending.length > 0 || Boolean(warning));
  if (phoneRecovery && !phoneStatus) displayLabel = text('অসম্পূর্ণ এন্ট্রি নেই','कोई अधूरी एंट्री नहीं','No unsaved entries');
  if (phoneStatus) {
    displayLabel = text(`সেভ নিশ্চিত নয় (${pending.length})`, `सेव की पुष्टि नहीं (${pending.length})`, `Save not confirmed (${pending.length})`);
  }
  useEffect(() => {
    if (!open) return;
    const element = dialog.current;
    if (element?.showModal) element.showModal();
    else element?.setAttribute('open', '');
    return () => element?.close?.();
  }, [open]);
  const show = async () => {
    setReviewBlocked(false);
    setOpen(true);
    if (!readFailure) return;
    const entries = await Promise.all(pending.map(async record => {
      try {
        return [record.key, knownSellerFailureCode(await readFailure(record)) ?? ''] as const;
      } catch { return [record.key, ''] as const; }
    }));
    setReasons(Object.fromEntries(entries));
  };
  return <>
    <button type="button" className="lottery-sync-dot lottery-sync-trigger" aria-label={text('হিসাবের সিঙ্কের অবস্থা','खाते की सिंक स्थिति','Accounting local sync status')}
      data-sync={label === 'Synced' && !phoneStatus ? 'ok' : 'pending'} title={displayLabel}
      aria-expanded={open} onClick={() => void show()}>
      <span aria-hidden="true" className="lottery-sync-light"/><span className="lottery-sr-only">{displayLabel}</span>
    </button>
    {open && createPortal(<dialog ref={dialog} aria-label={text('সিঙ্কের বিবরণ','सिंक विवरण','Local sync details')} className="lottery-sync-dialog"
      onCancel={event => { event.preventDefault(); setOpen(false); }}>
      <header className="lottery-sync-heading">
        <h2>{deviceLocal || phoneRecovery ? text('ফোনের এন্ট্রির অবস্থা', 'फ़ोन की एंट्री की स्थिति', 'Phone entry status')
          : text('সিঙ্কের অবস্থা', 'सिंक की स्थिति', 'Sync status')}</h2>
        <button type="button" aria-label={text('বন্ধ করুন', 'बंद करें', 'Close')} onClick={() => setOpen(false)}>×</button>
      </header>
      <p className="lottery-sync-summary">{displayLabel}</p>
      {warning && <p>{text('ফোনের সংরক্ষিত তথ্য পড়তে বা পরিষ্কার করতে সমস্যা হয়েছে।', 'डिवाइस का डेटा पढ़ने या साफ करने में समस्या है।', 'Local recovery storage needs attention.')}</p>}
      {pending.length > 0 && <ul className="lottery-sync-records">{pending.map(record => <li key={record.key}>
        <strong>{workspace?.parties.find(party => party.id === record.partyId)?.name ?? text('পার্টি পাওয়া যায়নি', 'पार्टी नहीं मिली', 'Party unavailable')}</strong>
        <p>{record.occurredAt} · {(phoneRecovery ? text('সেভ নিশ্চিত নয়','सेव की पुष्टि नहीं','Save not confirmed') : statusLabels[record.syncState] ?? record.syncState)}</p>
        {reasons[record.key] && <>
          <p>{describeSellerSyncFailure(reasons[record.key], text)}</p>
          <p className="lottery-sync-reason">{reasons[record.key]}</p>
        </>}
        {deviceLocal && <p>{text('এই ফোনের কাজের কপি। এটি গ্রাহকের কাছে পৌঁছানোর স্ট্যাটাস নয়।', 'यह फ़ोन की कार्य प्रति है। इससे ग्राहक तक पहुँचने की पुष्टि नहीं होती।', 'Working copy on this phone. This is not the customer delivery status.')}</p>}
        {deviceLocal && <p>{text('এটি সার্ভার থেকে উদ্ধার করার এন্ট্রি নয়।', 'यह सर्वर रिकवरी वाली एंट्री नहीं है।', 'Server recovery does not apply.')}</p>}
        {deviceLocal && workspace?.sales?.some(sale => sale.status === 'POSTED' && sale.partyId === record.partyId &&
          accountingBusinessDate(sale.occurredAt) === accountingBusinessDate(record.occurredAt)) &&
          <p>{text('এই তারিখের পোস্ট করা বিল লেজারে আছে। অপেক্ষমাণ কপিটি নতুন বিল বা পেমেন্ট নয়।', 'इस तारीख का पोस्ट किया हुआ बिल लेजर में है। प्रतीक्षा वाली प्रति कोई नया बिल या भुगतान नहीं है।', 'A posted bill for this date is in the ledger. The pending copy is not another bill or payment.')}</p>}
        {!deviceLocal && onRecover && <SellerRecoveryActions inspect={onInspect} localOnly={phoneRecovery} record={record} recover={onRecover} onComplete={setResult}/>}
        {onReview && <button type="button" className="lottery-sync-review" disabled={reviewing} onClick={async () => { setReviewing(true); try { if (await onReview(record)) setOpen(false); else setReviewBlocked(true); } catch { setReviewBlocked(true); } finally { setReviewing(false); } }}>{text('এন্ট্রি খুলে যাচাই করুন', 'एंट्री खोलकर जाँचें', 'Review entry')}</button>}
      </li>)}</ul>}
      {reviewBlocked && <output>{text("বর্তমান এন্ট্রির সেভ শেষ করে আবার চেষ্টা করুন।", "मौजूदा एंट्री सेव करके फिर कोशिश करें।", "Finish saving the current entry before opening another date.")}</output>}
      {result && <output>{describeRecoveryResult(phoneRecovery, result, text)}</output>}
      <p className="lottery-sync-help">{phoneRecovery
        ? text('এন্ট্রি খুলে দেখে Save চাপুন। লেজারে নিশ্চিত হলে তবেই সেভ হবে।','एंट्री खोलें और देखकर Save दबाएँ। खाते में पुष्टि के बाद ही सेव होगा।','Open the entry, review and press Save. Only a confirmed ledger entry is saved.')
        : text('তথ্য মুছে ফেলা হয়নি। এন্ট্রি খুললে বিলের অটোসেভ আবার চেষ্টা করতে পারে। পেমেন্ট নিজে থেকে পাঠানো হবে না।', 'डेटा नहीं मिटाया गया। एंट्री खोलने पर बिल का ऑटोसेव फिर कोशिश कर सकता है। भुगतान अपने आप नहीं भेजा जाएगा।', 'Your local entry is preserved. Opening it can retry the existing bill autosave. Payments are never submitted automatically.')}</p>
    </dialog>, document.body)}
  </>;
}
