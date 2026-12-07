import { useStatementRelay } from './customer-view/relay/foreground';
import { LotteryResults } from './lottery-results/LotteryResults';
import { inLanguage } from './localize';
import { OrbisLogo } from './brand/OrbisLogo';
import { PrivacyLinks } from './privacy/PrivacyLinks';
import { WorkspaceGreeting } from './WorkspaceGreeting';
import { WorkspaceCards } from './WorkspaceCards';
import './design.css';
import {shareCopy} from './customer-view/copy';
import {Themes} from './theme';
import {ModulePicker,type ModuleTarget} from './ModulePicker';
import {lazy,Suspense,useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
const CustomerView=lazy(()=>import('./customer-view/CustomerView'));
const LotteryPage=lazy(()=>import('./lottery/LotteryPage'));
const WebDailyLedger=lazy(()=>import('./daily-ledger/WebDailyLedger'));
const DailyLedger=lazy(()=>import('./daily-ledger/AndroidDailyLedger'));
import { dailyLedgerEnabled, dailyLedgerWebEntry } from './daily-ledger/availability';
import { label as dailyLabel } from './daily-ledger/copy';
import {selectNumeric} from './select-numeric';
import {useTheme} from './use-theme';
import {readLocation,saveLocation,clearLocation} from './workspace-location';
import { BooksBottomNav } from './BooksBottomNav';
import { BookServicesContext, liveBookServices } from './books-services';
const DemoWorkspace = lazy(() => import('./demo/DemoWorkspace').then(module => ({ default: module.DemoWorkspace })));
import './demo/design.css';
import { BooksNavigation, requestBooksBack, useBooksTrail, type BooksPage } from './books-navigation';
import { languageOptions, readSavedLanguage, saveLanguage, translations } from './i18n';
import type { Language, TextKey } from './i18n';
import './App.css';
import './responsive-shell.css';
import './profile/account-settings.css';
import './appearance.css';
import { useFontPreference } from './font-preference';
import { PwaStatus } from './PwaStatus';
import { WorkspaceMenu } from './WorkspaceMenu';
import { isSettingsView, releaseVersion, settingsLabel, type SettingsView } from './settings-routes';
const AndroidLedgerLocalBackup = lazy(() => import('./daily-ledger/AndroidLedgerLocalBackup'));
const onLedgerRestored = () => window.dispatchEvent(new Event('khata-refresh'));
import { isGuideView, TutorialGuide } from './TutorialGuide';
import { HighlightTour } from './HighlightTour';
import { isHighlightView, isModuleTour, type HighlightView } from './highlight-steps';
import { TutorialContext, readTutorial, saveTutorial } from './tutorial';
import { authClient } from './auth/client';
import { useAccount } from './auth/useAccount';
import { androidLocalFirst } from './native-local/route';
import { useNativeCompanySync } from './native-local/company-sync';
import { CompanySyncPreview } from './native-local/CompanySyncPreview';
import { useForegroundDriveAutoBackup } from './native-local/auto-drive-backup';
import { DriveBackupPanel } from './native-local/DriveBackupPanel';
import { SecuritySettings } from './auth/SecuritySettings';
import { AccountForm } from './auth/AccountForm';
import { accountCopy } from './auth/copy';
import { CompanyGate } from './auth/CompanyGate';
import { CommonAccountProfile } from './profile/CommonAccountProfile';
import { resolveKhataView, type View } from './navigation-policy';
// Central customer login is required. The data gateway enforces authorization.
const guestUiEnabled = import.meta.env.DEV && !authClient && import.meta.env.VITE_KHATA_GUEST_UI === 'true';
const languagePresentation: Record<Language, {
    title: string;
    pickerLabel: string;
}> = {
    bn: { title: 'ORBIS খাতাবই', pickerLabel: 'ভাষা নির্বাচন' },
    en: { title: 'ORBIS Khata Boi', pickerLabel: 'Choose language' },
    hi: { title: 'ORBIS खाताबही', pickerLabel: 'भाषा चुनें' },
};
function mainClass(view: View, signedIn: boolean) { if(view==='results'){return 'phone results-shell';}if(view==='lottery'){return 'phone lottery-shell';}return view === 'khata' && signedIn ? 'phone kh-app' : 'phone'; }
function LotteryScene({view,owner,language,onSelect,controls}:Readonly<{view:View;owner:string|null;language:Language;onSelect:(module:ModuleTarget)=>void;controls:ReactNode}>){if(view!=='lottery'||!owner){return null;}return <Suspense fallback={<p>{accountCopy[language].network}</p>}><LotteryPage owner={owner} language={language} onSelect={onSelect} controls={controls}/></Suspense>;}
const nativeLoginCopy = {
    bn: { signInLabel: 'অনলাইনে আবার লগইন করুন', localError: 'Android লগইন অথবা Offline Storage খোলা যায়নি। নিচের Error Code দেখুন।' },
    hi: { signInLabel: 'ऑनलाइन फिर लॉग इन करें', localError: 'Android लॉगिन या ऑफ़लाइन स्टोरेज नहीं खुला। नीचे त्रुटि कोड देखें।' },
    en: { signInLabel: 'Sign in again online', localError: 'Android sign-in or offline storage did not open. See the error code below.' },
};
function accountStateScreen(account: ReturnType<typeof useAccount>, language: Language, shellClass: string) {
    if (account.loading) {
        return <main className={shellClass}><PwaStatus language={language}/><output>{accountCopy[language].network}</output></main>;
    }
    if (account.unavailable) {
        // Offline storage errors must never be disguised as ordinary network errors.
        const native = androidLocalFirst();
        const { signInLabel, localError } = nativeLoginCopy[language];
        return <main className={shellClass}><PwaStatus language={language}/>
          <p role='alert'>{native ? localError : accountCopy[language].error}</p>
          {native && account.diagnosticCode && <output data-testid='native-auth-diagnostic'>Error code: {account.diagnosticCode}</output>}
          <button type='button' onClick={() => window.location.reload()}>{accountCopy[language].retry}</button>
          {native && <button type='button' onClick={account.tryOnlineLogin}>{signInLabel}</button>}
        </main>;
    }
    if (account.recovery) {
        return <main className='phone'><AccountForm key='recovery' language={language} recovery onRecovered={() => account.setRecovery(false)}/></main>;
    }
    if (androidLocalFirst() && account.manualLogin) {
        // Do not clear the stored account hint or encrypted database to retry login.
        return <main className='phone'><AccountForm key='manual-android-login' language={language} onRecovered={() => account.setRecovery(false)}/></main>;
    }
    return null;
}
function useNativeBack(view: View, signedIn: boolean, booksPage: BooksPage, backBooks: () => void) {
    const enabled = view === 'khata' && signedIn;
    useEffect(() => {
        const onNativeBack = (event: Event) => {
            const menu = document.querySelector<HTMLDetailsElement>('.workspace-menu[open], .module-picker[open]');
            if (menu) {
                menu.open = false;
                event.preventDefault();
            } else if (enabled && (booksPage !== 'home' || requestBooksBack())) {
                if (booksPage !== 'home') backBooks();
                event.preventDefault();
            }
        };
        window.addEventListener('orbis-native-back', onNativeBack);
        return () => window.removeEventListener('orbis-native-back', onNativeBack);
    }, [enabled, booksPage, backBooks]);
}

function useAccountView(account: ReturnType<typeof useAccount>) {
    const sessionId = account.session?.user.id ?? null;
    const [view, setView] = useState<View>(() => authClient && account.session ? readLocation(account.session.user.id).view : 'welcome');
    const [knownSession, setKnownSession] = useState(sessionId);
    if (authClient && !account.loading && sessionId !== knownSession) {
        setKnownSession(sessionId);
        setView(sessionId ? readLocation(sessionId).view : 'welcome');
    }
    return { sessionId, view, setView };
}

function canOpenDailyLedgerWeb(account: ReturnType<typeof useAccount>) {
    // The Central session controls the entry page. The data gateway owns financial authorization.
    return !account.loading && !account.unavailable && !account.recovery &&
      dailyLedgerWebEntry(account.session?.user.id ?? null);
}

function DailyLedgerContent({ owner, web, language }: Readonly<{ owner: string; web: boolean; language: Language }>) {
    return <Suspense fallback={<output>{accountCopy[language].network}</output>}>
      {web ? <WebDailyLedger key={owner} owner={owner} language={language}/>
        : <DailyLedger key={owner} owner={owner} language={language}/>}
    </Suspense>;
}

function DailyLedgerScene({ owner, web, language, onBack, settings }: Readonly<{
    owner: string; web: boolean; language: Language; onBack: () => void; settings: ReactNode;
}>) {
    useEffect(() => {
      const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
      if (!meta) return;
      const previous = meta.content;
      meta.content = '#ffffff';
      return () => { meta.content = previous; };
    }, []);
    return <section className="scene light-scene active daily-scene">
      <header className="bar daily-header">
        <button type="button" className="back" onClick={() => {
          const menu = document.querySelector('.daily-header .workspace-menu[open]');
          if (menu) menu.removeAttribute('open');
          else if (window.dispatchEvent(new Event('orbis-daily-back', { cancelable: true }))) onBack();
        }} aria-label={dailyLabel(language, 'back')}>←</button>
        <div className="daily-wordmark"><span>ORBIS</span> {dailyLabel(language, 'title')}</div>
        <details className="workspace-menu workspace-module-menu">
          <summary aria-label={dailyLabel(language, 'dailyNavigation')}><span className="daily-menu-flag" aria-hidden="true"/></summary>
          <div className="workspace-menu-panel">
            {([['home', 'homeTab'], ['budget', 'budgetTab'], ['bills', 'billsTab'], ['people', 'peopleTab'],
              ['reports', 'reportsTab'], ['history', 'allHistory']] as const).map(([page, key]) =>
              <button key={page} type="button" onClick={event => {
                event.currentTarget.closest('details')?.removeAttribute('open');
                window.dispatchEvent(new CustomEvent('orbis-daily-navigate', { detail: page }));
              }}>{dailyLabel(language, key)}</button>)}
            {settings}
          </div>
        </details>
        <button type="button" className="daily-module-trigger" onClick={onBack}>{inLanguage(language, 'মডিউল', 'मॉड्यूल', 'Modules')}</button>
      </header>
      <DailyLedgerContent owner={owner} web={web} language={language}/>
    </section>;
}

function useAppBackgroundServices(sessionId: string | null, signedIn: boolean) {
    const syncConflict = useNativeCompanySync(androidLocalFirst() ? sessionId : null);
    useStatementRelay(signedIn ? sessionId : null);
    useForegroundDriveAutoBackup(androidLocalFirst() && signedIn ? sessionId : null);
    return syncConflict;
}

const firstModuleKey = 'orbis-khata-first-module-guide-v1';
function firstModuleGuideUsed() {
    try { return localStorage.getItem(firstModuleKey) === 'started'; }
    catch { return false; }
}

// The login scene renders what App has already authorized; it owns no routing or session state.
function renderLoginScene({ language, tutorial, account, navigate, bar }: Readonly<{
    language: Language;
    tutorial: boolean;
    account: Pick<ReturnType<typeof useAccount>, 'recoveryLinkFailed' | 'setRecovery'>;
    navigate: (view: View) => void;
    bar: ReactNode;
}>) {
    const t = (key: TextKey) => translations[language][key];
    return (<section className="scene light-scene active login-scene" aria-label={t('loginTag')}>
      {bar}
      <div className="login-title"><div className="login-mark"><OrbisLogo withWordmark /></div><h1>{t('back')}</h1>{tutorial && <p className="subtitle">{authClient ? accountCopy[language].persistent : t('authInfo')}</p>}</div>
      {authClient ? <AccountForm language={language} recoveryLinkFailed={account.recoveryLinkFailed} onRecovered={() => account.setRecovery(false)}/> : (<div className="form">
        <label className="field"><span>{t('email')}</span><span className="input"><span aria-hidden="true">✉</span><input autoComplete="off" disabled placeholder={t('pending')}/></span></label>
        <label className="field"><span>{t('pass')}</span><span className="input"><span aria-hidden="true">⌑</span><input type="password" autoComplete="off" disabled placeholder={t('noPass')}/></span></label>
        <div className="options"><span>{t('remember')}</span><span>{t('recover')}</span></div>
        <button type="button" className="disabled" disabled>{t('loginOff')}</button>
        <div className="divider">{t('or')}</div>
        {guestUiEnabled && <button type="button" className="gradient" onClick={() => navigate('workspace')}>{t('skip')}</button>}
        {tutorial && <div className="note" role="note">{t('authGuard')}</div>}
      </div>)}
      <div className="login-footer">{authClient ? '' : t('signup')}</div><PrivacyLinks language={language}/>
    </section>);
}

function App() {
    // Remember only owner-scoped UI location; financial data stays service-owned.
    const account = useAccount();
    const theme=useTheme();
    const {page:booksPage,open:openBooks,back:backBooks,home:homeBooks}=useBooksTrail();
    const [production,setProduction]=useState(false);
    const fontPreference = useFontPreference();
    const [guideView, setGuideView] = useState<Parameters<typeof TutorialGuide>[0]['view']>('workspace');
    const [guideReplay, setGuideReplay] = useState<{ view: HighlightView; owner: string | null } | null>(null);
    const [firstModuleUsed, setFirstModuleUsed] = useState(firstModuleGuideUsed);
    const mainHome = () => navigate('workspace');
    const openSettings = (page: SettingsView) => {
        if (page === 'help') setGuideView(isGuideView(view) ? view : 'workspace');
        navigate(page);
    };
    const showAppearance = () => openSettings('appearance');
    const [tutorial, setTutorial] = useState(readTutorial);
    const [switchLogin,setSwitchLogin]=useState(false);
    const { sessionId, view:accountView, setView } = useAccountView(account);
    const view=switchLogin&&!sessionId?'login':accountView;
    const [languagePreference, setLanguagePreference] = useState(readSavedLanguage);
    const language = languagePreference ?? 'bn';
    const promptForLanguage = view === 'welcome' && !languagePreference;
    useEffect(() => {
        window.scrollTo?.({ top: 0, left: 0, behavior: 'instant' });
    }, [view, booksPage]);
    const signedIn = Boolean(account.session);
    const dailyWebEntry = canOpenDailyLedgerWeb(account);
    const dailyEntry = dailyLedgerEnabled() || dailyWebEntry;
    const syncConflict = useAppBackgroundServices(sessionId, signedIn);
    const [logoutError, setLogoutError] = useState(false);
    const [switchPending,setSwitchPending]=useState(false);
    const guestEntered = useRef(false);
    const t = (key: TextKey) => translations[language][key];
    const menuLanguage = () => <label className="module-language"><span>{languagePresentation[language].pickerLabel}</span>{languagePicker(true)}</label>;
    const setHints = (enabled: boolean) => { setTutorial(enabled); saveTutorial(enabled); };
    const menu = () => <WorkspaceMenu settings={view!=='workspace' ? menuLanguage() : undefined} appMenu={view==='workspace'} moduleMenu={view==='khata'} onMainHome={view==='workspace' ? undefined : mainHome} onAppearance={showAppearance} onSettings={openSettings} enhanced production={view==='khata'&&production} language={language} signedIn={signedIn} onBooks={view==='khata' ? openBooks : undefined} tutorial={tutorial} onTutorial={setHints} onProfile={() => openSettings('profile')} onLogout={() => { void logout(); }}/>;
    const renderBar = (backView: View, ariaKey: TextKey, pillKey: TextKey) => {
        const back = <button type="button" className="back" onClick={() => navigate(backView)} aria-label={t(ariaKey)}>←</button>;
        return <header className="bar">{back}<span className="pill">{t(pillKey)}</span>{signedIn ? menu() : languagePicker(true)}</header>;
    };
    const renderBrand = (subKey: TextKey) => (<div className="brand"><span className="orb"><OrbisLogo /></span><span>ORBIS<small>{t(subKey)}</small></span></div>);
    useEffect(() => {
        document.documentElement.lang = language;
        document.title = languagePresentation[language].title;
    }, [language]);
    useEffect(() => {
        window.history.replaceState({ khataView: view }, '');
        function onBack(event: PopStateEvent) {
            const target = (event.state as {
                khataView?: View;
            } | null)?.khataView;
            setGuideReplay(null);
            // Browser history uses the same access policy as button navigation.
            setSwitchLogin(false);
            setView(resolveKhataView(target, signedIn, guestUiEnabled, guestEntered.current, dailyEntry));
        }
        window.addEventListener('popstate', onBack);
        return () => window.removeEventListener('popstate', onBack);
    }, [setView, signedIn, view, dailyEntry]);
    useNativeBack(view, signedIn, booksPage, backBooks);
    useEffect(()=>{if(signedIn&&!account.loading&&(view==='khata'||view==='lottery'||view==='customer'||view==='results'||view==='workspace'))saveLocation(sessionId??undefined,{view});},[signedIn,account.loading,view,sessionId]);
    async function logout() {
        setGuideReplay(null);
        setSwitchLogin(false);
        if (!authClient) {
            backToWelcome();
            return false;
        }
        try {
            clearLocation(sessionId);window.dispatchEvent(new Event('khata-refresh'));
            const { error } = await authClient.auth.signOut({ scope: 'local' });
            setLogoutError(Boolean(error));
            return !error;
        }
        catch {
            setLogoutError(true);
            return false;
        }
    }
    async function switchAccount(){
        if(switchPending)return;
        setSwitchPending(true);
        try {
            if(!await logout())return;
            if(androidLocalFirst())(await import('./native-local/runtime')).lockNativeOfflineIdentity();
            window.history.replaceState({ khataView:'login' },'');
            setSwitchLogin(true);
        } catch { setLogoutError(true); }
        finally { setSwitchPending(false); }
    }
    function navigate(next: View, replayGuide = false) {
        setSwitchLogin(false);
        const enteringGuest = next === 'workspace' && view === 'login';
        const target = resolveKhataView(next, signedIn, guestUiEnabled, guestEntered.current || enteringGuest, dailyEntry);
        if (target === 'workspace' && view === 'login') {
            guestEntered.current = true;
        }
        const autoGuide = signedIn && view === 'workspace' && !firstModuleUsed && isModuleTour(target);
        if (autoGuide) {
            setFirstModuleUsed(true);
            try { localStorage.setItem(firstModuleKey, 'started'); } catch { /* Keep one-time behavior for this session. */ }
        }
        setGuideReplay((replayGuide || autoGuide) && isHighlightView(target) ? { view: target, owner: sessionId } : null);
        window.history.pushState({ khataView: target }, '');
        setView(target);
        document.scrollingElement?.scroll?.({ top: 0 });
    }
    function backToWelcome() {
        setSwitchLogin(false);
        guestEntered.current = false;
        // Explicit exit clears the current UI navigation trail, not any sensitive data.
        window.history.replaceState({ khataView: 'welcome' }, '');
        setView('welcome');
        document.scrollingElement?.scroll?.({ top: 0 });
    }
    function languagePicker(light = false) {
        return (<select className={`lang${light ? ' light' : ''}`} aria-label={languagePresentation[language].pickerLabel}
        aria-describedby={promptForLanguage ? 'welcome-language-hint' : undefined}
        data-tour-highlight={promptForLanguage ? '' : undefined} value={promptForLanguage ? '' : language}
        onChange={event => {
            const selected = languageOptions.find(option => option.code === event.target.value);
            if (!selected) return;
            setLanguagePreference(selected.code);
            saveLanguage(selected.code);
        }}>
        {promptForLanguage && <option value="" disabled>বাংলা / हिन्दी / English</option>}
        {languageOptions.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
      </select>);
    }
    const navigation = useMemo(() => ({ page: booksPage, open: openBooks }), [booksPage, openBooks]);
    const shellClass = mainClass(view, signedIn);
    const accountScreen = accountStateScreen(account, language, shellClass);
    if (accountScreen) {
        return accountScreen;
    }
    return (<BooksNavigation.Provider value={navigation}><TutorialContext.Provider value={tutorial}><main className={shellClass} data-theme={theme} data-font={fontPreference} data-view={view} data-android-local={androidLocalFirst() || undefined} onFocusCapture={selectNumeric} onClickCapture={selectNumeric}><PwaStatus language={language}/>
      {syncConflict && <output className="books-hint sync-conflict">{syncConflict} · {inLanguage(language, 'ফোনে আলাদা পরিবর্তন আছে। সিঙ্ক থেমেছে।', 'फ़ोन पर अलग बदलाव हैं। सिंक रुका है।', 'Local changes detected. Sync paused.')}</output>}
      {logoutError && <p role="alert">{accountCopy[language].error}</p>}
      {signedIn && isHighlightView(view) && <HighlightTour
        key={`${sessionId}:${view}`} view={view} language={language} replay={guideReplay?.view === view && guideReplay.owner === sessionId}/>}
      {view === 'welcome' && (<section className="scene welcome active" aria-label={t('h1a')}>
          <header className="top">
            {renderBrand('brand')}
            <div className="welcome-language">
              {languagePicker()}
              {promptForLanguage && <p id="welcome-language-hint" className="welcome-language-hint">
                <span lang="bn">ভাষা বাছুন</span><span lang="hi">भाषा चुनें</span><span lang="en">Choose your language</span>
              </p>}
            </div>
          </header>
          <div className="headline">
            <span className="eyebrow">{t('tag')}</span>
            <h1><span>{t('h1a')}</span><br /><span>{t('h1b')}</span><br /><span style={{ color: 'white' }}>{t('h1c')}</span></h1>
            <p>{t('intro')}</p>
          </div>
          <div className="art">
            <div className="paper">
              <div className="cap">{t('paper')}</div>
              <div className="balance">—</div>
              <div className="muted">{t('noFigures')}</div>
              <div className="empty-bars" aria-hidden="true"><i /><i /><i /><i /><i /></div>
              <div className="lower"><span>{t('in')}</span><span>{t('out')}</span></div>
            </div>
            <span className="bubble one">{t('one')}</span><span className="bubble two">{t('mods')}</span>
          </div>
          <div className="actions">
            <button type="button" className="primary" onClick={() => navigate('login')}>{t('start')}</button>
            <button type="button" className="secondary" onClick={() => navigate('login')}>{t('existing')}</button>
            <p className="welcome-foot">{t('foot')}</p><PrivacyLinks language={language}/>
          </div>
        </section>)}

      {view === 'login' && renderLoginScene({ language, tutorial, account, navigate, bar: renderBar('welcome', 'exit', 'loginTag') })}

      {view === 'workspace' && (signedIn || guestUiEnabled) && (<section className="scene light-scene active workspace-scene" aria-label={t('choose')}>
          <header className="bar workspace-header"><div className="workspace-header-menu">{signedIn && menu()}</div>{renderBrand('workBrand')}{languagePicker(true)}</header>
          <div className="workspace-title"><p className="orbis-account-id">{account.session?.user.user_metadata?.orbis_display_id}</p><span className="eyebrow l">{t('workBadge')}</span><WorkspaceGreeting key={sessionId??'guest'} userId={sessionId} language={language}/><p className="subtitle">{t('choose')}</p></div>
          <div className="welcome-panel"><strong>{t('panel')}</strong>{tutorial && <p>{t('panelDesc')}</p>}</div>
          <WorkspaceCards key={sessionId ?? 'guest'} owner={sessionId} language={language} onOpen={navigate} dailyWebEntry={dailyWebEntry}/>
          {!signedIn && <button type="button" className="exit" onClick={backToWelcome}>{t('exit')}</button>}

        </section>)}

      {view === 'results' && signedIn && <LotteryResults language={language} onBack={mainHome} onSelect={navigate} menuControl={menu()}/>}
      <LotteryScene view={view} owner={sessionId} language={language} onSelect={navigate} controls={<WorkspaceMenu moduleMenu onMainHome={mainHome} onAppearance={showAppearance} settings={menuLanguage()} actions={<><button type="button" onClick={()=>navigate('customer')}>{shareCopy(language,'title')}</button>{(['tds','payments'] as const).map(section=><button type="button" key={section} onClick={event=>{event.currentTarget.closest('.workspace-menu')?.removeAttribute('open');window.dispatchEvent(new CustomEvent('lottery-settings',{detail:section}));}}>{section==='tds'?'TDS':{bn:'পেমেন্টের মাধ্যম',en:'Payment methods',hi:'भुगतान के तरीके'}[language]}</button>)}</>} language={language} signedIn={signedIn} tutorial={tutorial} onTutorial={enabled=>{setTutorial(enabled);saveTutorial(enabled);}} onProfile={()=>openSettings('profile')} onLogout={()=>void logout()}/>}/>
      {view==='customer'&&signedIn&&<Suspense fallback={<p>{accountCopy[language].network}</p>}><CustomerView key={sessionId} actor={sessionId ?? undefined} language={language} onSelect={navigate} onBack={mainHome} onBooks={()=>navigate('lottery')} menuControl={menu()}/></Suspense>}
      {view === 'daily' && sessionId && dailyEntry && <DailyLedgerScene
        owner={sessionId} web={dailyWebEntry} language={language} onBack={mainHome} settings={menuLanguage()}/>}

      {signedIn && sessionId && isSettingsView(view) && <section className="scene light-scene active profile-page settings-page" aria-labelledby="settings-title">
        <header className="settings-header">
          <button type="button" className="back" aria-label={inLanguage(language, 'ফিরুন', 'वापस', 'Back')} onClick={() => window.history.back()}>←</button>
          <h1 id="settings-title">{settingsLabel(view, language)}</h1>
        </header>
        {view === 'profile' && <div className="account-settings">
          <CommonAccountProfile key={sessionId} userId={sessionId} displayId={account.session?.user.user_metadata?.orbis_display_id} language={language}/>
        </div>}
        {view === 'security' && <SecuritySettings key={sessionId} actor={sessionId} language={language}/>}
        {view === 'switch-account' && <div>
          <p>{inLanguage(language, 'অন্য Gmail দিয়ে ঢুকলে তার আলাদা ORBIS ID ও হিসাব খুলবে। এই হিসাব তার সঙ্গে মিশবে না।', 'दूसरे Gmail से उसका अलग ORBIS ID और हिसाब खुलेगा। दोनों के रिकॉर्ड नहीं मिलेंगे।', 'Sign in with another Gmail to open its separate ORBIS ID and books. Your accounts stay separate.')}</p>
          <button type="button" disabled={switchPending} onClick={() => void switchAccount()}>{inLanguage(language, 'অন্য অ্যাকাউন্টে ঢুকুন', 'दूसरे अकाउंट में साइन इन करें', 'Sign in to another account')}</button>
        </div>}
        {view === 'synchronization' && <>
          <p>{inLanguage(language, 'Unified Sync v2 বন্ধ আছে।', 'Unified Sync v2 बंद है।', 'Unified Sync v2 is off.')}</p>
          {androidLocalFirst() && <CompanySyncPreview key={sessionId} actor={sessionId} language={language}/>}
        </>}
        {view === 'drive-backup' && (androidLocalFirst() ? <>
          <DriveBackupPanel key={sessionId} actor={sessionId} language={language} onDailyRestored={onLedgerRestored}/>
          <details className="settings-backup-advanced">
            <summary>{inLanguage(language, 'দৈনিক হিসাবের লোকাল ফাইল থেকে রিকভারি', 'दैनिक हिसाब की स्थानीय फ़ाइल से रिकवरी', 'Daily Ledger local file recovery')}</summary>
            <Suspense fallback={null}><AndroidLedgerLocalBackup key={sessionId} owner={sessionId} language={language} onRestored={onLedgerRestored}/></Suspense>
          </details>
        </> : <p>{inLanguage(language, 'এনক্রিপ্টেড Drive ব্যাকআপ Android অ্যাপে পাওয়া যায়।', 'एन्क्रिप्टेड Drive बैकअप Android ऐप में उपलब्ध है।', 'Encrypted Drive backup is available in the Android app.')}</p>)}
        {view === 'appearance' && <Themes language={language}/>}
        {view === 'about' && <div className="account-settings">
          <p>ORBIS Khata Boi · {releaseVersion()}</p>
          <PrivacyLinks language={language} detailed/>
        </div>}
        {view === 'help' && <>
          <label><input type="checkbox" checked={tutorial} onChange={event => setHints(event.target.checked)}/>
            {inLanguage(language, 'ব্যবহারের নির্দেশনা দেখান', 'इस्तेमाल के संकेत दिखाएँ', 'Show tutorial hints')}
          </label>
          <TutorialGuide key={guideView} language={language} view={guideView}/>
          <button type="button" onClick={() => {
            const target = isHighlightView(guideView) ? guideView : 'workspace';
            navigate(target, true);
          }}>{inLanguage(language, 'হাইলাইট গাইড চালু করুন', 'हाइलाइट गाइड शुरू करें', 'Start highlight guide')}</button>
        </>}
      </section>}

      {view === 'khata' && (signedIn || guestUiEnabled) && (<section className="scene light-scene active" aria-label={t('khata')}>
          {signedIn ? <header className="kh-app-header"><div className="kh-header-menu">{menu()}</div><button className="kh-brand" type="button" aria-label={language==='bn'?'হোম':'Home'} onClick={homeBooks}><span className="kh-logo"><OrbisLogo /></span><span><small>ORBIS</small><strong>{t('khata')}</strong></span></button><div className="kh-header-actions"><button type="button" className="kh-profile-button" onClick={homeBooks} aria-label={{bn:'ফিরুন',hi:'वापस',en:'Back'}[language]}>←</button></div></header> : renderBar('workspace', 'choose', 'khata')}
          
          {signedIn && <BooksBottomNav language={language} page={booksPage} onOpen={openBooks}/>}
          {!signedIn && <div className="khata-title"><div className="bar"><span className="eyebrow l">{t('dashboard')}</span><span className="period">{t('month')}</span></div><h1>{t('khata')}</h1><p>{t('khataHead')}</p></div>}
          <CompanyGate key={account.session?.user.id ?? 'guest'} userId={account.session?.user.id} language={language} workspace={<div className="kh-workspace"><BookServicesContext.Provider value={liveBookServices}><Suspense fallback={<output>{accountCopy[language].network}</output>}><DemoWorkspace onProductionChange={setProduction} userId={account.session?.user.id} language={language} moduleControl={<ModulePicker language={language} active="khata" onSelect={navigate}/>}/></Suspense></BookServicesContext.Provider></div>}>
          <div className="metrics">
            {(['moneyIn', 'moneyOut', 'receive', 'pay'] as const).map((key) => <div className="metric" key={key}><span className="metric-label">{t(key)}</span><strong>—</strong><small>{t('emptyValue')}</small></div>)}
          </div>
          <div className="empty"><div className="big" aria-hidden="true">📒</div><h2>{t('emptyTitle')}</h2><p>{t('emptyDesc')}</p><span className="next">{t('next')}</span></div>
          <div className="actions-row">{(['sale', 'purchase', 'receipt', 'payment'] as const).map((key) => <button type="button" className="action-chip" disabled key={key}>{t(key)}</button>)}</div>
          {tutorial && <p className="screen-foot">{t('noFake')}</p>}
          </CompanyGate>
        </section>)}
    </main></TutorialContext.Provider></BooksNavigation.Provider>);
}
export default App;
