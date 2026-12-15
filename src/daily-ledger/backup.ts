import { assertHouseholdRemovalWrite, householdAssignments, householdRemovalPlan, removalMarkers } from './household-removal'
import { assertBusinessReferences } from './business-accounts'
import { type CategoryAssignment, type CategoryRecord } from './category-master'
import { financialBackupCodec } from '../sync/financial-backup'
import { needsHouseholdHistory, postHousehold } from './household'
import { matchDailyLedgerManifest } from './integration-contracts'
import { envelope, normalize, post, validId, type Entry } from './journal'

const codec = financialBackupCodec('orbis.khata.daily-ledger.backup.v1')
const scopeFor = (owner: string) => ({
  orbisIdentityId: owner, scopeKind: 'personal_ledger' as const, scopeId: owner,
})
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export type BackupRow = Readonly<{ entry: Entry; wire: string; digest: string }>
type SnapshotV1 = Readonly<{ schemaVersion: 1; protocolVersion: 1; rows: readonly BackupRow[] }>
type SnapshotV2 = Readonly<{ schemaVersion: 2 | 3; protocolVersion: 1; rows: readonly BackupRow[];
  categories: readonly CategoryRecord[]; assignments?: readonly CategoryAssignment[] }>
type Snapshot = SnapshotV1 | SnapshotV2
type Manifest = Parameters<typeof matchDailyLedgerManifest>[0]

export async function sha256(text: string) {
  const buffer = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2, '0')).join('')
}

async function facts(snapshot: Snapshot) {
  const json = JSON.stringify(snapshot)
  const bytes = new TextEncoder().encode(json).byteLength
  return { bytes, sha256: await sha256(json), journalRows: snapshot.rows.length, outboxRows: snapshot.rows.length }
}

function restoreEntry(row: BackupRow, accepted: ReadonlyMap<string, Entry>, reversed: Set<string>) {
  if (!isObject(row) || !isObject(row.entry) || !isObject(row.entry.command) ||
      typeof row.wire !== 'string' || typeof row.digest !== 'string') {
    throw new Error('DAILY_BACKUP_ROW_INVALID')
  }
  const command = normalize(row.entry.command)
  if (accepted.has(command.id)) throw new Error('DAILY_BACKUP_DUPLICATE')
  if (command.kind === 'reversal') {
    if (reversed.has(command.originalId)) throw new Error('DAILY_BACKUP_DUPLICATE')
    reversed.add(command.originalId)
  }
  assertBusinessReferences(command, accepted.values(), true)
  const original = command.kind === 'reversal' ? accepted.get(command.originalId) : undefined
  const needsHistory = needsHouseholdHistory(command) || (original && needsHouseholdHistory(original.command))
  if (!needsHistory) return post(command, original)
  const history = [...accepted.values()].reverse()
  history.sort((a, b) => b.command.date.localeCompare(a.command.date))
  return postHousehold(command, history, command.date, original)
}

async function verifyRows(rows: readonly BackupRow[], owner: string, schemaVersion:1|2|3,
  categoryLinks:readonly CategoryAssignment[] = []) {
  // Each replay depends on preceding rows in the archive's commit order.
  const accepted = new Map<string, Entry>()
  const reversed = new Set<string>()
  const targetByOperation=new Map(categoryLinks.map(link=>[link.operationId,link.categoryId]))
  let markers=removalMarkers([])
  await rows.reduce(async (previous, row) => {
    await previous
    const expected = restoreEntry(row, accepted, reversed)
    if(expected.command.kind==='householdRemoval') {
      if (schemaVersion!==3) throw new Error('DAILY_BACKUP_VERSION_UNSUPPORTED')
      const plan=await householdRemovalPlan([...accepted.values()],categoryLinks,expected.command.key)
      if(JSON.stringify(plan.operationIds)!==JSON.stringify(expected.command.operationIds))
        throw new Error('DAILY_BACKUP_ROW_INVALID')
      markers=[...markers,expected.command]
    } else assertHouseholdRemovalWrite(expected.command,markers,targetByOperation.get(expected.command.id))
    const wire = JSON.stringify(envelope(owner, expected.command, expected.postings.length))
    if (JSON.stringify(expected) !== JSON.stringify(row.entry) || wire !== row.wire ||
        await sha256(wire) !== row.digest) throw new Error('DAILY_BACKUP_ROW_INVALID')
    accepted.set(expected.command.id, expected)
  }, Promise.resolve())
}

/** Reject malformed references, duplicate IDs, and noncanonical names before restoring any rows.
 * Metadata is encrypted and authenticated within the same versioned archive as the journal. */
function assertValidCategoryBackupRow(row: CategoryRecord, known: ReadonlyMap<string, CategoryRecord>) {
  if (!row || !validId(row.id) || !row.name || typeof row.name !== 'string' ||
      row.name.trim().normalize('NFC') !== row.name || row.name.length > 80 ||
      /[\p{Cc}\p{Cf}]/u.test(row.name) ||
      (row.parentId !== null && !validId(row.parentId)) ||
      !Number.isSafeInteger(row.revision) || row.revision < 1 || typeof row.retired !== 'boolean' ||
      known.has(row.id)) throw new Error('DAILY_BACKUP_CATEGORY_INVALID')
}

