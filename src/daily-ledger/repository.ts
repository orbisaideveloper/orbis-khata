import { assertHouseholdRemovalWrite, householdAssignments, householdRemovalCategoryId, prepareHouseholdRemoval,
  removalMarkers, replayHouseholdRemoval, type HouseholdRemovalRequest } from './household-removal'
import { validateBusinessIntent, type BusinessIntent, type BusinessIntents } from './business-intent'
import { assertBusinessReferences } from './business-accounts'
import { applyPartyCorrection, partyCorrectionCommands, type PartyCorrection } from './party-correction'
import { categoryAssignmentSchema, categoryMasterSchema } from './native-category-master'
import { householdCategoryRoot, type CategoryAssignment, type CategoryRecord } from './category-master'
import { personOpeningCommands, type PersonOpening } from './person-opening'
import { today } from '../accounting/model'
import type { SqlitePort } from '../local-db/sqlite-repository'
import type { NativeRecordCodec } from '../offline-integration/native-transactional-sync-store'
import { exportDailyLedgerArchive, openDailyLedgerArchive, sha256, type BackupRow } from './backup'
import { needsHouseholdHistory, postHousehold } from './household'
import { envelope, isBusinessCommand, normalize, post, validId, type Command, type Entry } from './journal'

type Row = { operation: string; sealed_hex: string }
type CategoryRow = Omit<CategoryRecord, 'retired'> & { retired: 0 | 1 }
type SnapshotRow = Row & { day: string; reverses: string | null; digest: string | null; outbox_hex: string }
const journal = `CREATE TABLE IF NOT EXISTS personal_ledger_journal_v1 (
  owner TEXT NOT NULL, operation TEXT NOT NULL, day TEXT NOT NULL, reverses TEXT, sealed BLOB NOT NULL,
  PRIMARY KEY(owner,operation), UNIQUE(owner,reverses),
  FOREIGN KEY(owner,reverses) REFERENCES personal_ledger_journal_v1(owner,operation)
)`
const businessIntentSchema = `CREATE TABLE IF NOT EXISTS daily_business_intent_v1 (
  owner TEXT PRIMARY KEY NOT NULL, operation TEXT NOT NULL, sealed BLOB NOT NULL
)`
const outbox = `CREATE TABLE IF NOT EXISTS personal_ledger_outbox_v1 (
  owner TEXT NOT NULL, operation TEXT NOT NULL, digest TEXT NOT NULL, sealed BLOB NOT NULL,
  PRIMARY KEY(owner,operation), FOREIGN KEY(owner,operation) REFERENCES personal_ledger_journal_v1(owner,operation)
)`
const removalIndex = `CREATE TABLE IF NOT EXISTS daily_household_removal_index_v1 (
  owner TEXT NOT NULL, operation TEXT NOT NULL, PRIMARY KEY(owner,operation),
  FOREIGN KEY(owner,operation) REFERENCES personal_ledger_journal_v1(owner,operation)
)`
function sameCategory(left: CategoryRecord, right: CategoryRecord) {
  return Object.keys(left).length === Object.keys(right).length &&
    left.id === right.id && left.parentId === right.parentId && left.name === right.name &&
    left.revision === right.revision && left.retired === right.retired
}
function decode(hex: string) {
  if (!/^(?:[0-9a-f]{2})+$/iu.test(hex)) throw new Error('DAILY_RECORD_DAMAGED')
  return Uint8Array.from(hex.match(/../gu) ?? [], pair => Number.parseInt(pair, 16))
}
export async function openDailyLedger(db: SqlitePort, codec: NativeRecordCodec, owner: string, guard: () => void) {
  if (!validId(owner)) throw new Error('DAILY_SCOPE_INVALID')
  const aad = (kind: 'entry' | 'outbox', id: string) => `orbis:personal-ledger:v1:${owner}:${kind}:${id}`
  await db.transaction(async () => {
    guard()
    await db.run(journal)
    await db.run(outbox)
    await db.run(removalIndex)
    await db.run(businessIntentSchema)
    await db.run(categoryMasterSchema)
    await db.run(categoryAssignmentSchema)
    guard()
  })
  const read = async ({ operation, sealed_hex }: Row): Promise<Entry> =>
    JSON.parse(await codec.unseal(decode(sealed_hex), aad('entry', operation))) as Entry
  const find = (id: string) => db.get<Row>(`SELECT operation,hex(sealed) AS sealed_hex
    FROM personal_ledger_journal_v1 WHERE owner=? AND operation=?`, [owner, id])
  async function list() {
    guard()
    const rows = await db.all<Row>(`SELECT operation,hex(sealed) AS sealed_hex FROM personal_ledger_journal_v1
      WHERE owner=? ORDER BY day DESC,rowid DESC`, [owner])
    const entries: Entry[] = []
    await rows.reduce(async (previous, row) => {
      await previous
      guard()
      entries.push(await read(row))
    }, Promise.resolve())
    guard()
    return entries
  }
  async function existingRemovalMarkers() {
    const rows=await db.all<Row>(`SELECT j.operation,hex(j.sealed) AS sealed_hex
      FROM daily_household_removal_index_v1 r JOIN personal_ledger_journal_v1 j
      ON j.owner=r.owner AND j.operation=r.operation WHERE r.owner=?`,[owner])
    const records=await Promise.all(rows.map(read))
    guard()
    const markers=removalMarkers(records)
    if (markers.length!==rows.length) throw new Error('DAILY_RECORD_DAMAGED')
    return markers
  }
  async function readCategoryRows(): Promise<CategoryRecord[]> {
    guard()
    const rows = await db.all<CategoryRow>(`SELECT id, parentId, name, revision, retired
      FROM daily_category_master_v1 WHERE owner = ? ORDER BY id`, [owner])
    guard()
    return rows.map(row => ({ ...row, retired: row.retired === 1 }))
  }

  async function readCategoryAssignments(): Promise<readonly CategoryAssignment[]> {
    guard()
    const rows = await db.all<CategoryAssignment>(`SELECT operationId,categoryId
      FROM daily_category_assignment_v1 WHERE owner=? ORDER BY operationId`, [owner])
    guard()
    return rows
  }

  async function readBackupRows(): Promise<BackupRow[]> {
    guard()
    const rows = await db.all<SnapshotRow>(`SELECT j.operation,j.day,j.reverses,hex(j.sealed) AS sealed_hex,
      o.digest,hex(o.sealed) AS outbox_hex FROM personal_ledger_journal_v1 AS j
      LEFT JOIN personal_ledger_outbox_v1 AS o ON (o.owner=j.owner AND o.operation=j.operation)
      WHERE j.owner=? ORDER BY j.rowid`, [owner])
    const pending = await db.get<{ total: number }>(
      'SELECT count(*) AS total FROM personal_ledger_outbox_v1 WHERE owner=?', [owner],
    )
    if (pending?.total !== rows.length) throw new Error('DAILY_BACKUP_JOURNAL_OUTBOX_MISMATCH')
    const result: BackupRow[] = []
    await rows.reduce(async (previous, row) => {
      await previous
      guard()
      if (!row.digest) throw new Error('DAILY_BACKUP_JOURNAL_OUTBOX_MISMATCH')
      const entry = await read(row)
      const { command } = entry
      const reverses = command.kind === 'reversal' ? command.originalId : null
      if (command.id !== row.operation || command.date !== row.day || reverses !== row.reverses) {
        throw new Error('DAILY_RECORD_DAMAGED')
      }
      const wire = await codec.unseal(decode(row.outbox_hex), aad('outbox', row.operation))
      result.push({ entry, wire, digest: row.digest })
    }, Promise.resolve())
    guard()
    return result
  }

  async function write({ entry, wire, digest }: BackupRow) {
    const { command } = entry
    const reverses = command.kind === 'reversal' ? command.originalId : null
    const sealed = await codec.seal(JSON.stringify(entry), aad('entry', command.id))
    const pending = await codec.seal(wire, aad('outbox', command.id))
    guard()
    const inserted = await db.run(`INSERT INTO personal_ledger_journal_v1(owner,operation,day,reverses,sealed)
      VALUES(?,?,?,?,?)`, [owner, command.id, command.date, reverses, sealed])
    const queued = await db.run(`INSERT INTO personal_ledger_outbox_v1(owner,operation,digest,sealed)
      VALUES(?,?,?,?)`, [owner, command.id, digest, pending])
    if (inserted.changes !== 1 || queued.changes !== 1) throw new Error('DAILY_SAVE_NOT_DURABLE')
    if (command.kind==='householdRemoval') {
      const indexed=await db.run('INSERT INTO daily_household_removal_index_v1(owner,operation) VALUES(?,?)',[owner,command.id])
      if(indexed.changes!==1) throw new Error('DAILY_SAVE_NOT_DURABLE')
    }
    guard()
  }

  async function inspectBackup(archive: Uint8Array<ArrayBuffer>, key: Uint8Array<ArrayBuffer>) {
    guard()
    const validated = await openDailyLedgerArchive(owner, archive, key)
    guard()
    return validated
  }

  function commonHistory(rows: readonly BackupRow[], current: readonly BackupRow[]) {
    const common = Math.min(rows.length, current.length)
    // Commit order matters for same-day revisions. Divergent histories require review.
    for (let i = 0; i < common; i++) {
      if (JSON.stringify(rows[i]) !== JSON.stringify(current[i])) throw new Error('DAILY_BACKUP_HISTORY_CONFLICT')
    }
    return common
  }

  function categoryRestorePlan(source: readonly CategoryRecord[], destination: readonly CategoryRecord[]) {
    // Existing names/revisions are never overwritten by importing a divergent archive.
    for (const current of destination) {
      const fromArchive = source.find(item => item.id === current.id)
      if (fromArchive && !sameCategory(fromArchive, current)) {
        throw new Error('DAILY_BACKUP_CATEGORY_CONFLICT')
      }
    }
    return source.filter(row => !destination.some(existing => existing.id === row.id))
  }

  function categoryLinkRestorePlan(source: readonly CategoryAssignment[], destination: readonly CategoryAssignment[]) {
    for (const current of destination) {
      const fromArchive = source.find(link => link.operationId === current.operationId)
      if (fromArchive && fromArchive.categoryId !== current.categoryId) {
        throw new Error('DAILY_BACKUP_CATEGORY_CONFLICT')
      }
    }
    return source.filter(link => !destination.some(row => row.operationId === link.operationId))
  }

  async function saveLocked(command: Command, atomicCorrection = false, householdAssignment?:string) {
    guard()
    const prior = await db.get<{ digest: string }>('SELECT digest FROM personal_ledger_outbox_v1 WHERE owner=? AND operation=?', [owner, command.id])
    if (prior) {
      const row = await find(command.id)
      if (!row) throw new Error('DAILY_RECORD_DAMAGED')
      const result = await read(row)
      const replay = JSON.stringify(envelope(owner, command, result.postings.length))
      if (prior.digest !== await sha256(replay)) throw new Error('DAILY_RETRY_CONFLICT')
      guard()
      return result
    }
    assertHouseholdRemovalWrite(command,await existingRemovalMarkers(),householdAssignment)
    const reverses = command.kind === 'reversal' ? command.originalId : null
    const originalRow = reverses ? await find(reverses) : undefined
    const original = originalRow ? await read(originalRow) : undefined
    const checked = needsHouseholdHistory(command) || (original && needsHouseholdHistory(original.command))
    const history = checked || isBusinessCommand(command) ? await list() : []
    if (isBusinessCommand(command) && command.date > today()) throw new Error('DAILY_DATE_INVALID')
    assertBusinessReferences(command, history, atomicCorrection)
    const entry = checked ? postHousehold(command, history, today(), original) : post(command, original)
    const wire = JSON.stringify(envelope(owner, command, entry.postings.length))
    await write({ entry, wire, digest: await sha256(wire) })
    return entry
  }

  async function saveCategorizedLocked(command: Command, categoryId: string) {
    if ((command.kind !== 'income' && command.kind !== 'expense') || !validId(categoryId)) {
      throw new Error('DAILY_CATEGORY_REFERENCE_INVALID')
    }
    const existing = await find(command.id)
    const assignment = await db.get<{ categoryId: string }>(`SELECT categoryId
      FROM daily_category_assignment_v1 WHERE owner=? AND operationId=?`, [owner, command.id])
    if (existing) {
      if (assignment?.categoryId !== categoryId) throw new Error('DAILY_CATEGORY_REFERENCE_CONFLICT')
      return saveLocked(command)
    }
    const category = await db.get<CategoryRow>(`SELECT id,parentId,name,revision,retired
      FROM daily_category_master_v1 WHERE owner=? AND id=?`, [owner, categoryId])
    const preservedRetired = category?.retired && command.correctionOf && await db.get<{ id: string }>(
      'SELECT categoryId AS id FROM daily_category_assignment_v1 WHERE owner=? AND operationId=? AND categoryId=?',
      [owner, command.correctionOf, categoryId])
    if (!category || (category.retired && !preservedRetired) || command.categoryLabel !== category.name) {
      throw new Error('DAILY_CATEGORY_REFERENCE_INVALID')
    }
    const entry = await saveLocked(command,false,category.parentId===householdCategoryRoot ? categoryId : undefined)
    const tagged = await db.run(`INSERT INTO daily_category_assignment_v1(owner,operationId,categoryId)
      VALUES (?,?,?)`, [owner, command.id, categoryId])
    if (tagged.changes !== 1) throw new Error('DAILY_CATEGORY_REFERENCE_NOT_DURABLE')
    guard()
    return entry
  }

  const intentAad = (id: string) => `orbis:daily-ledger:business-intent:v1:${owner}:${id}`
  const businessIntents: BusinessIntents = {
    async read() {
      guard()
      const row = await db.get<Row>('SELECT operation,hex(sealed) AS sealed_hex FROM daily_business_intent_v1 WHERE owner=?', [owner])
      if (!row) { guard(); return undefined }
      const intent = validateBusinessIntent(JSON.parse(await codec.unseal(decode(row.sealed_hex), intentAad(row.operation))) as BusinessIntent)
      guard()
      if (intent.command.id !== row.operation) throw new Error('DAILY_BUSINESS_INTENT_INVALID')
      return intent
    },
    async stage(input) {
      const intent = validateBusinessIntent(input)
      const id = intent.command.id
      const sealed = await codec.seal(JSON.stringify(intent), intentAad(id))
      return db.transaction(async () => {
        guard()
        const result = await db.run('INSERT INTO daily_business_intent_v1(owner,operation,sealed) VALUES(?,?,?) ON CONFLICT(owner) DO NOTHING', [owner, id, sealed])
        guard()
        return result.changes === 1
      })
    },
    async clear(id) {
      await db.transaction(async () => {
        guard()
        await db.run('DELETE FROM daily_business_intent_v1 WHERE owner=? AND operation=?', [owner, id])
        guard()
      })
    },
  }
  return {
    businessIntents,
    list,
    listCategoryAssignments: readCategoryAssignments,
    saveCategorized(input: Command, categoryId: string) {
      guard()
      return db.transaction(() => saveCategorizedLocked(normalize(input), categoryId))
    },
    async exportBackup(key: Uint8Array<ArrayBuffer>) {
      const snapshot = await db.transaction(async () => ({ rows: await readBackupRows(),
        categories: await readCategoryRows(), assignments: await readCategoryAssignments() }))
      const archive = await exportDailyLedgerArchive(owner, snapshot.rows, key, snapshot.categories, snapshot.assignments)
      guard()
      return archive
    },
    async verifyBackup(archive: Uint8Array<ArrayBuffer>, key: Uint8Array<ArrayBuffer>) {
      return (await inspectBackup(archive, key)).manifest
    },
    async previewRestore(archive: Uint8Array<ArrayBuffer>, key: Uint8Array<ArrayBuffer>) {
      const { manifest, rows, categories, assignments } = await inspectBackup(archive, key)
      return db.transaction(async () => {
        const current = await readBackupRows()
        const common = commonHistory(rows, current)
        const existing = await readCategoryRows()
        const matched = categoryRestorePlan(categories, existing)
        const existingLinks = await readCategoryAssignments()
        const neededLinks = categoryLinkRestorePlan(assignments, existingLinks)
        return { manifest, toRestore: rows.length - common, newerLocalRows: current.length - common,
          toRestoreCategories: matched.length, newerLocalCategories: existing.filter(row =>
            !categories.some(candidate => candidate.id === row.id)).length,
          toRestoreCategoryLinks: neededLinks.length, newerLocalCategoryLinks: existingLinks.filter(link =>
            !assignments.some(candidate => candidate.operationId === link.operationId)).length }

      })
    },
    async restoreBackup(archive: Uint8Array<ArrayBuffer>, key: Uint8Array<ArrayBuffer>) {
      const { rows, categories, assignments } = await inspectBackup(archive, key)
      return db.transaction(async () => {
        const current = await readBackupRows()
        const common = commonHistory(rows, current)
        const append = rows.slice(common)
        const categoryAdds = categoryRestorePlan(categories, await readCategoryRows())
        const linkAdds = categoryLinkRestorePlan(assignments, await readCategoryAssignments())
        await append.reduce(async (previous, row) => {
          await previous
          await write(row)
        }, Promise.resolve())
        categoryAdds.sort((a, b) => Number(a.parentId !== null) - Number(b.parentId !== null))
        await categoryAdds.reduce(async (previous, record) => {
            await previous
            const written = await db.run(`INSERT INTO daily_category_master_v1
              (owner,id,parentId,name,revision,retired) VALUES (?,?,?,?,?,?)`,
            [owner, record.id, record.parentId, record.name, record.revision, Number(record.retired)])
            if (written.changes !== 1) throw new Error('DAILY_BACKUP_CATEGORY_NOT_DURABLE')
          }, Promise.resolve())
        await linkAdds.reduce(async (previous, link) => {
          await previous
          const tagged = await db.run(`INSERT INTO daily_category_assignment_v1(owner,operationId,categoryId)
            VALUES (?,?,?)`, [owner, link.operationId, link.categoryId])
          if (tagged.changes !== 1) throw new Error('DAILY_BACKUP_CATEGORY_NOT_DURABLE')
        }, Promise.resolve())
        if (linkAdds.length) {
          const after = await readCategoryAssignments()
          if (linkAdds.some(link => !after.some(row => row.operationId === link.operationId &&
            row.categoryId === link.categoryId))) throw new Error('DAILY_BACKUP_CATEGORY_NOT_DURABLE')
        }
        if (categoryAdds.length) {
          const after = await readCategoryRows()
          if (categoryAdds.some(record => !after.some(row => sameCategory(row, record)))) {
            throw new Error('DAILY_BACKUP_CATEGORY_NOT_DURABLE')
          }
        }
        // Read the destination before commit to verify authenticated storage and unchanged prefixes.
        if (append.length && JSON.stringify(await readBackupRows()) !== JSON.stringify(rows)) {
          throw new Error('DAILY_BACKUP_RESTORE_NOT_DURABLE')
        }
        return { inserted: append.length, alreadyPresent: common }
      })
    },
    save(input: Command) {
      guard()
      if(input.kind==='householdRemoval') throw new Error('DAILY_CATEGORY_REMOVAL_INVALID')
      return db.transaction(() => saveLocked(normalize(input)))
    },
    removeHouseholdCategory(request:HouseholdRemovalRequest) {
      guard()
      return db.transaction(async()=>{
        const existing=await find(request.id)
        if(existing) {
          const entry=await read(existing)
          if (entry.command.kind!=='householdRemoval') throw new Error('DAILY_ID_CONFLICT')
          await replayHouseholdRemoval(entry.command,request)
          guard()
          return entry
        }
        const categories=await readCategoryRows()
        const custom=householdRemovalCategoryId(request.key)
        if(custom && !categories.some(category=>category.id===custom && category.parentId===householdCategoryRoot))
          throw new Error('DAILY_CATEGORY_REMOVAL_INVALID')
        const assignments=householdAssignments(await readCategoryAssignments(),categories)
        const command=await prepareHouseholdRemoval(await list(),assignments,request,today())
        return saveLocked(command)
      })
    },
    savePartyCorrection(input: PartyCorrection) {
      guard()
      const pair = partyCorrectionCommands(input)
      return db.transaction(() => applyPartyCorrection(pair, async id => {
        const row = await find(id)
        return row ? read(row) : undefined
      }, command => input.categoryId && command.kind !== 'reversal'
        ? saveCategorizedLocked(command, input.categoryId) : saveLocked(command, true)))
    },
    savePersonOpening(input: PersonOpening) {
      guard()
      const [person, due] = personOpeningCommands(input)
      return db.transaction(async () => {
        const existingPerson = await find(person.id)
        const existingDue = await find(due.id)
        if (Boolean(existingPerson) !== Boolean(existingDue)) throw new Error('DAILY_RETRY_CONFLICT')
        const entry = await saveLocked(person)
        await saveLocked(due)
        return entry
      })
    },
  }
}
