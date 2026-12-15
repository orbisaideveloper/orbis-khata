import type { Sql, TransactionSql } from 'npm:postgres@3.4.7'
import { GatewayRejection } from '../../../src/accounting/gateway-admission.ts'
import type { Command, Entry, HouseholdRemoval } from '../../../src/daily-ledger/journal.ts'
import { applyCategoryChange, householdCategoryRoot, type CategoryChange, type CategoryRecord } from '../../../src/daily-ledger/category-master.ts'
import type { DailyLedgerDatabase } from '../../../src/daily-ledger/server-service.ts'
import { dailyWebMaxEntries, dailyWebPageSize, type Receipt } from '../../../src/daily-ledger/web-contract.ts'

type Row = { revision: string; digest: string; command: Command; postings: Entry['postings']; categoryId?: string | null }
type CategoryRow = { id: string; parentId: string | null; name: string; revision: number; retired: boolean }

const receipt = (row: Row): Receipt => ({
  revision: row.revision, digest: row.digest, entry: { command: row.command, postings: row.postings },
  ...(row.categoryId && { categoryId: row.categoryId }),
})

async function categorySchemaReady(tx: TransactionSql) {
  const [row] = await tx<{ ready: boolean }[]>`
    SELECT to_regclass('orbis_daily_ledger.categories') IS NOT NULL
      AND to_regclass('orbis_daily_ledger.category_assignments') IS NOT NULL AS ready`
  return row.ready
}

async function requireCategorySchema(tx: TransactionSql) {
  if (!await categorySchemaReady(tx)) throw new GatewayRejection(503, 'DAILY_WEB_UPGRADE_REQUIRED')
}

function projection(tx: TransactionSql, categorized: boolean) {
  const category = categorized
    ? tx`(SELECT a.category_id::text FROM orbis_daily_ledger.category_assignments a
      WHERE a.owner_id = c.owner_id AND a.operation_id = c.operation_id)`
    : tx`NULL::text`
  return tx`c.revision::text, c.command_digest AS digest, c.command_body AS command,
    coalesce((SELECT jsonb_agg(jsonb_build_object(
      'id', p.operation_id::text || ':' || p.slot, 'account', p.account, 'delta', p.amount_minor::text
    ) ORDER BY p.slot) FROM orbis_daily_ledger.postings p
    WHERE p.owner_id = c.owner_id AND p.operation_id = c.operation_id), '[]'::jsonb) AS postings,
    ${category} AS "categoryId"`
}

async function head(tx: TransactionSql, owner: string) {
  const [row] = await tx<{ revision: string }[]>`
    SELECT coalesce(max(revision), 0)::text AS revision FROM orbis_daily_ledger.commands WHERE owner_id = ${owner}::uuid`
  return row.revision
}

async function append(tx: TransactionSql, owner: string, entry: Entry, digest: string): Promise<Receipt> {
  const previous = BigInt(await head(tx, owner))
  if (previous >= BigInt(dailyWebMaxEntries)) throw new GatewayRejection(409, 'DAILY_WEB_HISTORY_LIMIT')
  const revision = String(previous + 1n)
  const original = entry.command.kind === 'reversal' ? entry.command.originalId : null
  await tx`INSERT INTO orbis_daily_ledger.commands
    (owner_id, operation_id, revision, effective_date, command_digest, command_body, reverses_operation_id, posting_count)
    VALUES (${owner}::uuid, ${entry.command.id}::uuid, ${revision}::bigint, ${entry.command.date}::date,
      ${digest}, ${tx.json(entry.command)}::jsonb, ${original}::uuid, ${entry.postings.length})`
  if (entry.postings.length) {
    const rows = entry.postings.map((posting, slot) => ({
      owner_id: owner, operation_id: entry.command.id, slot, account: posting.account, amount_minor: posting.delta,
    }))
    await tx`INSERT INTO orbis_daily_ledger.postings ${tx(rows)}`
  }
  return { revision, digest, entry }
}

