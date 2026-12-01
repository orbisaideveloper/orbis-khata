import type { SqlitePort } from '../local-db/sqlite-repository'
import { applyCategoryChange, type CategoryChange, type CategoryRecord } from './category-master'
import { validId } from './journal'

type CategoryRow = Omit<CategoryRecord, 'retired'> & { retired: 0 | 1 }

export const categoryMasterSchema = `CREATE TABLE IF NOT EXISTS daily_category_master_v1 (
  owner TEXT NOT NULL, id TEXT NOT NULL, parentId TEXT, name TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0), retired INTEGER NOT NULL CHECK (retired IN (0, 1)),
  PRIMARY KEY (owner, id), FOREIGN KEY (owner, parentId) REFERENCES daily_category_master_v1(owner, id)
)`

/** Sidecar association preserves the legacy v1 money command and its digest unchanged. */
export const categoryAssignmentSchema = `CREATE TABLE IF NOT EXISTS daily_category_assignment_v1 (
  owner TEXT NOT NULL, operationId TEXT NOT NULL, categoryId TEXT NOT NULL,
  PRIMARY KEY(owner, operationId),
  FOREIGN KEY(owner, operationId) REFERENCES personal_ledger_journal_v1(owner,operation),
  FOREIGN KEY(owner, categoryId) REFERENCES daily_category_master_v1(owner,id)
)`

export async function openNativeCategoryMaster(db: SqlitePort, owner: string, guard: () => void) {
  if (!validId(owner)) throw new Error('DAILY_SCOPE_INVALID')
  await db.transaction(async () => {
    guard()
    await db.run(categoryMasterSchema)
    guard()
  })

  async function list() {
    guard()
    const rows = await db.all<CategoryRow>(`SELECT id, parentId, name, revision, retired
      FROM daily_category_master_v1 WHERE owner = ? ORDER BY id`, [owner])
    guard()
    return rows.map(row => ({ ...row, retired: row.retired === 1 }))
  }

  return {
    list,
    save(change: CategoryChange) {
      return db.transaction(async () => {
        const record = applyCategoryChange(await list(), change)
        const result = await db.run(`INSERT INTO daily_category_master_v1 (owner, id, parentId, name, revision, retired)
          VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(owner, id) DO UPDATE SET
          name = excluded.name, revision = excluded.revision, retired = excluded.retired
          WHERE daily_category_master_v1.revision = ?`,
        [owner, record.id, record.parentId, record.name, record.revision, Number(record.retired), change.expectedRevision])
        if (result.changes !== 1) throw new Error('DAILY_CATEGORY_CONFLICT')
        guard()
        return record
      })
    },
  }
}
