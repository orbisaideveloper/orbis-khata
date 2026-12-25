import { recoverBusinessIntent } from './business-intent'
import { browserBusinessIntents } from './browser-business-intents'
import type { LedgerShellLinks } from './shell-navigation'
import { useMemo } from 'react'
import type { Language } from '../i18n'
import { requestOnlineDailyLedger } from '../accounting/api'
import DailyLedger from './DailyLedger'
import { DailyLedgerShell } from './DailyLedgerShell'
import { webLedgerStore } from './web-store'

export default function WebDailyLedger({ owner, language, shell }: Readonly<{ owner: string; language: Language; shell?: LedgerShellLinks }>) {
  const store = useMemo(() => Object.assign(
    webLedgerStore(<T,>(input: unknown) => requestOnlineDailyLedger<T>(owner, input), true, true),
    { businessIntents: recoverBusinessIntent(browserBusinessIntents(owner)) },
  ), [owner])
  return <DailyLedger key={owner} store={store} householdCardOwner={owner} language={language} shell={shell} shellView={DailyLedgerShell} web />
}
