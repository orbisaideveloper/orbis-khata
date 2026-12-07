import type { DriveBackupVersion } from '../sync/drive-backup'

export type HistoryRow = Readonly<{ source: 'financial' | 'daily'; file: DriveBackupVersion }>
export function unifiedBackupHistory(financial: readonly DriveBackupVersion[], daily: readonly DriveBackupVersion[]): HistoryRow[] {
  const rows = new Map<string, HistoryRow>()
  const add = (source: HistoryRow['source'], entries: readonly DriveBackupVersion[]) => {
    for (const file of entries) {
      if (/^[\w-]+$/u.test(file.id) && Number.isFinite(Date.parse(file.createdTime))) {
        const key=source+':'+file.id
        if (!rows.has(key)) rows.set(key, {source,file})
      }
    }
  }
  add('financial', financial)
  add('daily', daily)
  // Timestamps sort versions; they cannot prove that two independently stored versions belong to one verified backup.
  return [...rows.values()].sort((left,right) =>
    Date.parse(right.file.createdTime)-Date.parse(left.file.createdTime) ||
    left.source.localeCompare(right.source) || left.file.id.localeCompare(right.file.id))
}
