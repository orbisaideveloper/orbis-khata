import { requestDriveRecovery } from '../accounting/api'
import { authClient } from '../auth/client'
import { connectDailyLedgerBackupDrive } from '../sync/drive-backup'
import { isAccountRecovery, type AccountRecovery } from '../sync/account-recovery'
import { createDailyLedgerDriveWorkflow } from '../daily-ledger/drive-workflow'

const native = () => import('./runtime')

export function nativeDailyDriveWorkflow(owner: string, available: () => boolean, expected?: AccountRecovery, silentDrive = false) {
  return createDailyLedgerDriveWorkflow({
    async authorize(confirmCredential) {
      const session = await authClient?.auth.getSession()
      if (session?.error || session?.data.session?.user.id !== owner) throw new Error('BACKUP_NEEDS_SIGN_IN')
      return (await native()).authorizeNativeDailyLedgerRecovery(owner, confirmCredential)
    },
    async recovery() {
      const recovery = await requestDriveRecovery(owner)
      if (expected && (!isAccountRecovery(recovery) || recovery.email.toLowerCase() !== expected.email.toLowerCase() || recovery.key !== expected.key)) {
        throw new Error('KHATA_RECOVERY_LINK_CONFLICT')
      }
      return recovery
    },
    connect: (email, silent) => connectDailyLedgerBackupDrive(owner, email, silent || silentDrive),
    exportArchive: async key => (await native()).exportNativeDailyLedgerBackup(owner, key),
    verifyArchive: async (archive, key) => (await native()).verifyNativeDailyLedgerBackup(owner, archive, key),
    previewRestore: async (archive, key) => (await native()).previewNativeDailyLedgerRestore(owner, archive, key),
    restoreArchive: async (archive, key, guard) => (await native()).restoreNativeDailyLedgerBackup(owner, archive, key, guard),
  }, available)
}
