import { useRef, useState, type ReactNode } from 'react'
import { ChevronRight, House, LogOut, Menu } from 'lucide-react'
import type { Language } from '../i18n'
import { inLanguage } from '../localize'
import { releaseVersion } from '../settings-routes'
import { R3MenuItem } from '../daily-ledger/DailyLedgerR3Chrome'
import { shellText } from '../daily-ledger/shell-copy'
import { ShellDialog } from '../module-shell/ModuleShell'

export function CustomerR3Menu({ language, settings, onHome, onHelp, onLogout }: Readonly<{
  language: Language
  settings: ReactNode
  onHome: () => void
  onHelp: () => void
  onLogout: () => void
}>) {
  const [layer, setLayer] = useState<'menu'|'settings'|null>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const t = (bn: string, hi: string, en: string) => inLanguage(language, bn, hi, en)
  const close = () => {
    setLayer(null)
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }))
  }
  function navigate(action: () => void) {
    close()
    action()
  }
  const menuTitle = t('মেনু', 'मेनू', 'Menu')
  const settingsTitle = shellText(language, 'settings')
  return <div className="module-shell dl-r3 customer-r3-menu-host" lang={language}>
    <button ref={trigger} className="customer-r3-menu-trigger" type="button" aria-haspopup="dialog"
      aria-label={shellText(language, 'menu')} onClick={() => setLayer('menu')}><Menu aria-hidden="true"/></button>
    {layer && <ShellDialog key={layer} title={layer === 'menu' ? menuTitle : settingsTitle} close={close}
      closeLabel={shellText(language, 'close')}>
      {layer === 'menu' ? <div className="dl-r3-menu">
        <button className="dl-r3-menurow" type="button" onClick={() => navigate(onHome)}>
          <House aria-hidden="true"/><span>{t('মূল হোম', 'मुख्य होम', 'Main home')}</span><ChevronRight aria-hidden="true"/>
        </button>
        <R3MenuItem target="settings" name={settingsTitle} run={() => setLayer('settings')}/>
        <R3MenuItem target="help" name={t('সহায়তা ও টিউটোরিয়াল', 'सहायता और ट्यूटोरियल', 'Help & Tutorials')} run={() => navigate(onHelp)}/>
      </div> : <>
        {settings}
        <p className="customer-r3-version">{t('ভার্সন', 'वर्ज़न', 'Version')}: {releaseVersion()}</p>
        <button className="dl-r3-menurow" type="button" onClick={() => navigate(onLogout)}>
          <LogOut aria-hidden="true"/><span>{t('লগআউট', 'लॉग आउट', 'Log out')}</span><ChevronRight aria-hidden="true"/>
        </button>
      </>}
    </ShellDialog>}
  </div>
}
