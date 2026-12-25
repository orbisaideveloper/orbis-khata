import { useRef, useState, type ReactNode } from 'react'
import { BookOpen, CalendarDays, Clock3, House, ShieldAlert, Ticket, UserRound } from 'lucide-react'
import type { ModuleTarget } from '../ModulePicker'
import { OrbisTextMark } from '../brand/OrbisTextMark'
import type { Language } from '../i18n'
import { inLanguage } from '../localize'
import { drawSlots, indiaDate, type DrawSlot } from './result-data'
import './results.css'
import { latestPublishedDraw, type PublishedDraw } from './published-draw'
import dearLogo from '../assets/dear-lottery-logo.png'
import { useResultFeed } from './useResultFeed'
import { ResultSheet } from './ResultSheet'
import { LiveDraw } from './LiveDraw'
import { TicketSearch } from './TicketSearch'
import type { TicketInput } from './ticket'
import { usesNativeLotteryPdf } from './native-pdf'

export function LotteryResults({ language, onBack, onSelect, menuControl }: Readonly<{ language: Language; onBack: () => void; onSelect?: (module: ModuleTarget) => void; menuControl?: ReactNode }>) {
  const nativePdf = usesNativeLotteryPdf()
  const feed = useResultFeed(true, nativePdf, true)
  const [selection, setSelection] = useState<PublishedDraw & { searchKey: string }>()
  const manualSelection = useRef(0)
  const published = feed.published ?? latestPublishedDraw(feed.results)
  const { date, slot } = selection ?? published ?? { date: '', slot: '1pm' as const }
  const searchKey = selection?.searchKey ?? `draw:${date}:${slot}`
  // A decoded full ticket changes the displayed draw without remounting its active check.
  const selectScannedTicket = (ticket: TicketInput) => setSelection({ date: ticket.date, slot: ticket.slot, searchKey })
  const selectManualDraw = (date: string, slot: DrawSlot) => setSelection({ date, slot, searchKey: `manual:${++manualSelection.current}` })
  const copy = (bn: string, hi: string, en: string) => inLanguage(language, bn, hi, en)
  const document = feed.documents.find(row => row.date === date && row.slot === slot)
  return <section className="scene light-scene active results-page" aria-labelledby="results-title">
    <header className="results-header">
      <div className="results-header-inner">
        <div className="results-menu-slot">{menuControl}</div>
        <h1 id="results-title"><OrbisTextMark/>{' '}<span className="results-heading-label">{copy('রেজাল্ট', 'नतीजे', 'Results')}</span></h1>
      </div>
    </header>
    <div className="results-scroll">
      <div className="results-brand"><img src={dearLogo} alt="Dear Lotteries" width="115" height="52"/><div><strong>{copy('ডিয়ার লটারি রেজাল্ট', 'डियर लॉटरी नतीजे', 'Dear Lottery Results')}</strong><span className="results-network" role="note">{feed.status === 'offline' ? copy('অফলাইন · PDF খুলতে ইন্টারনেট লাগতে পারে', 'ऑफ़लाइन · PDF के लिए इंटरनेट लग सकता है', 'Offline · PDFs may require internet') : copy('৩০ দিনের ফল · সিঙ্ক', '30 दिनों के नतीजे · सिंक', '30-day results · Sync')}</span></div></div>
      <div className="results-controls"><label><CalendarDays size={18} aria-hidden="true"/><input aria-label={copy('ড্রয়ের তারিখ', 'ड्रॉ की तारीख', 'Draw date')} type="date" value={date} max={indiaDate()} onChange={event => selectManualDraw(event.target.value, slot)}/></label><label><Clock3 size={18} aria-hidden="true"/><select aria-label={copy('ড্রয়ের সময় (ভারতীয় সময়)', 'ड्रॉ का समय (भारतीय समय)', 'Draw time (IST)')} value={slot} onChange={event => selectManualDraw(date, event.target.value as DrawSlot)}>{drawSlots.map(value => <option value={value} key={value}>{{ '1pm': '1 PM', '6pm': '6 PM', '8pm': '8 PM' }[value]}</option>)}</select></label></div>
      {!date && <p className="ticket-message"><output>{copy('যাচাই করা ফল এখন পাওয়া যায়নি। তারিখ ও সময় বেছে নিন, অথবা পুরো QR স্ক্যান করুন।', 'अभी सत्यापित नतीजा उपलब्ध नहीं है। तारीख और समय चुनें, या पूरा QR स्कैन करें।', 'No verified draw is available yet. Choose a date and draw, or scan a full ticket QR.')}</output></p>}
      <TicketSearch key={searchKey} onDrawLock={() => { if (date) setSelection(value => value ?? { date, slot, searchKey }) }} date={date} slot={slot} language={language} onDrawChange={selectScannedTicket}/>
      <LiveDraw language={language}/>
      {date && <ResultSheet key={'pdf:' + date + slot} document={document} date={date} slot={slot} language={language} nativePdf={nativePdf}/>}
      <p className="results-disclaimer" role="note"><ShieldAlert size={19} aria-hidden="true"/><span>{copy('ফল লটারি সংবাদের তথ্য অনুযায়ী দেখানো হচ্ছে। পুরস্কারের টাকা দেওয়া বা দাবি করার আগে মূল সরকারি গ্যাজেটের সঙ্গে মিলিয়ে নিন।', 'नतीजे लॉटरी संवाद की जानकारी पर आधारित हैं। इनाम देने या दावा करने से पहले मूल सरकारी गज़ट से मिलाएँ।', 'Results use Lottery Sambad data. Verify with the original official gazette before paying or claiming a prize.')}</span></p>
      <div className="results-ad-slot" data-ad-slot="results-footer"/>
      <p className="results-privacy">{copy('স্ক্যান ফোনেই হয়। কোনো ছবি আপলোড হয় না।', 'स्कैन फ़ोन पर होता है। तस्वीर अपलोड नहीं होती।', 'Scans stay on your device. No photo is uploaded.')}</p>
    </div>
    <nav className="results-bottom" aria-label={copy('রেজাল্ট নেভিগেশন', 'नतीजे नेविगेशन', 'Results navigation')}>
      <div className="results-bottom-inner">
        <button type="button" onClick={onBack}><House aria-hidden="true"/><span>{copy('হোম','होम','Home')}</span></button>
        {onSelect && <>
          <button type="button" onClick={() => onSelect('lottery')}><Ticket aria-hidden="true"/><span>{copy('লটারি','लॉटरी','Lottery')}</span></button>
          <button type="button" onClick={() => onSelect('customer')}><UserRound aria-hidden="true"/><span>{copy('গ্রাহক ভিউ','ग्राहक दृश्य','Customer View')}</span></button>
          <button type="button" onClick={() => onSelect('khata')}><BookOpen aria-hidden="true"/><span>{copy('খাতাবই','खाता बही','Khata Boi')}</span></button>
        </>}
      </div>
    </nav>
  </section>
}