export function createDailyLedgerDatabase(connection: Sql): DailyLedgerDatabase {
  function withOwner<T>(owner: string, work: (tx: TransactionSql) => Promise<T>): Promise<T> {
    return connection.begin(async tx => {
      await tx`SET LOCAL ROLE orbis_daily_ledger_gateway`
      await tx`SET LOCAL statement_timeout = '5s'`
      await tx`SELECT set_config('orbis.daily_ledger.owner', ${owner}, true)`
      return work(tx)
    }) as Promise<T>
  }

  return {
    atomicHouseholdRemoval: true,
    write: (owner, work) => withOwner(owner, async tx => {
      await tx`SELECT pg_advisory_xact_lock(hashtextextended(${'orbis.daily-ledger:' + owner}, 0))`
      const categorized = await categorySchemaReady(tx)
      return work({
        find: async operationId => {
          const [row] = await tx<Row[]>`SELECT ${projection(tx, categorized)} FROM orbis_daily_ledger.commands AS c
            WHERE c.owner_id = ${owner}::uuid AND c.operation_id = ${operationId}::uuid`
          return row && receipt(row)
        },
        history: async () => {
          const rows = await tx<Row[]>`SELECT ${projection(tx, categorized)} FROM orbis_daily_ledger.commands AS c
            WHERE c.owner_id = ${owner}::uuid ORDER BY c.effective_date DESC, c.revision DESC
            LIMIT ${dailyWebMaxEntries + 1}`
          if (rows.length > dailyWebMaxEntries) throw new GatewayRejection(409, 'DAILY_WEB_HISTORY_LIMIT')
          return rows.map(row => receipt(row).entry)
        },
        append: (entry, digest) => append(tx, owner, entry, digest),
        removalMarkers: async () => {
          const rows = await tx<{command:HouseholdRemoval}[]>`SELECT command_body AS command FROM orbis_daily_ledger.commands
            WHERE owner_id=${owner}::uuid AND command_body->>'kind'='householdRemoval'`
          return rows.map(row=>row.command)
        },
        householdAssignments: async () => !categorized ? [] : tx<{operationId:string;categoryId:string}[]>`
          SELECT a.operation_id::text AS "operationId", a.category_id::text AS "categoryId"
          FROM orbis_daily_ledger.category_assignments a JOIN orbis_daily_ledger.categories c
          ON c.owner_id=a.owner_id AND c.category_id=a.category_id
          WHERE a.owner_id=${owner}::uuid AND c.parent_id=${householdCategoryRoot}::uuid`,

        ...(categorized && {
          category: async (categoryId: string) => {
            const [row] = await tx<CategoryRow[]>`SELECT category_id::text AS id,
              parent_id::text AS "parentId", name, revision, retired
              FROM orbis_daily_ledger.categories WHERE owner_id = ${owner}::uuid
                AND category_id = ${categoryId}::uuid`
            return row
          },
          findCategoryAssignment: async (operationId: string) => {
            const [row] = await tx<{ categoryId: string }[]>`
              SELECT category_id::text AS "categoryId" FROM orbis_daily_ledger.category_assignments
              WHERE owner_id = ${owner}::uuid AND operation_id = ${operationId}::uuid`
            return row?.categoryId
          },
          tagCategory: async (operationId: string, categoryId: string) => {
            const inserted = await tx`INSERT INTO orbis_daily_ledger.category_assignments
              (owner_id, operation_id, category_id)
              VALUES (${owner}::uuid, ${operationId}::uuid, ${categoryId}::uuid)`
            if (inserted.count !== 1) throw new Error('DAILY_CATEGORY_REFERENCE_NOT_DURABLE')
          },
        }),
      })
    }),
    categoryList: owner => withOwner(owner, async tx => {
      await requireCategorySchema(tx)
      const rows = await tx<CategoryRow[]>`SELECT category_id::text AS id, parent_id::text AS "parentId",
        name, revision, retired FROM orbis_daily_ledger.categories
        WHERE owner_id = ${owner}::uuid ORDER BY category_id LIMIT 2001`
      if (rows.length > 2000) throw new GatewayRejection(409, 'DAILY_CATEGORY_LIMIT')
      return rows
    }),
    categorySave: (owner, change: CategoryChange) => withOwner(owner, async tx => {
      await requireCategorySchema(tx)
      await tx`SELECT pg_advisory_xact_lock(hashtextextended(${'orbis.daily-ledger:' + owner}, 0))`
      const rows = await tx<CategoryRow[]>`SELECT category_id::text AS id, parent_id::text AS "parentId",
        name, revision, retired FROM orbis_daily_ledger.categories
        WHERE owner_id = ${owner}::uuid ORDER BY category_id LIMIT 2001`
      if (rows.length > 2000) throw new GatewayRejection(409, 'DAILY_CATEGORY_LIMIT')
      const record: CategoryRecord = applyCategoryChange(rows, change)
      if (!rows.some(row => row.id === record.id)) {
        if (rows.length >= 2000) throw new GatewayRejection(409, 'DAILY_CATEGORY_LIMIT')
        await tx`INSERT INTO orbis_daily_ledger.categories
          (owner_id, category_id, parent_id, name, revision, retired) VALUES
          (${owner}::uuid, ${record.id}::uuid, ${record.parentId}::uuid,
            ${record.name}, ${record.revision}, ${record.retired})`
      } else {
        const changed = await tx`UPDATE orbis_daily_ledger.categories SET
          name = ${record.name}, revision = ${record.revision}, retired = ${record.retired}
          WHERE owner_id = ${owner}::uuid AND category_id = ${record.id}::uuid
            AND revision = ${change.expectedRevision}`
        if (changed.count !== 1) throw new GatewayRejection(409, 'DAILY_CATEGORY_CONFLICT')
      }
      return record
    }),
    page: (owner, after, through) => withOwner(owner, async tx => {
      const categorized = await categorySchemaReady(tx)
      const latest = await head(tx, owner)
      if (through !== undefined && BigInt(through) > BigInt(latest)) {
        throw new GatewayRejection(400, 'DAILY_WEB_INPUT_INVALID')
      }
      const snapshot = through ?? latest
      const rows = await tx<Row[]>`SELECT ${projection(tx, categorized)} FROM orbis_daily_ledger.commands AS c
        WHERE c.owner_id = ${owner}::uuid AND c.revision > ${after}::bigint AND c.revision <= ${snapshot}::bigint
        ORDER BY c.revision LIMIT ${dailyWebPageSize + 1}`
      return {
        categorySchemaAvailable: categorized,
        records: rows.slice(0, dailyWebPageSize).map(receipt), through: snapshot,
        nextCursor: rows.length > dailyWebPageSize ? rows[dailyWebPageSize - 1].revision : null,
      }
    }),
  }
}
