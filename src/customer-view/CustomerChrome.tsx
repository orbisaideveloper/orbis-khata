import type { ReactNode } from 'react'
import { ArrowLeft, BookOpen, House, ListChecks, Ticket } from 'lucide-react'
import type { Language } from '../i18n'
import { inLanguage } from '../localize'
import { shareCopy } from './copy'

export function CustomerHeader({ language, menu, backLabel, onBack }: Readonly<{
  language: Language
  menu?: ReactNode
  backLabel: string
  onBack: () => void
}>) {
  return <header className="customer-heading lottery-customer-chrome" lang={language}>
    <div className="lottery-customer-head-inner">
      <div className="lottery-customer-menu-slot">{menu}</div>
      <div className="lottery-customer-title"><strong className="lottery-customer-brand">ORBIS</strong>
        <h1 tabIndex={-1}>{shareCopy(language, 'title')}</h1></div>
      <button type="button" className="lottery-customer-back" aria-label={backLabel} onClick={onBack}>
        <ArrowLeft aria-hidden="true"/>
      </button>
    </div>
  </header>
}

export type CustomerShortcut = 'khata' | 'results'

export function CustomerBottom({ language, onHome, onBooks, onSelect }: Readonly<{
  language: Language
  onHome: () => void
  onBooks: () => void
  onSelect?: (module: CustomerShortcut) => void
}>) {
  const t = (bn: string, hi: string, en: string) => inLanguage(language, bn, hi, en)
  return <nav className="lottery-customer-bottom" lang={language} aria-label={t('গ্রাহক ভিউ নেভিগেশন', 'ग्राहक दृश्य नेविगेशन', 'Customer view navigation')}>
    <div className="lottery-customer-bottom-inner">
      <button type="button" onClick={onHome}><House aria-hidden="true"/><span>{t('হোম', 'होम', 'Home')}</span></button>
      {onSelect && <button type="button" onClick={() => onSelect('khata')}><BookOpen aria-hidden="true"/><span>{t('খাতাবই', 'खाता बही', 'Khata Boi')}</span></button>}
      <button type="button" onClick={onBooks}><Ticket aria-hidden="true"/><span>{t('লটারি', 'लॉटरी', 'Lottery')}</span></button>
      {onSelect && <button type="button" onClick={() => onSelect('results')}><ListChecks aria-hidden="true"/><span>{t('লটারি রেজাল্ট', 'लॉटरी नतीजे', 'Lottery results')}</span></button>}
    </div>
  </nav>
}
