// @vitest-environment node
import { readFile } from 'node:fs/promises'
import { afterEach, expect, it } from 'vitest'
import { PGlite } from '@electric-sql/pglite'

const owner = '018d0000-0000-7000-8000-000000000101'
const another = '018d0000-0000-7000-8000-000000000102'
const id = '018d0000-0000-7000-8000-000000000010'
const child = '018d0000-0000-7000-8000-000000000011'
let pg: PGlite | undefined
afterEach(async () => { await pg?.close(); pg = undefined })

it('enforces owner RLS, parent integrity and active sibling uniqueness in PostgreSQL', async () => {
  pg = new PGlite()
  await pg.exec('CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;')
  await pg.exec(await readFile('supabase/migrations/20261128125000_daily_ledger_web.sql', 'utf8'))
  await pg.exec(await readFile('supabase/migrations/20261201070000_daily_ledger_category_master.sql', 'utf8'))
  // The SQL engine executes the same RLS and constraint checks as a disposable PostgreSQL database.
  await pg.exec(`BEGIN; SET LOCAL ROLE orbis_daily_ledger_gateway;
    SELECT set_config('orbis.daily_ledger.owner', '${owner}', true);`)
  await pg.query(`INSERT INTO orbis_daily_ledger.categories(owner_id,category_id,name,revision)
    VALUES ($1::uuid,$2::uuid,'Food',1)`, [owner, id])
  expect((await pg.query('SELECT name FROM orbis_daily_ledger.categories')).rows).toEqual([{ name: 'Food' }])
  await expect(pg.query(`INSERT INTO orbis_daily_ledger.categories(owner_id,category_id,name,revision)
    VALUES ($1::uuid,$2::uuid,'Alien',1)`, [another, child])).rejects.toThrow()
  await pg.exec('ROLLBACK')
  await pg.exec(`BEGIN; SET LOCAL ROLE orbis_daily_ledger_gateway;
    SELECT set_config('orbis.daily_ledger.owner', '${owner}', true);`)
  await pg.query(`INSERT INTO orbis_daily_ledger.categories(owner_id,category_id,name,revision)
    VALUES ($1::uuid,$2::uuid,'Food',1)`, [owner, id])
  await expect(pg.query(`INSERT INTO orbis_daily_ledger.categories(owner_id,category_id,name,revision)
    VALUES ($1::uuid,$2::uuid,'food',1)`, [owner, child])).rejects.toThrow()
  await pg.exec('ROLLBACK')
  await pg.exec(`BEGIN; SET LOCAL ROLE orbis_daily_ledger_gateway;
    SELECT set_config('orbis.daily_ledger.owner', '${owner}', true);`)
  expect((await pg.query('SELECT * FROM orbis_daily_ledger.categories')).rows).toEqual([])
  await pg.exec('ROLLBACK')
})

it('denies category assignment creation for a different owner without touching financial journal', async () => {
  pg = new PGlite()
  await pg.exec('CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN;')
  await pg.exec(await readFile('supabase/migrations/20261128125000_daily_ledger_web.sql', 'utf8'))
  await pg.exec(await readFile('supabase/migrations/20261201070000_daily_ledger_category_master.sql', 'utf8'))
  await pg.exec(`BEGIN; SET LOCAL ROLE orbis_daily_ledger_gateway;
    SELECT set_config('orbis.daily_ledger.owner', '${owner}', true);`)
  await pg.query(`INSERT INTO orbis_daily_ledger.categories(owner_id, category_id, name, revision)
    VALUES ($1::uuid,$2::uuid,'Food',1)`, [owner, id])
  await expect(pg.query(`INSERT INTO orbis_daily_ledger.category_assignments(owner_id,operation_id,category_id)
    VALUES ($1::uuid,$2::uuid,$3::uuid)`, [another, child, id])).rejects.toThrow()
  await pg.exec('ROLLBACK')
  await pg.exec(`BEGIN; SET LOCAL ROLE orbis_daily_ledger_gateway;
    SELECT set_config('orbis.daily_ledger.owner', '${owner}', true);`)
  expect((await pg.query('SELECT * FROM orbis_daily_ledger.category_assignments')).rows).toEqual([])
  await pg.exec('ROLLBACK')
})
