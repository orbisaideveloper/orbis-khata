import { PGlite } from '@electric-sql/pglite'
import assert from 'node:assert/strict'
import { randomInt, randomUUID } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setup } from '../sql-fixture.mjs'

// The database location is always newly created here; no database URL or account input.
const raw = process.argv[2] ?? String(randomInt(1, 1000000))
assert.match(raw, /^[1-9][0-9]{0,5}$/u)
const seed = BigInt(raw)
const dir = await mkdtemp(join(tmpdir(), 'oqe-isolated-book-'))
const owner = randomUUID(), other = randomUUID(), company = randomUUID(), party = randomUUID()
const sale = randomUUID(), receipt = randomUUID()
const billed = 10000n + seed * 3n, paid = 3500n + seed
let db
const identity = actor => db.query("select set_config('request.jwt.claims',$1,false),set_config('orbis.khata.gateway_verified','v1',false)", [JSON.stringify({sub:actor,role:'authenticated'})])
const post = (id, kind, amount) => db.query("select public.khata_post_v1($1::uuid,$2::uuid,$3::uuid,$4,'2026-11-16'::date,$5,'cash','','Fixture',null)", [id, company, party, kind, String(amount)])
const snapshot = async () => ({
  entries: (await db.query('select id::text from public.khata_vouchers where company_id=$1 order by id', [company])).rows.map(row => row.id),
  balances: Object.fromEntries((await db.query('select account,sum(signed_minor)::text amount from public.khata_journal where company_id=$1 group by account', [company])).rows.map(row => [row.account,row.amount])),
})
const expected = { entries: [sale, receipt].sort(), balances: {cash:String(paid),sales:String(-billed),receivable:String(billed-paid)} }
try {
  db = new PGlite(dir)
  await setup(db)
  await db.query('insert into orbis_khata.ledger_owners(id,legacy) values($1,false),($2,false)', [owner, other])
  await db.query("insert into public.khata_companies(id,owner_id,name) values($1,$2,'Fixture')", [company, owner])
  await db.query("insert into public.khata_parties(id,company_id,name,kind) values($1,$2,'Customer','customer')", [party,company])
  await identity(owner)
  await post(sale,'sale',billed)
  await post(receipt,'receipt',paid)
  assert.deepEqual(await snapshot(),expected)
  await db.close()
  db = new PGlite(dir)
  assert.deepEqual(await snapshot(),expected)
  await identity(owner)
  await post(receipt,'receipt',paid)
  await assert.rejects(post(receipt,'receipt',paid+1n), /IDEMPOTENCY_CONFLICT/u)
  assert.deepEqual(await snapshot(),expected)
  await identity(other)
  await assert.rejects(post(randomUUID(),'receipt',paid), /COMPANY_NOT_ACCESSIBLE/u)
  await identity(owner)
  await post(receipt,'receipt',paid)
  const actual = await snapshot()
  assert.deepEqual(actual,expected)
  await db.close()
  db = undefined
  const evidence = JSON.stringify({id:'DB-OQE-DURABLE-01',status:'PASS',seed:raw,level:'ISOLATED_FILE_BACKED_PGLITE_RPC',expected,actual,reopen:true,retry:true,conflictRejected:true,foreignActorRejected:true,migrationScope:'BASELINE_BEFORE_20261031075245',authorizationScope:'RPC_ACTOR_CHECK_NOT_RLS'})
  if (process.argv[3]) await writeFile(process.argv[3],evidence+'\n',{mode:0o600})
  console.log(evidence)
} finally {
  if (db) await db.close()
  await rm(dir,{recursive:true,force:true})
}
