import { useState, type ReactNode } from 'react'
import type { Language } from '../i18n'
import { inLanguage } from '../localize'

/** Outgoing party-sharing links are live permissions, not exact recipient-facing copies. */
export function LotteryStatementHome({ language, received }: Readonly<{ language: Language; received: ReactNode }>) {
  const [sent, setSent] = useState(false)
  const t = (bn: string, hi: string, en: string) => inLanguage(language, bn, hi, en)
  return <section className="lottery-customer-home">
    <div className="lottery-customer-switch">
      <button type="button" aria-pressed={!sent} onClick={() => setSent(false)}>{t('আমাকে পাঠানো', 'मुझे भेजे गए', 'Sent to me')}</button>
      <button type="button" aria-pressed={sent} onClick={() => setSent(true)}>{t('আমি পাঠিয়েছি', 'मैंने भेजे', 'Sent by me')}</button>
    </div>
    <div className="lottery-customer-intro"><h2>{t('স্টেটমেন্ট', 'विवरण', 'Statements')}</h2>
      {!sent && <p>{t('মহাজনের পাঠানো লটারির হিসাব', 'महाजन का भेजा लॉटरी विवरण', 'Lottery statements sent by your suppliers')}</p>}</div>
    {sent ? <p>{t('গ্রাহকের কাছে পৌঁছানো লটারি স্টেটমেন্টের যাচাইযোগ্য কপি এখানে পাওয়া যায়নি।',
      'यहाँ प्राप्तकर्ता तक पहुँचे लॉटरी विवरण की सत्यापित प्रति उपलब्ध नहीं है।',
      'No verifiable recipient-facing Lottery statement copy is available here.')}</p> : received}
  </section>
}
