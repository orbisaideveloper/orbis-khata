import { useState } from 'react'
import type { Language } from './i18n'
import { inLanguage } from './localize'

const steps = {
  login: [
    ['আপনার ORBIS অ্যাকাউন্টে ঢুকুন।', 'अपने ORBIS अकाउंट में साइन इन करें।', 'Sign in to your ORBIS account.'],
    ['পাসওয়ার্ড ভুলে গেলে রিকভারি ব্যবহার করুন।', 'पासवर्ड भूलने पर रिकवरी का उपयोग करें।', 'Use account recovery if you forgot your password.'],
  ],
  workspace: [
    ['যে মডিউলে কাজ করবেন সেটি খুলুন।', 'काम के लिए मॉड्यूल खोलें।', 'Open the module you want to use.'],
    ['অন্য মডিউলে যেতে মূল হোমে ফিরুন।', 'दूसरा मॉड्यूल खोलने के लिए मुख्य होम पर लौटें।', 'Return to Main home to choose a different module.'],
  ],
  khata: [
    ['প্রথমে সঠিক কোম্পানি বেছে নিন।', 'पहले सही कंपनी चुनें।', 'Choose the company you want to work in.'],
    ['বিল সেভ করার আগে পার্টি, তারিখ ও পরিমাণ মিলিয়ে নিন।', 'बिल सहेजने से पहले पार्टी, तारीख़ और रकम जाँचें।', 'Review the party, date and amount before saving a bill.'],
  ],
  lottery: [
    ['সঠিক প্রতিষ্ঠান ও সময়কাল বেছে নিন।', 'सही संगठन और अवधि चुनें।', 'Choose the right organization and period.'],
    ['জমা নিশ্চিত করার আগে পেমেন্টের ভাগ মিলিয়ে নিন।', 'जमा की पुष्टि से पहले भुगतान का बँटवारा जाँचें।', 'Review the payment split before confirming a receipt.'],
  ],
  daily: [
    ['আয়, খরচ বা ট্রান্সফার বেছে নিন।', 'आय, खर्च या ट्रांसफ़र चुनें।', 'Choose income, expense or transfer.'],
    ['আগের এন্ট্রি দেখতে হিস্টোরি খুলুন।', 'पुरानी एंट्री देखने के लिए हिस्ट्री खोलें।', 'Open History to see previous entries.'],
  ],
} as const

export function isGuideView(view: string): view is keyof typeof steps {
  return Object.hasOwn(steps, view)
}

export function TutorialGuide({ language, view }: Readonly<{ language: Language; view: keyof typeof steps }>) {
  const [step, setStep] = useState(0)
  const [dismissed, setDismissed] = useState(false)
  const t = (bn: string, hi: string, en: string) => inLanguage(language, bn, hi, en)
  const final = step === steps[view].length - 1
  const [bn, hi, en] = steps[view][step]

  return <details className="guided-tutorial">
    <summary>{t('সহায়তা ও টিউটোরিয়াল', 'सहायता और ट्यूटोरियल', 'Help & Tutorials')}</summary>
    {dismissed ? <button type="button" onClick={() => { setStep(0); setDismissed(false) }}>
      {t('আবার শুরু করুন', 'फिर शुरू करें', 'Replay tutorial')}
    </button> : <>
      <p aria-live="polite">{t(bn, hi, en)}</p>
      <div className="guided-tutorial-actions">
        <button type="button" disabled={step === 0} onClick={() => setStep(step - 1)}>{t('আগের ধাপ', 'पिछला', 'Back')}</button>
        <button type="button" onClick={() => setDismissed(true)}>{t('এড়িয়ে যান', 'छोड़ें', 'Skip')}</button>
        <button type="button" onClick={() => final ? setDismissed(true) : setStep(step + 1)}>
          {final ? t('শেষ করুন', 'समाप्त', 'Finish') : t('পরের ধাপ', 'अगला', 'Next')}
        </button>
      </div>
    </>}
  </details>
}