function verifyCategorySnapshot(records: readonly CategoryRecord[]) {
  if (records.length > 2000) throw new Error('DAILY_BACKUP_CATEGORY_INVALID')
  const byId = new Map<string, CategoryRecord>()
  const activeNames = new Set<string>()
  for (const row of records) {
    assertValidCategoryBackupRow(row, byId)
    byId.set(row.id, row)
    if (!row.retired) {
      const key = (row.parentId ?? '') + ':' + row.name.toLowerCase()
      if (activeNames.has(key)) throw new Error('DAILY_BACKUP_CATEGORY_INVALID')
      activeNames.add(key)
    }
  }
  for (const row of records) {
    if (row.parentId === null) continue
    const parent = byId.get(row.parentId)
    if (parent?.parentId !== null || (!row.retired && parent.retired)) {
      throw new Error('DAILY_BACKUP_CATEGORY_INVALID')
    }
  }
}

function verifyCategoryAssignments(assignments: readonly CategoryAssignment[],
  categories: readonly CategoryRecord[], rows: readonly BackupRow[]) {
  const knownCategories = new Set(categories.map(row => row.id))
  const knownOperations = new Set(rows.filter(row => row.entry.command.kind === 'income' ||
    row.entry.command.kind === 'expense').map(row => row.entry.command.id))
  const operations = new Set<string>()
  if (assignments.length > rows.length) throw new Error('DAILY_BACKUP_CATEGORY_INVALID')
  for (const link of assignments) {
    if (!link || !validId(link.operationId) || !validId(link.categoryId) ||
        !knownOperations.has(link.operationId) || !knownCategories.has(link.categoryId) ||
        operations.has(link.operationId)) throw new Error('DAILY_BACKUP_CATEGORY_INVALID')
    operations.add(link.operationId)
  }
}

export async function exportDailyLedgerArchive(owner: string, rows: readonly BackupRow[], key: Uint8Array<ArrayBuffer>,
  categories: readonly CategoryRecord[] = [], assignments: readonly CategoryAssignment[] = []) {
  if (!validId(owner)) throw new Error('DAILY_SCOPE_INVALID')
  verifyCategorySnapshot(categories)
  verifyCategoryAssignments(assignments, categories, rows)
  const hasRemoval=rows.some(row=>row?.entry?.command?.kind==='householdRemoval')
  // Keep empty-catalog archives byte-compatible with the original v1 schema.
  const snapshot: Snapshot = categories.length || hasRemoval
    ? { schemaVersion: hasRemoval ? 3 : 2, protocolVersion: 1, rows, categories, assignments }
    : { schemaVersion: 1, protocolVersion: 1, rows }
  await verifyRows(rows,owner,snapshot.schemaVersion,householdAssignments(assignments,categories))
  const manifest: Manifest = { version: 1, scope: scopeFor(owner), snapshot: await facts(snapshot) }
  return codec.encrypt(owner, { manifest, snapshot }, key)
}

function verifyArchiveCategories(snapshot: Record<string, unknown>) {
  if (snapshot.schemaVersion !== 1) {
    if (!Array.isArray(snapshot.categories)) throw new Error('DAILY_BACKUP_CATEGORY_INVALID')
    verifyCategorySnapshot(snapshot.categories as CategoryRecord[])
    if (snapshot.assignments !== undefined && !Array.isArray(snapshot.assignments)) throw new Error('DAILY_BACKUP_CATEGORY_INVALID')
    verifyCategoryAssignments((snapshot.assignments ?? []) as CategoryAssignment[],
      snapshot.categories as CategoryRecord[], snapshot.rows as BackupRow[])
  } else if ('categories' in snapshot || 'assignments' in snapshot) throw new Error('DAILY_BACKUP_CATEGORY_INVALID')
}

export async function openDailyLedgerArchive(owner: string, archive: Uint8Array<ArrayBuffer>, key: Uint8Array<ArrayBuffer>) {
  if (!validId(owner)) throw new Error('DAILY_SCOPE_INVALID')
  const body = await codec.inspect(archive, owner, key)
  if (!isObject(body) || !isObject(body.manifest) || !isObject(body.manifest.scope) ||
      !isObject(body.manifest.snapshot) || !isObject(body.snapshot)) throw new Error('DAILY_BACKUP_MANIFEST_INVALID')
  const snapshot = body.snapshot
  if ((snapshot.schemaVersion !== 1 && snapshot.schemaVersion !== 2 && snapshot.schemaVersion !== 3) || snapshot.protocolVersion !== 1 || body.manifest.version !== 1) {
    throw new Error('DAILY_BACKUP_VERSION_UNSUPPORTED')
  }
  if (!Array.isArray(snapshot.rows)) throw new Error('DAILY_BACKUP_MANIFEST_INVALID')
  if (snapshot.schemaVersion===3 && !snapshot.rows.some((row:BackupRow)=>row?.entry?.command?.kind==='householdRemoval'))
    throw new Error('DAILY_BACKUP_VERSION_UNSUPPORTED')
  const manifest = body.manifest as Manifest
  verifyArchiveCategories(snapshot)
  const checked = snapshot as Snapshot
  if (!matchDailyLedgerManifest(manifest, scopeFor(owner), await facts(checked))) {
    throw new Error('DAILY_BACKUP_MANIFEST_INVALID')
  }
  const categories=checked.schemaVersion!==1 ? checked.categories : []
  const assignments=checked.schemaVersion!==1 ? checked.assignments ?? [] : []
  await verifyRows(checked.rows,owner,checked.schemaVersion,householdAssignments(assignments,categories))
  return { manifest,rows:checked.rows,categories,assignments }
}
