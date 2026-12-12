// Disposable schema metadata only. No services, tenant rows, secrets, or defaults are read.
import { PGlite } from '@electric-sql/pglite'
import { completeMigrationFixture } from '../sql-fixture.mjs'
import { json } from './objects.mjs'

const db = new PGlite()
try {
  const migrations = await completeMigrationFixture(db)
  const columns = await db.query(`
    SELECT n.nspname AS schema, c.relname AS entity, a.attname AS field,
           pg_catalog.format_type(a.atttypid,a.atttypmod) AS type,
           a.attnum::integer AS ordinal, a.attnotnull AS required
      FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
      JOIN pg_catalog.pg_attribute a ON a.attrelid=c.oid
     WHERE n.nspname IN ('public','orbis_khata','orbis_daily_ledger')
       AND c.relkind IN ('r','p') AND a.attnum>0 AND NOT a.attisdropped
     ORDER BY n.nspname COLLATE "C", c.relname COLLATE "C", a.attnum
  `)
  const keys = await db.query(`
    SELECT n.nspname AS schema, c.relname AS entity, k.conname AS name,
           k.contype AS kind, pg_catalog.pg_get_constraintdef(k.oid) AS definition
      FROM pg_catalog.pg_constraint k
      JOIN pg_catalog.pg_class c ON c.oid=k.conrelid
      JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
     WHERE n.nspname IN ('public','orbis_khata','orbis_daily_ledger')
       AND k.contype IN ('p','f','u')
     ORDER BY n.nspname COLLATE "C", c.relname COLLATE "C", k.conname COLLATE "C"
  `)
  const routines = await db.query(`
    SELECT n.nspname AS schema, p.proname AS name,
           pg_catalog.oidvectortypes(p.proargtypes) AS input_types,
           pg_catalog.pg_get_function_result(p.oid) AS result,
           p.prosecdef AS security_definer,
           pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE') AS fixture_anon_execute,
           pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE') AS fixture_authenticated_execute
      FROM pg_catalog.pg_proc p
      JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
     WHERE n.nspname IN ('public','orbis_khata','orbis_daily_ledger') AND p.prokind='f'
       AND (p.proname LIKE 'khata_%' OR n.nspname IN ('orbis_khata','orbis_daily_ledger'))
     ORDER BY n.nspname COLLATE "C", p.proname COLLATE "C", pg_catalog.oidvectortypes(p.proargtypes) COLLATE "C"
  `)
  const entities = new Set(columns.rows.map(row => row.schema + '.' + row.entity))
  for (const expected of ['public.khata_vouchers', 'public.khata_lottery_records', 'orbis_daily_ledger.commands', 'orbis_khata.statement_links']) {
    if (!entities.has(expected)) throw Error('Expected entity missing after migration fixture: ' + expected)
  }
  console.log(json({ schema: 1, scope: 'DISPOSABLE_PGLITE_NOT_LIVE',
    limitations: ['Scheduler uses test doubles; policies and effective deployment permissions are not certified.',
      'No row data, arbitrary environment configuration, default values, or provider settings are exported.'],
    migrations, columns: columns.rows, keys: keys.rows, routines: routines.rows }))
} finally {
  await db.close()
}
