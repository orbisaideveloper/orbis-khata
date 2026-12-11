import type { connectBackupDrive } from '../sync/drive-backup'
import { recoveryKeyBytes, type AccountRecovery } from '../sync/account-recovery'
import { inspectFinancialBackup } from '../sync/financial-backup'
import { nativeDailyDriveWorkflow } from './daily-drive-workflow'

type FinancialDrive = Awaited<ReturnType<typeof connectBackupDrive>>
type FinancialRuntime = Pick<typeof import('./runtime'), 'exportNativeFinancialBackup' | 'previewNativeFinancialBackup'>

export async function backUpArchiveSet(options: Readonly<{
  actor: string
  record: AccountRecovery
  drive: FinancialDrive
  runtime: FinancialRuntime
  previous?: Uint8Array<ArrayBuffer>
  includeDaily: boolean
  silent: boolean
  available: () => boolean
}>) {
  const { actor, record, drive, runtime, previous, includeDaily, silent, available } = options
  const guard = () => { if (!available()) throw new Error('BACKUP_INTERRUPTED') }
  guard()
  const key = recoveryKeyBytes(record.key)
  const archive = await runtime.exportNativeFinancialBackup(key, actor)
  guard()
  // AES-GCM uses a fresh nonce for every export. Compare authenticated payloads,
  // so a retry can reuse a verified financial archive after Daily Ledger failed.
  const unchanged = includeDaily && previous &&
    JSON.stringify(await inspectFinancialBackup(previous, actor, key)) ===
      JSON.stringify(await inspectFinancialBackup(archive, actor, key))
  guard()
  if (!unchanged) await drive.upload(archive)
  guard()
  if (includeDaily) {
    try {
      await nativeDailyDriveWorkflow(actor, available, record).backup(silent, () => {})
    } catch (error) {
      throw new Error('BACKUP_DAILY_INCOMPLETE', { cause: error })
    }
  }
  guard()
}
