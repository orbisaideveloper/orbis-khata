import { recoverBusinessIntent } from './business-intent'
import type { LedgerShellLinks } from './shell-navigation'
import { useMemo } from 'react'
import type { Language } from '../i18n'
import {
  clearNativeBusinessIntent, readNativeBusinessIntent, readNativeCategoryAssignments,
  readNativeCategoryMaster, readNativeDailyLedger, saveNativeCategorizedLedger,
  removeNativeHouseholdCategory, saveNativeCategoryMaster, saveNativeDailyLedger, saveNativePartyCorrection,
  saveNativePersonOpening, stageNativeBusinessIntent,
} from '../native-local/runtime'
import { dailyLedgerEnabled } from './availability'
import DailyLedger from './DailyLedger'
import { DailyLedgerShell } from './DailyLedgerShell'
import { label } from './copy'
import { shareCancelled, shareFile } from '../native/share-file'
import { monthlyReport } from './monthly-report'
import type { LedgerStore } from './ledger-store'

export default function AndroidDailyLedger({ owner, language, shell }: Readonly<{ owner: string; language: Language; shell?: LedgerShellLinks }>) {
  const backup = dailyLedgerEnabled()
  const store = useMemo<LedgerStore>(() => ({
    atomicPersonOpening: true,
    atomicTransactionCorrection: true,
    atomicBillCorrection: true,
    categoryAssignments: () => readNativeCategoryAssignments(owner),
    saveCategorized: (command, categoryId) => saveNativeCategorizedLedger(owner, command, categoryId),
    businessAccounts: true,
    businessMasterLifecycle: true,
    businessIntents: recoverBusinessIntent({
      read: () => readNativeBusinessIntent(owner),
      stage: input => stageNativeBusinessIntent(owner, input),
      clear: id => clearNativeBusinessIntent(owner, id),
    }),
    categoryMaster: { list: () => readNativeCategoryMaster(owner),
      save: change => saveNativeCategoryMaster(owner, change) },
    removeHouseholdCategory: input => removeNativeHouseholdCategory(owner,input),
    savePartyCorrection: input => saveNativePartyCorrection(owner, input),
    savePersonOpening: input => saveNativePersonOpening(owner, input),
    list: () => readNativeDailyLedger(owner),
    save: command => saveNativeDailyLedger(owner, command),
  }), [owner])
  return <DailyLedger key={owner} store={store} householdCardOwner={owner} language={language} shell={shell} shellView={DailyLedgerShell} separateBackup={backup}
      shareMonthlyReport={async (entries, day) => {
        try { await shareFile(monthlyReport(entries, day), label(language, 'monthlyReport')) }
        catch (error) { if (!shareCancelled(error)) throw error }
      }} />
}
