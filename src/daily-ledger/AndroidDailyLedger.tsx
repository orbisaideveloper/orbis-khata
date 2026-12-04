import { useMemo, useState } from 'react'
import type { Language } from '../i18n'
import { readNativeCategoryMaster, saveNativeCategoryMaster, readNativeCategoryAssignments, saveNativeCategorizedLedger, readNativeDailyLedger, saveNativeDailyLedger, saveNativePartyCorrection, saveNativePersonOpening } from '../native-local/runtime'
import AndroidLedgerDrive from './AndroidLedgerDrive'
import AndroidLedgerLocalBackup from './AndroidLedgerLocalBackup'
import { dailyLedgerEnabled } from './availability'
import DailyLedger from './DailyLedger'
import { label } from './copy'
import { shareCancelled, shareFile } from '../native/share-file'
import { monthlyReport } from './monthly-report'
import type { LedgerStore } from './ledger-store'

export default function AndroidDailyLedger({ owner, language }: Readonly<{ owner: string; language: Language }>) {
  const [revision, setRevision] = useState(0)
  const backup = dailyLedgerEnabled() && import.meta.env.VITE_KHATA_DAILY_LEDGER_DRIVE === 'staging'
  const store = useMemo<LedgerStore>(() => ({
    atomicPersonOpening: true,
    atomicTransactionCorrection: true,
    categoryAssignments: () => readNativeCategoryAssignments(owner),
    saveCategorized: (command, categoryId) => saveNativeCategorizedLedger(owner, command, categoryId),
    categoryMaster: { list: () => readNativeCategoryMaster(owner),
      save: change => saveNativeCategoryMaster(owner, change) },
    savePartyCorrection: input => saveNativePartyCorrection(owner, input),
    savePersonOpening: input => saveNativePersonOpening(owner, input),
    list: () => readNativeDailyLedger(owner),
    save: command => saveNativeDailyLedger(owner, command),
  }), [owner])
  return <>
    <AndroidLedgerLocalBackup key={'local-backup:' + owner} owner={owner} language={language} onRestored={() => setRevision(value => value + 1)} />
    {backup && <AndroidLedgerDrive key={owner} owner={owner} language={language} onRestored={() => setRevision(value => value + 1)} />}
    <DailyLedger key={owner + ':' + revision} store={store} language={language} separateBackup={backup}
      shareMonthlyReport={async (entries, day) => {
        try { await shareFile(monthlyReport(entries, day), label(language, 'monthlyReport')) }
        catch (error) { if (!shareCancelled(error)) throw error }
      }} />
  </>
}
