import type { Language } from './i18n'
import { inLanguage } from './localize'
import { guideTitles, moduleTours, type HighlightView } from './highlight-steps'

export function TutorialGuide({ language, automatic, daily, onAutomatic, onReplay }: Readonly<{
  language: Language
  automatic: boolean
  daily: boolean
  onAutomatic: (enabled: boolean) => void
  onReplay: (view: HighlightView) => void
}>) {
  const t = (bn: string, hi: string, en: string) => inLanguage(language, bn, hi, en)
  const modes = t('স্বয়ংক্রিয় টিউটোরিয়াল', 'अपने-आप ट्यूटोरियल', 'Automatic tutorials')
  const available = moduleTours.filter(view => daily || view !== 'daily')
  const guides = ['workspace', ...available] as const
  return <div className="orbis-guide-settings">
    <section className="orbis-guide-card" aria-labelledby="orbis-auto-title">
      <div className="orbis-guide-row">
        <div><h2 id="orbis-auto-title">{modes}</h2><p id="orbis-auto-hint">{t('প্রথমবার মডিউল খুললে গাইড চালু হবে। বন্ধ রাখলেও নিচ থেকে আবার চালাতে পারবেন।', 'पहली बार मॉड्यूल खोलने पर गाइड चलेगी। बंद होने पर भी नीचे से चला सकते हैं।', 'Start a guide the first time you open a module. You can still replay guides when this is off.')}</p></div>
        <label className="orbis-guide-switch">
          <span aria-hidden="true">{automatic ? t('চালু', 'चालू', 'On') : t('বন্ধ', 'बंद', 'Off')}</span>
          <input type="checkbox" role="switch" aria-labelledby="orbis-auto-title" aria-describedby="orbis-auto-hint" checked={automatic} onChange={event => onAutomatic(event.target.checked)}/>
        </label>
      </div>
    </section>
    <section className="orbis-guide-card" aria-labelledby="orbis-replay-title">
      <h2 id="orbis-replay-title">{t('গাইড আবার দেখুন', 'गाइड फिर देखें', 'Replay a guide')}</h2>
      <ul>{guides.map(view => <li key={view}><button type="button" onClick={() => onReplay(view)}>
        {guideTitles[view][language]}<span aria-hidden="true">›</span>
      </button></li>)}</ul>
    </section>
  </div>
}
