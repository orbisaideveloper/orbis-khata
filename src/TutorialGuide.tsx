import type { Language } from './i18n'
import { inLanguage } from './localize'
import { guideTitles, moduleTours, type HighlightView } from './highlight-steps'

export function TutorialGuide({ language, enabled, daily, onEnabled, onReplay }: Readonly<{
  language: Language
  enabled: boolean
  daily: boolean
  onEnabled: (enabled: boolean) => void
  onReplay: (view: HighlightView) => void
}>) {
  const t = (bn: string, hi: string, en: string) => inLanguage(language, bn, hi, en)
  const modes = t('টিউটোরিয়াল', 'ट्यूटोरियल', 'Tutorials')
  const available = moduleTours.filter(view => daily || view !== 'daily')
  const guides = ['workspace', ...available] as const
  return <div className="orbis-guide-settings">
    <section className="orbis-guide-card" aria-labelledby="orbis-auto-title">
      <div className="orbis-guide-row">
        <div><h2 id="orbis-auto-title">{modes}</h2><p id="orbis-auto-hint">{t('চালু করলে নিচ থেকে গাইড বেছে নিতে পারবেন। কোনো গাইড নিজে থেকে চালু হবে না।', 'चालू करके नीचे से गाइड चुनें। कोई भी गाइड अपने-आप नहीं खुलेगी।', 'Turn on to choose a guide below. No guide starts automatically.')}</p></div>
        <label className="orbis-guide-switch">
          <span aria-hidden="true">{enabled ? t('চালু', 'चालू', 'On') : t('বন্ধ', 'बंद', 'Off')}</span>
          <input type="checkbox" role="switch" aria-labelledby="orbis-auto-title" aria-describedby="orbis-auto-hint" checked={enabled} onChange={event => onEnabled(event.target.checked)}/>
        </label>
      </div>
    </section>
    <section className="orbis-guide-card" aria-labelledby="orbis-replay-title">
      <h2 id="orbis-replay-title">{t('গাইড আবার দেখুন', 'गाइड फिर देखें', 'Replay a guide')}</h2>
      <ul>{guides.map(view => <li key={view}><button type="button" disabled={!enabled} onClick={() => onReplay(view)}>
        {guideTitles[view][language]}<span aria-hidden="true">›</span>
      </button></li>)}</ul>
    </section>
  </div>
}
