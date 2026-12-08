import type { LedgerShellLinks } from './shell-navigation'
import { useMemo } from 'react'
import type { Language } from '../i18n'
import { requestOnlineDailyLedger } from '../accounting/api'
import DailyLedger from './DailyLedger'
import { DailyLedgerShell } from './DailyLedgerShell'
import { webLedgerStore } from './web-store'

export default function WebDailyLedger({ owner, language, shell }: Readonly<{ owner: string; language: Language; shell?: LedgerShellLinks }>) {
  const store = useMemo(() => webLedgerStore(<T,>(input: unknown) => requestOnlineDailyLedger<T>(owner, input)), [owner])
  return <DailyLedger store={store} language={language} shell={shell} shellView={DailyLedgerShell} web />
}
