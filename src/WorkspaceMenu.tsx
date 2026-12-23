import {lazy,Suspense,useEffect,useRef,type ReactNode} from 'react';
import {inLanguage} from './localize';
import { booksLabels, type BooksPage } from './books-navigation';
import type { Language } from './i18n';
import { releaseVersion, settingsIcon, settingsLabel, settingsViews, type SettingsView } from './settings-routes';

const QualityCentre = import.meta.env.VITE_KHATA_QA_CENTRE === 'true'
    ? lazy(() => import('./quality-centre/QualityCentreEntry'))
    : null;

const copy = {
    bn: { menu: 'আরও বিকল্প', profile: 'অ্যাকাউন্ট ও প্রোফাইল', tutorial: 'টিউটোরিয়াল', logout: 'লগআউট' },
    en: { menu: 'More options', profile: 'Account & profile', tutorial: 'Tutorial', logout: 'Log out' },
    hi: { menu: 'अन्य विकल्प', profile: 'अकाउंट और प्रोफ़ाइल', tutorial: 'ट्यूटोरियल', logout: 'लॉग आउट' },
};
export function WorkspaceMenu({ language, tutorial = false, onTutorial, onProfile, onLogout, signedIn, onBooks, demo = false, enhanced = false, settings, actions, production = false, onMainHome, onAppearance, appMenu = false, moduleMenu = false, onSettings }: Readonly<{
    appMenu?:boolean;
    onSettings?: (page: SettingsView) => void;
    moduleMenu?:boolean;
    onMainHome?:()=>void;
    onAppearance?:()=>void;
    production?:boolean;
    settings?:ReactNode;
    actions?:ReactNode;
    language: Language;
    tutorial?: boolean;
    onTutorial?: (enabled: boolean) => void;
    demo?: boolean;
    enhanced?: boolean;
    onBooks?: (page: BooksPage) => void;
    onProfile: () => void;
    onLogout: () => void;
    signedIn: boolean;
}>) {
    const t = copy[language],menu=useRef<HTMLDetailsElement>(null);
    useEffect(()=>{
        const outside=(event:PointerEvent)=>{const details=menu.current;if(details?.open&&event.target instanceof Node&&!details.contains(event.target)){details.removeAttribute('open');}};
        const escape=(event:KeyboardEvent)=>{const details=menu.current;if(event.key==='Escape'&&details?.open){details.removeAttribute('open');details.querySelector('summary')?.focus();}};
        document.addEventListener('pointerdown',outside,true);document.addEventListener('keydown',escape);
        return()=>{document.removeEventListener('pointerdown',outside,true);document.removeEventListener('keydown',escape);};
    },[]);
    let menuClass = 'workspace-menu';
    if (appMenu) menuClass += ' workspace-app-menu';
    else if (moduleMenu) menuClass += ' workspace-module-menu';
    return <details className={menuClass} ref={menu}>
    <summary aria-label={t.menu}>{<span className="workspace-menu-lines" aria-hidden="true"/>}</summary>
    <div className="workspace-menu-panel">
      {signedIn && appMenu && onSettings && <>
        {settingsViews.map(page => <button type="button" key={page} onClick={() => { if (menu.current) { menu.current.open = false; } onSettings(page); }}>
          <span aria-hidden="true">{settingsIcon(page)}</span>{settingsLabel(page, language)}
        </button>)}
        {QualityCentre && <Suspense fallback={null}><QualityCentre language={language} /></Suspense>}
        <button type="button" onClick={() => { if (menu.current) { menu.current.open = false; } onLogout(); }}><span aria-hidden="true">↪</span>{t.logout}</button>
        <small className="workspace-version">{inLanguage(language,'ভার্সন','वर्ज़न','Version')}: {releaseVersion()}</small>
      </>}
      {!appMenu && <>
      {signedIn&&onMainHome&&<button type="button" onClick={event=>{event.currentTarget.closest('details')?.removeAttribute('open');onMainHome();}}>{inLanguage(language,'মূল হোম','मुख्य होम','Main home')}</button>}
      {signedIn&&onAppearance&&<button type="button" onClick={event=>{event.currentTarget.closest('details')?.removeAttribute('open');onAppearance();}}>{inLanguage(language,'ডিজাইন','डिज़ाइन','Appearance')}</button>}
      {signedIn && onBooks && ([...((demo || enhanced) ? ['home' as const] : []), 'ledger', 'all-ledgers', 'parties', 'items', ...((demo || enhanced) ? ['bills' as const] : []), 'expenses', 'reports', ...(production?['production' as const]:[]), 'company', 'settings', 'themes'] as const).map(page => <button type="button" key={page} onClick={event => { event.currentTarget.closest('details')?.removeAttribute('open'); onBooks(page); }}>{booksLabels[language][page]}</button>)}
      {signedIn&&onBooks&&(demo||enhanced)&&<button type="button" onClick={event=>{event.currentTarget.closest('details')?.removeAttribute('open');onBooks('stock');}}>{inLanguage(language,'স্টক ট্রান্সফার','स्टॉक ट्रांसफर','Stock transfer')}</button>}
      {signedIn && onSettings && <button type="button" onClick={event => {
        event.currentTarget.closest('details')?.removeAttribute('open');
        onSettings('help');
      }}>{settingsLabel('help', language)}</button>}
      {signedIn && !moduleMenu && <button type="button" onClick={event => { event.currentTarget.closest('details')?.removeAttribute('open'); onProfile(); }}>{t.profile}</button>}
      {actions}
      {settings&&<details className="workspace-settings"><summary>{inLanguage(language,'সেটিংস','सेटिंग्स','Settings')}</summary><div>{settings}</div></details>}
      {!moduleMenu && <small className="workspace-version">{inLanguage(language,'ভার্সন','वर्ज़न','Version')}: {releaseVersion()}</small>}
      {demo && onTutorial && <label className="tutorial-menu-row"><span>{t.tutorial}</span><input type="checkbox" checked={tutorial} onChange={event => onTutorial(event.target.checked)}/><span className="tutorial-check" aria-hidden="true">{tutorial ? '✓' : ''}</span></label>}
      {!demo && !moduleMenu && <button type="button" onClick={onLogout}>{t.logout}</button>}
      </>}
    </div>
  </details>;
}
