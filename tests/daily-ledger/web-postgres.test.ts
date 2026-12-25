import { householdRemovalPlan, visibleHouseholdLedger } from '../../src/daily-ledger/household-removal'
import { householdView } from '../../src/daily-ledger/household'
import { budgets } from '../../src/daily-ledger/budget'
// @vitest-environment node
import { appendFile, readFile } from 'node:fs/promises'
import { afterAll, beforeAll, expect, it } from 'vitest'
import postgres from 'postgres'
import { createCentralVerifier, createKhataGateway } from '../../src/accounting/server-gateway'
import { createDailyLedgerDatabase } from '../../supabase/functions/orbis-khata-data/daily-ledger-db'
import { businessHistory, businessPartyBalance, projectBusinessRows } from '../../src/daily-ledger/business-accounts'
import { executeDailyLedgerWeb } from '../../src/daily-ledger/server-service'
import { webLedgerStore } from '../../src/daily-ledger/web-store'
import { post, summarizeDailyIncome, type Command, type Entry } from '../../src/daily-ledger/journal'
import { explainWalletBalance } from '../../src/daily-ledger/shell-summary'
import { checkHouseholdAdapterParity, checkRecoveredSqliteParity, type ParityWriter } from './adapter-parity'
import type { Page } from '../../src/daily-ledger/web-contract'

const fixtureUrl = process.env.KHATA_DAILY_LEDGER_TEST_URL
const removalOwner = '018d0000-0000-7000-8000-000000000118'
const owner = '018d0000-0000-7000-8000-000000000101'
const browserOwner = '018d0000-0000-7000-8000-000000000103'
const browserOther = '018d0000-0000-7000-8000-000000000104'
const reconciliationOwner = '018d0000-0000-7000-8000-000000000107'
const parityOwner = '018d0000-0000-7000-8000-000000000108'
const randomizedOwner = '018d0000-0000-7000-8000-000000000105'
const other = '018d0000-0000-7000-8000-000000000102'
const when = '2026-11-28'
const grant = { version: 'orbis.daily-ledger.web.v1', tier: 'Plus', active: true, certified: true, capability: 'webLedger' }

function command(slot: number, amountMinor = '1000'): Command {
  return { version: 1, id: '018d0000-0000-7000-8000-' + String(slot).padStart(12, '0'),
    kind: 'income', wallet: 'cash', amountMinor, date: when, note: '' }
}

function recordEvidence(kind: string, result: object) {
  const path = process.env.KHATA_E2E_DB_EVIDENCE_FILE
  if (path) return appendFile(path, JSON.stringify({ kind, ...result }) + '\n')
}

let admin: ReturnType<typeof postgres> | undefined
let db: ReturnType<typeof postgres> | undefined
let handler: ReturnType<typeof createKhataGateway>
beforeAll(async () => {
  if (!fixtureUrl) return
  const url = new URL(fixtureUrl)
  if (!['127.0.0.1', 'localhost'].includes(url.hostname) || url.pathname !== '/khata_daily_ledger_test') {
    throw new Error('A new loopback database named khata_daily_ledger_test is required')
  }
  admin = postgres(url.href, { prepare: false, max: 1, onnotice: () => {} })
  await admin.unsafe(`DO $$ BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  END $$`)
  await admin.unsafe(await readFile('supabase/migrations/20261128125000_daily_ledger_web.sql', 'utf8'))
  await admin.unsafe(await readFile('tests/daily-ledger/web-isolation.sql', 'utf8'))
  await admin.unsafe("CREATE ROLE orbis_daily_ledger_test_login LOGIN NOINHERIT PASSWORD 'disposable-fixture-only'; GRANT orbis_daily_ledger_gateway TO orbis_daily_ledger_test_login")
  const workerUrl = new URL(url)
  workerUrl.username = 'orbis_daily_ledger_test_login'
  workerUrl.password = 'disposable-fixture-only'
  db = postgres(workerUrl.href, { prepare: false, max: 4 })

  const database = createDailyLedgerDatabase(db)
  const verify = createCentralVerifier({
    baseUrl: 'https://central.example', verificationKey: 'disposable-fixture-verifier', dailyLedgerCapability: true,
    fetchImpl: async (url, init) => {
      if (!String(url).endsWith('/api/v1/service/customer/session?product=orbis-khata')) return new Response(null, { status: 404 })
      const token = new Headers(init?.headers).get('authorization')
      if (token === 'Bearer signed-out') return new Response(null, { status: 401 })
      const fixtureActors = { other, 'category-removal-owner': removalOwner, 'browser-owner': browserOwner, 'browser-other': browserOther, randomized: randomizedOwner, 'business-owner': '018d0000-0000-7000-8000-000000000106', 'reconciliation-owner': reconciliationOwner, 'parity-owner': parityOwner, 'bill-edit-owner':'018d0000-0000-7000-8000-000000000111', 'bill-edit-other':'018d0000-0000-7000-8000-000000000112' }
      const actor = fixtureActors[token?.slice(7) as keyof typeof fixtureActors] ?? owner
      const dailyLedger = token === 'Bearer no-grant' ? undefined : { ...grant, ownerId: actor }
      return Response.json({ version: 'orbis.customer.v1', customer: {
        orbisIdentityId: actor, displayId: 'ORB-U-23456789',
      }, dailyLedger })
    },
  })
  handler = createKhataGateway({
    origins: ['https://khata.example', 'http://127.0.0.1:4194'], verify, admit: async () => ({ allowed: true, retryAfter: 0 }),
    execute: (principal, operation) => executeDailyLedgerWeb(database, principal, operation.input, () => when),
  })
})

afterAll(async () => {
  await db?.end()
  await admin?.end()
})

function call(token: string, input: unknown, gateway = handler) {
  return gateway(new Request('https://khata.example/gateway', {
    method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json', origin: 'https://khata.example' },
    body: JSON.stringify({ version: 'orbis.khata.data.v1', operation: 'daily-ledger', input }),
  }))
}

function session(token: string, gateway = handler, removal=false, lifecycle=false) {
  return webLedgerStore(async <T>(input: unknown) => {
    const response = await call(token, input, gateway)
    const body = await response.json()
    if (!response.ok) throw new Error(body.code)
    return body.data as T
  },removal,lifecycle)
}

it.skipIf(!fixtureUrl)('persists and reopens across sessions, isolates owners, and handles concurrent retries without duplicating postings', async () => {
  const first = session('owner')
  const initial = command(201)
  const [saved, replay] = await Promise.all([first.save(initial), first.save(initial)])
  expect(saved).toEqual(replay)
  expect((await session('owner-new-session').list()).map(row => row.command.id)).toEqual([initial.id])
  expect(await session('other').list()).toEqual([])
  await session('other').save(command(201, '250'))
  expect((await session('other').list())[0].postings[0].delta).toBe('250')
  await expect(first.save(command(201, '1001'))).rejects.toThrow('DAILY_OPERATION_CONFLICT')
  expect(await first.list()).toHaveLength(1)
  expect(saved.postings.map(row => row.delta)).toEqual(['1000', '-1000'])
})

it.skipIf(!fixtureUrl)('denies inactive authority and spoofed input while leaving persisted rows untouched', async () => {
  expect((await call('signed-out', { action: 'list', after: '0' })).status).toBe(401)
  expect((await call('no-grant', { action: 'save', command: command(211) })).status).toBe(403)
  expect((await call('owner', { action: 'list', after: '0', ownerId: other })).status).toBe(400)
  expect((await call('owner', { action: 'save', command: { ...command(211), ownerId: other } })).status).toBe(400)
  expect((await call('owner', { action: 'save', command: { ...command(211), postings: [] } })).status).toBe(400)
  expect((await call('owner', { action: 'save', command: { ...command(211), date: '2026-12-01' } })).status).toBe(422)
  expect((await session('owner').list()).map(row => row.command.id)).not.toContain(command(211).id)
})

it.skipIf(!fixtureUrl)('pins paginated reads to a committed revision even while the owner writes', async () => {
  const client = session('owner')
  for (let slot = 301; slot <= 401; slot++) await client.save(command(slot, '1'))
  const chunk = await call('owner', { action: 'list', after: '0' })
  const { data: page } = await chunk.json() as { data: Page }
  expect(page.records).toHaveLength(100)
  expect(page.nextCursor).toBe('100')
  const fresh = await client.save(command(402, '1'))
  const continuation = await call('owner', { action: 'list', after: page.nextCursor, through: page.through })
  const { data: final } = await continuation.json() as { data: Page }
  expect(final.through).toBe(page.through)
  expect(final.nextCursor).toBeNull()
  expect(final.records.some(row => row.entry.command.id === fresh.command.id)).toBe(false)
  expect((await session('owner-new-session').list())[0].command.id).toBe(fresh.command.id)
})

it.skipIf(!fixtureUrl)('allows verified test accounts to save and reopen independent journals without a subscription grant', async () => {
  const database = createDailyLedgerDatabase(db!)
  const verify = createCentralVerifier({
    baseUrl: 'https://central.example', verificationKey: 'disposable-fixture-verifier', dailyLedgerWebTest: true,
    fetchImpl: async (url, init) => {
      const request = new Headers(init?.headers)
      if (String(url) !== 'https://central.example/api/v1/service/customer/session' ||
          request.get('x-orbis-verification-key') !== 'disposable-fixture-verifier') return new Response(null, { status: 403 })
      const token = request.get('authorization')
      if (token === 'Bearer expired') return new Response(null, { status: 401 })
      const actor = token === 'Bearer other' ? other : owner
      return Response.json({ version: 'orbis.customer.v1', customer: {
        orbisIdentityId: actor, displayId: 'ORB-U-23456789',
      } })
    },
  })
  const gateway = createKhataGateway({
    origins: ['https://khata.example'], verify, admit: async () => ({ allowed: true, retryAfter: 0 }),
    execute: (principal, operation) => executeDailyLedgerWeb(database, principal, operation.input, () => when),
  })
  const initial = command(801)
  const [saved, replay] = await Promise.all([session('owner', gateway).save(initial), session('owner', gateway).save(initial)])
  expect(saved).toEqual(replay)
  expect((await session('other', gateway).list()).some(row => row.command.id === initial.id)).toBe(false)
  await session('other', gateway).save(command(801, '240'))
  const reopening = (token: string) => session(token, gateway).list().then(rows => rows.find(row => row.command.id === initial.id))
  expect((await reopening('owner-new-session'))?.postings.map(row => row.delta)).toEqual(['1000', '-1000'])
  expect((await reopening('other'))?.postings.map(row => row.delta)).toEqual(['240', '-240'])
  expect((await call('expired', { action: 'list', after: '0' }, gateway)).status).toBe(401)
  expect((await call('other', { action: 'list', after: '0', ownerId: owner }, gateway)).status).toBe(400)
})

it.skipIf(!fixtureUrl)('isolates opening dues and requires a reader that understands them', async () => {
  const client = session('other')
  const personId = crypto.randomUUID()
  await client.save({ version: 1, id: personId, date: when, note: '', kind: 'person', name: 'Asha' })
  const due = await client.save({ version: 1, id: crypto.randomUUID(), date: when, note: '',
    kind: 'openingPayable', personId, amountMinor: '400000' })
  expect(due.postings.map(row => row.account)).toEqual(['openingEquity', 'payable'])
  expect((await client.list()).some(row => row.command.id === due.command.id)).toBe(true)
  expect(client.openingBalances).toBe(true)
  const legacy = await call('other', { action: 'list', after: '0' })
  expect(legacy.status).toBe(409)
  expect(await legacy.json()).toMatchObject({ code: 'DAILY_WEB_UPGRADE_REQUIRED' })
  expect((await session('owner').list()).some(row => row.command.id === due.command.id)).toBe(false)
})

it.skipIf(!fixtureUrl)('advertises cash correction support and checks owner and uniqueness in PostgreSQL', async () => {
  const client = session('owner')
  const initial = command(901)
  await client.save(initial)
  await client.list()
  expect(client.linkedCashCorrections).toBe(true)
  const replacement = { ...command(902, '900'), correctionOf: initial.id }
  await expect(client.save(replacement)).rejects.toThrow('DAILY_CORRECTION_INVALID')
  await client.save({ version: 1, id: crypto.randomUUID(), date: when, note: '', kind: 'reversal', originalId: initial.id })
  await expect(session('other').save(replacement)).rejects.toThrow('DAILY_CORRECTION_INVALID')
  const saved = await client.save(replacement)
  expect(await client.save(replacement)).toEqual(saved)
  await expect(client.save({ ...replacement, id: crypto.randomUUID() })).rejects.toThrow('DAILY_CORRECTION_INVALID')
})

it.skipIf(!fixtureUrl)('keeps atomic openings scoped and idempotent across web sessions', async () => {
  const person = { version: 1, id: crypto.randomUUID(), kind: 'person', name: 'Atomic fixture', date: '2025-03-17', note: '' } as const
  const due = { id: crypto.randomUUID(), kind: 'openingReceivable', amountMinor: '4200' } as const
  const input = { person, due }
  const web = session('owner')
  await web.list()
  expect(web.atomicPersonOpening).toBe(true)
  await expect(call('no-grant', { action: 'savePersonOpening', ...input })).resolves.toHaveProperty('status', 403)
  const before = explainWalletBalance(await web.list(),when,when)
  const result = await web.savePersonOpening!(input)
  expect(result.command.id).toBe(person.id)
  const reopened = session('owner')
  await reopened.list()
  await expect(reopened.savePersonOpening!(input)).resolves.toEqual(result)
  const snapshot = await reopened.list()
  expect(snapshot.filter(entry => [person.id, due.id].includes(entry.command.id))).toHaveLength(2)
  expect(snapshot.find(entry => entry.command.id === due.id)?.postings.map(posting => posting.account))
    .toEqual(['receivable', 'openingEquity'])
  expect(snapshot.find(entry => entry.command.id === due.id)?.command.date).toBe(person.date)
  expect(explainWalletBalance(snapshot,when,when)).toEqual(before)
  const payment = {version:1,id:crypto.randomUUID(),kind:'loanRepay',wallet:'cash',obligationId:due.id,
    amountMinor:'1700',date:when,note:''} as const
  const receipt = await reopened.save(payment)
  await expect(reopened.save(payment)).resolves.toEqual(receipt)
  const after = explainWalletBalance(await reopened.list(),when,when)
  expect(after.received-before.received).toBe(1700n)
  expect(after.closing-before.closing).toBe(1700n)
  expect((await session('other').list()).some(entry => entry.command.id === person.id)).toBe(false)
})

it.skipIf(!fixtureUrl)('rolls back the person when PostgreSQL rejects the opening command', async () => {
  const person = { version: 1, id: crypto.randomUUID(), kind: 'person', name: 'Rollback fixture', date: when, note: '' } as const
  const due = { id: '018d0000-0000-7000-8000-000000000999', kind: 'openingPayable', amountMinor: '4200' } as const
  await admin!.unsafe(`ALTER TABLE orbis_daily_ledger.commands
    ADD CONSTRAINT fixture_reject_opening CHECK (operation_id <> '018d0000-0000-7000-8000-000000000999'::uuid)`)
  const web = session('owner')
  try {
    await web.list()
    await expect(web.savePersonOpening!({ person, due })).rejects.toThrow()
    const entries = await web.list()
    expect(entries.some(({ command }) => command.id === person.id || command.id === due.id)).toBe(false)
  } finally {
    await admin!.unsafe('ALTER TABLE orbis_daily_ledger.commands DROP CONSTRAINT fixture_reject_opening')
  }
  await expect(web.savePersonOpening!({ person, due })).resolves.toMatchObject({ command: person })
  expect((await web.list()).filter(({ command }) => command.id === person.id || command.id === due.id)).toHaveLength(2)
})

it.skipIf(!fixtureUrl)('keeps legacy journal available until the category migration and then preserves stable tags', async () => {
  const web = session('owner')
  await web.list()
  const id = crypto.randomUUID()
  const change = { id, name: 'Groceries integration', parentId: null, expectedRevision: 0, retire: false }
  const request = { action: 'categorySave', change }
  await expect(call('owner', request)).resolves.toHaveProperty('status', 503)
  const before = await call('owner', { action: 'list', after: '0', openingBalances: true })
  expect((await before.json()).data.categoryMaster).toBeUndefined()
  await admin!.unsafe(await readFile('supabase/migrations/20261201070000_daily_ledger_category_master.sql', 'utf8'))
  await expect(call('owner', request)).resolves.toHaveProperty('status', 200)
  const saved = { ...command(983), kind: 'expense', category: 'other', categoryLabel: change.name }
  const save = { action: 'saveCategorized', command: saved, categoryId: id }
  await expect(call('owner', save)).resolves.toHaveProperty('status', 200)
  await expect(call('owner', { action: 'categorySave', change: { ...change, name: 'Food renamed', expectedRevision: 1 } }))
    .resolves.toHaveProperty('status', 200)
  await expect(call('owner', save)).resolves.toHaveProperty('status', 200)
  const ownerPage = await call('owner', { action: 'list', after: '0', openingBalances: true })
  const data = (await ownerPage.json()).data
  expect(data.categoryMaster).toBe(true)
  const snapshot = await web.list()
  expect(snapshot.find(entry => entry.command.id === saved.id)?.command).toMatchObject({ categoryLabel: change.name })
  expect((await session('other').list()).some(entry => entry.command.id === saved.id)).toBe(false)
  const concurrent = await Promise.all(['Food A', 'Food B'].map(name =>
    call('owner', { action: 'categorySave', change: { ...change, name, expectedRevision: 2 } })))
  expect(concurrent.map(reply => reply.status).sort()).toEqual([200, 409])
  const categoryResponse = await call('owner', { action: 'categoryList' })
  const { records } = (await categoryResponse.json()).data
  expect(records.find((record: { id: string }) => record.id === id)).toMatchObject({ id, revision: 3 })
  expect(web.atomicTransactionCorrection).toBe(true)
  const reversal = { version: 1, id: crypto.randomUUID(), date: when, kind: 'reversal', originalId: saved.id, note: '' } as const
  const replacement = { ...saved, id: crypto.randomUUID(), correctionOf: saved.id, amountMinor: '325',
    categoryLabel: records.find((record: { id: string }) => record.id === id).name }
  const correct = { action: 'savePartyCorrection', reversal, replacement, categoryId: id }
  await expect(call('owner', { ...correct, categoryId: crypto.randomUUID() })).resolves.toHaveProperty('status', 422)
  expect((await web.list()).some(entry => entry.command.id === reversal.id)).toBe(false)
  const attempts = await Promise.all([call('owner', correct), call('owner', correct)])
  expect(attempts.map(response => response.status)).toEqual([200, 200])
  expect((await web.list()).filter(entry => [reversal.id, replacement.id].includes(entry.command.id))).toHaveLength(2)
  expect(await web.categoryAssignments?.()).toContainEqual({ operationId: replacement.id, categoryId: id })
  const unauthorizedTag = { ...save, command: { ...saved, id: crypto.randomUUID() } }
  await expect(call('other', unauthorizedTag)).resolves.toHaveProperty('status', 422)
  expect((await session('other').list()).some(entry => entry.command.id === unauthorizedTag.command.id)).toBe(false)
})

it.skipIf(!fixtureUrl)('keeps party correction atomic, retry-safe and owner-scoped in PostgreSQL', async () => {
  const web = session('owner')
  const person = { version: 1, id: crypto.randomUUID(), kind: 'person', name: 'Correction fixture', date: when, note: '' } as const
  const original = { ...person, id: crypto.randomUUID(), kind: 'openingReceivable', personId: person.id, amountMinor: '4000' } as const
  const { name: _name, ...originalCommand } = original
  await web.save(person)
  await web.save(originalCommand)
  await web.list()
  const reversal = { version: 1, id: crypto.randomUUID(), kind: 'reversal', originalId: original.id, date: when, note: '' } as const
  const replacement = { ...originalCommand, id: crypto.randomUUID(), correctionOf: original.id, amountMinor: '7600' }
  const pair = { reversal, replacement }
  const before = await web.list()
  await expect(session('other').list()).resolves.toEqual(expect.not.arrayContaining([expect.objectContaining({ command: originalCommand })]))
  await expect(call('other', { action: 'savePartyCorrection', ...pair })).resolves.toHaveProperty('status', 422)
  await expect(web.savePartyCorrection!({ reversal, replacement: { ...replacement, personId: crypto.randomUUID() } })).rejects.toThrow()
  expect(await web.list()).toEqual(before)
  const [first, retry] = await Promise.all([web.savePartyCorrection!(pair), web.savePartyCorrection!(pair)])
  expect(first).toEqual(retry)
  const ids = (await web.list()).map(row => row.command.id)
  expect(ids.filter(id => id === reversal.id || id === replacement.id)).toHaveLength(2)
  await expect(web.savePartyCorrection!({ ...pair, replacement: { ...replacement, amountMinor: '7700' } })).rejects.toThrow()
  expect((await web.list()).find(row => row.command.id === replacement.id)?.command).toEqual(replacement)
})

// Full Web E2E owns DB-11 and requires its browser-database evidence.
// Khata Quality runs the PostgreSQL checks below without registering this Chromium case.
if (process.env.KHATA_WEB_BACKEND_BROWSER === '1') {
  it('saves and edits through Chromium, HTTP, the real gateway, and isolated PostgreSQL', browserGatewayAcceptance, 45_000)
}

async function browserGatewayAcceptance() {
  if (!admin) throw new Error('The browser gateway requires a fresh loopback PostgreSQL fixture')
  const { chromium, expect: browserExpect } = await import('@playwright/test')
  const { createServer } = await import('vite')
  const react = (await import('@vitejs/plugin-react')).default
  const origin = 'http://127.0.0.1:4194'
  const server = await createServer({ configFile: false, envDir: false, publicDir: false,
    server: { host: '127.0.0.1', port: 4194, strictPort: true },
    plugins: [react(), { name: 'isolated-ledger-http', configureServer(app) {
      app.middlewares.use('/__khata_e2e/ledger', (req, res) => {
        void (async () => {
          if (req.method !== 'POST' || req.headers.origin !== origin) {
            res.writeHead(403).end()
            return
          }
          const chunks: Buffer[] = []
          for await (const chunk of req) chunks.push(Buffer.from(chunk))
          const response = await handler(new Request(origin + '/__khata_e2e/ledger', {
            method: 'POST', body: Buffer.concat(chunks), headers: {
              origin, 'content-type': req.headers['content-type'] ?? '', authorization: req.headers.authorization ?? '',
            },
          }))
          res.writeHead(response.status, Object.fromEntries(response.headers)).end(await response.text())
        })().catch(() => { if (!res.headersSent) res.writeHead(500); res.end() })
      })
    } }],
  })
  await server.listen()
  try {
    const browser = await chromium.launch(process.env.KHATA_CHROMIUM_EXECUTABLE
      ? { executablePath: process.env.KHATA_CHROMIUM_EXECUTABLE } : {})
    try {
      const page = await browser.newPage()
      const open = (actor: string) => page.goto(origin + '/tests/daily-ledger/browser-fixture/?actor=' + actor)
      await open('browser-owner')
      await page.getByRole('button', { name: 'Money received' }).click()
      await page.locator('input[name="amount"]').fill('75.23')
      await page.locator('input[name="date"]').fill(when)
      await page.locator('input[name="note"]').fill('Isolated receipt')
      await page.getByRole('button', { name: 'Save', exact: true }).click()
      await page.getByRole('button', { name: /All transactions/ }).click()
      const row = page.getByRole('row', { name: /Isolated receipt/ })
      await browserExpect(row).toContainText('₹75.23')
      await row.getByRole('button', { name: 'Edit', exact: true }).click()
      await page.locator('input[name="amount"]').fill('99.01')
      await page.getByRole('button', { name: 'Save', exact: true }).click()
      await browserExpect(row).toContainText('₹99.01')
      await page.reload()
      await page.getByRole('button', { name: /All transactions/ }).click()
      await browserExpect(row).toContainText('₹99.01')
      await open('browser-other')
      await page.getByRole('button', { name: /All transactions/ }).click()
      await browserExpect(row).toHaveCount(0)
      await open('signed-out')
      await browserExpect(page.getByRole('alert')).toBeVisible()
      const result = await admin`SELECT account, sum(amount_minor)::text AS total
        FROM orbis_daily_ledger.postings WHERE owner_id = ${browserOwner} GROUP BY account ORDER BY account`
      expect(result).toEqual([{ account: 'cash', total: '9901' }, { account: 'income', total: '-9901' }])
      const [audit] = await admin`SELECT count(*)::int AS events, count(reverses_operation_id)::int AS reversals
        FROM orbis_daily_ledger.commands WHERE owner_id = ${browserOwner}`
      expect(audit).toEqual({ events: 3, reversals: 1 })
      await recordEvidence('browser-database', { expected: { cash: '9901', events: 3 }, actual: { cash: result[0].total, events: audit.events } })
    } finally { await browser.close() }
  } finally { await server.close() }
}

it.skipIf(!fixtureUrl)('reconciles seeded receipts, payments, transfers, retries and month boundaries against SQL', async () => {
  const fc = await import('fast-check')
  const seed = Number(process.env.KHATA_ACCOUNTING_SEED ?? '20261205')
  const size = process.env.KHATA_NIGHTLY_ACCOUNTING === '1' ? 96 : 24
  if (!Number.isInteger(seed) || seed < 0 || seed > 2147483647) throw new Error('Invalid KHATA_ACCOUNTING_SEED')
  await recordEvidence('seed-started', { seed, size })
  const generated = fc.sample(fc.record({
    kind: fc.constantFrom('income', 'expense', 'transfer'), wallet: fc.constantFrom('cash', 'bank'),
    cents: fc.integer({ min: 1, max: 99999999 }), date: fc.constantFrom('2025-12-31', '2026-01-01', '2026-11-28'),
  }), { seed, numRuns: size })
  const request = session('randomized')
  const expected = { cash: 0n, bank: 0n, income: 0n, expense: 0n }
  const expectedCashByDate = new Map<string, bigint>()
  for (const [index, row] of generated.entries()) {
    const amount = BigInt(row.cents)
    const alternate = row.wallet === 'cash' ? 'bank' : 'cash'
    const header = { version: 1 as const, id: command(5000 + index).id, date: row.date, note: '', amountMinor: amount.toString() }
    let cashChange = 0n
    if (row.kind === 'transfer') {
      cashChange = row.wallet === 'cash' ? -amount : amount
      expected[row.wallet] -= amount
      expected[alternate] += amount
      await request.save({ ...header, kind: row.kind, from: row.wallet, to: alternate })
    } else {
      const sign = row.kind === 'income' ? 1n : -1n
      if (row.wallet === 'cash') cashChange = sign * amount
      expected[row.wallet] += sign * amount
      expected[row.kind] -= sign * amount
      // Deliver the same command twice with stable IDs. It contributes exactly once.
      const operation = { ...header, kind: row.kind, wallet: row.wallet } as const
      const [first, retry] = await Promise.all([request.save(operation), request.save(operation)])
      expect(retry).toEqual(first)
    }
    expectedCashByDate.set(row.date, (expectedCashByDate.get(row.date) ?? 0n) + cashChange)
  }
  const actualRows = await admin!`SELECT account, sum(amount_minor)::text AS total
    FROM orbis_daily_ledger.postings WHERE owner_id = ${randomizedOwner} GROUP BY account`
  const actual = Object.fromEntries(actualRows.map(row => [row.account, row.total]))
  const totals = Object.fromEntries(Object.entries(expected).map(([account, amount]) => [account, amount.toString()]))
  const cashByDate = await admin!`SELECT c.effective_date::text AS day, sum(p.amount_minor)::text AS total
    FROM orbis_daily_ledger.postings p JOIN orbis_daily_ledger.commands c USING (owner_id, operation_id)
    WHERE p.owner_id = ${randomizedOwner} AND p.account = 'cash' GROUP BY c.effective_date`
  const periodActual = Object.fromEntries(cashByDate.map(row => [row.day, row.total]))
  const periodExpected = Object.fromEntries([...expectedCashByDate].map(([day, amount]) => [day, amount.toString()]))
  await recordEvidence('seeded-accounting', { seed, size, expected: totals, actual, periodExpected, periodActual })
  for (const [account, total] of Object.entries(totals)) expect(actual[account] ?? '0').toBe(total)
  for (const [day, total] of Object.entries(periodExpected)) expect(periodActual[day] ?? '0').toBe(total)
  expect(await session('randomized').list()).toHaveLength(size)
}, 35_000)

it.skipIf(!fixtureUrl)('posts one owner-scoped Business Accounts command, rolls back a bad edit and protects old readers', async () => {
  const actor = 'business-owner'
  const opening = session(actor)
  const foreign = session('browser-other')
  const header = () => ({ version: 1 as const, id: crypto.randomUUID(), date: when, note: '' })
  const person = { ...header(), kind: 'businessParty', name: 'Fixture party' } as const
  const parent = { ...header(), kind: 'businessCategory', direction: 'payment', name: 'Fixture cost' } as const
  const child = { ...header(), kind: 'businessCategory', direction: 'payment', name: 'Stock', parentId: parent.id } as const
  const payment = { ...header(), kind: 'businessCash', direction: 'payment', partyId: person.id, categoryId: parent.id,
    subcategoryId: child.id, amountMinor: '503', reference: 'INV-5' } as const
  await opening.list()
  await foreign.list()
  expect(opening.businessAccounts).toBe(true)
  for (const item of [person, parent, child]) await opening.save(item)
  await expect(foreign.save(payment)).rejects.toThrow('DAILY_REFERENCE_INVALID')
  const [first, replay] = await Promise.all([opening.save(payment), opening.save(payment)])
  expect(first).toEqual(replay)
  const reversal = { ...header(), kind: 'reversal', originalId: payment.id } as const
  const replacement = { ...payment, ...header(), date: '2026-11-27', amountMinor: '400', correctionOf: payment.id }
  const correct = opening.savePartyCorrection!
  await expect(correct({ reversal, replacement: { ...replacement, subcategoryId: parent.id } })).rejects.toThrow('DAILY_REFERENCE_INVALID')
  expect((await opening.list()).find(row => row.command.id === reversal.id)).toBeUndefined()
  await correct({ reversal, replacement })
  const reopened = await session(actor).list()
  expect(reopened.filter(item => item.command.id === payment.id)).toHaveLength(1)
  expect(reopened.filter(item => [payment.id, replacement.id, reversal.id].includes(item.command.id))
    .flatMap(item => item.postings).filter(item => item.account === 'cash').reduce((sum, item) => sum + BigInt(item.delta), 0n)).toBe(-400n)
  const [stored] = await admin!<{count:string;net:string}[]>`
    SELECT count(*)::text AS count, sum(amount_minor)::text AS net FROM orbis_daily_ledger.postings
    WHERE owner_id = ${'018d0000-0000-7000-8000-000000000106'}::uuid
      AND operation_id IN (${payment.id}::uuid,${replacement.id}::uuid,${reversal.id}::uuid) AND account = 'cash'`
  expect(stored).toEqual({count:'3',net:'-400'})
  expect((await call(actor, { action: 'list', openingBalances: true, after: '0' })).status).toBe(409)
  expect((await foreign.list()).some(item => item.command.id === person.id)).toBe(false)
  const lifecycle = session(actor, handler, true, true)
  await lifecycle.list()
  expect(lifecycle.businessMasterLifecycle).toBe(true)
  const rename = { ...header(), kind:'businessMasterChange', targetId:person.id, previousId:person.id, action:'rename', name:'Renamed fixture' } as const
  const retire = { ...header(), kind:'businessMasterChange', targetId:person.id, previousId:rename.id, action:'retire' } as const
  expect((await call('browser-other',{action:'save',command:rename})).status).toBe(422)
  expect((await lifecycle.save(rename)).postings).toEqual([])
  expect(await lifecycle.save(rename)).toEqual(post(rename))
  await expect(lifecycle.save({...retire,previousId:person.id})).rejects.toThrow('DAILY_BUSINESS_MASTER_CONFLICT')
  await lifecycle.save(retire)
  await expect(lifecycle.save({...payment,id:crypto.randomUUID()})).rejects.toThrow('DAILY_REFERENCE_INVALID')
  const latest = await lifecycle.list()
  expect(projectBusinessRows(latest)[0]).toMatchObject({name:'Renamed fixture',minor:400n})
  expect((await call(actor,{action:'list',after:'0',openingBalances:true,businessAccounts:true})).status).toBe(409)
  const [metadata] = await admin!<{count:string;postings:string}[]>`
    SELECT count(*)::text AS count, sum(posting_count)::text AS postings FROM orbis_daily_ledger.commands
    WHERE owner_id = '018d0000-0000-7000-8000-000000000106'::uuid AND operation_id IN (${rename.id}::uuid,${retire.id}::uuid)`
  expect(metadata).toEqual({count:'2',postings:'0'})
})

it.skipIf(!fixtureUrl)('settles conflicting concurrent payloads for one operation ID with exactly one persisted receipt', async () => {
  const contenders = [command(7001, '113'), command(7001, '227')]
  const replies = await Promise.all(contenders.map(item => call('owner', { action: 'save', command: item })))
  expect(replies.map(reply => reply.status).sort()).toEqual([200, 409])
  const index = replies.findIndex(reply => reply.ok)
  const [winner, loser] = [contenders[index], contenders[1 - index]]
  expect(await replies[1 - index].json()).toEqual({ code: 'DAILY_OPERATION_CONFLICT' })

  const fresh = session('owner-new-session')
  const receipt = await fresh.save(winner)
  expect(receipt.command).toEqual(winner)
  await expect(fresh.save(loser)).rejects.toThrow('DAILY_OPERATION_CONFLICT')
  expect((await fresh.list()).filter(row => row.command.id === winner.id)).toEqual([receipt])
  expect((await session('other').list()).some(row => row.command.id === winner.id)).toBe(false)
  const actual = await admin!`SELECT account, amount_minor::text AS delta
    FROM orbis_daily_ledger.postings WHERE owner_id = ${owner} AND operation_id = ${winner.id} ORDER BY account`
  expect(actual).toEqual([{ account: 'cash', delta: winner.amountMinor }, { account: 'income', delta: '-' + winner.amountMinor }])
})

it.skipIf(!fixtureUrl)('recovers the canonical receipt after a committed response is lost without reposting', async () => {
  const initial = command(7002, '609')
  const interrupted = webLedgerStore(async () => {
    const committed = await call('owner', { action: 'save', command: initial })
    expect(committed.status).toBe(200)
    await committed.body?.cancel()
    throw new TypeError('Fixture disconnected after commit')
  })
  await expect(interrupted.save(initial)).rejects.toThrow('Fixture disconnected after commit')
  const resumed = session('owner-new-session')
  const persisted = (await resumed.list()).filter(row => row.command.id === initial.id)
  expect(persisted).toHaveLength(1)
  expect(await resumed.save(initial)).toEqual(persisted[0])
  const [totals] = await admin!`SELECT count(*)::int AS rows, sum(amount_minor)::text AS net
    FROM orbis_daily_ledger.postings WHERE owner_id = ${owner} AND operation_id = ${initial.id}`
  expect(totals).toEqual({ rows: 2, net: '0' })
  expect(persisted[0].postings.find(posting => posting.account === 'cash')?.delta).toBe('609')
})

it.skipIf(!fixtureUrl)('reconciles a backdated business correction across PostgreSQL, party balances and report projections', async () => {
  const actor = 'reconciliation-owner'
  const client = session(actor)
  await client.list()
  const key = (slot: number, date = '2026-11-01') => ({ ...command(8100 + slot), date })
  const identity = (slot: number, date?: string) => {
    const { version, id, date: effectiveDate, note } = key(slot, date)
    return { version, id, date: effectiveDate, note }
  }
  const party = { ...identity(1), kind: 'businessParty', name: 'Owner fixture' } as const
  const income = { ...identity(2), kind: 'businessCategory', direction: 'receive', name: 'Receipts' } as const
  const expense = { ...identity(3), kind: 'businessCategory', direction: 'payment', name: 'Stock' } as const
  const receipt = { ...identity(4, '2026-11-20'), kind: 'businessCash', direction: 'receive', partyId: party.id,
    categoryId: income.id, amountMinor: '1001', reference: 'ORIGINAL' } as const
  const payment = { ...identity(5, '2026-11-19'), kind: 'businessCash', direction: 'payment', partyId: party.id,
    categoryId: expense.id, amountMinor: '208', reference: 'PAYMENT' } as const
  const reversal = { ...identity(7, receipt.date), kind: 'reversal', originalId: receipt.id } as const
  const replacement = { ...receipt, ...identity(8, '2026-11-18'), amountMinor: '709',
    correctionOf: receipt.id, reference: 'CORRECTION' }
  const pair = { reversal, replacement }
  const write = async (store: ParityWriter) => {
    for (const item of [party, income, expense, key(6, '2026-11-17'), receipt, payment]) {
      await store.save(item)
    }
  }
  const verify = (entries: readonly Entry[]) => {
    expect(entries).toHaveLength(8)
    const history = businessHistory(entries)
    expect(businessPartyBalance(history, party.id, '2026-11-17')).toBe(0n)
    expect(businessPartyBalance(history, party.id, '2026-11-18')).toBe(709n)
    expect(businessPartyBalance(history, party.id, '2026-11-28')).toBe(501n)
    const daily = summarizeDailyIncome(entries, '2026-11-28')
    expect(daily.balance.cash).toBe(1501n)
    expect(daily.month.income).toBe(1000n)

    const projected = projectBusinessRows(entries).map(({ id, date, kind, minor, reference }) => ({
      id, date, kind, amount: String(minor), reference,
    }))
    expect(projected).toEqual([
      { id: payment.id, date: payment.date, kind: 'expense', amount: '208', reference: 'PAYMENT' },
      { id: replacement.id, date: replacement.date, kind: 'collection', amount: '709', reference: 'CORRECTION' },
    ])
  }
  await write(client) // includes personal income, not a Business receipt
  const [saved, replay] = await Promise.all([client.savePartyCorrection!(pair), client.savePartyCorrection!(pair)])
  expect(replay).toEqual(saved)
  const entries = await session(actor).list()
  verify(entries)
  await checkRecoveredSqliteParity(reconciliationOwner, entries, {
    write: async store => {
      await write(store)
      expect(await store.savePartyCorrection!(pair)).toEqual(saved)
    },
    verify,
    retry: async store => {
      expect(await store.savePartyCorrection!(pair)).toEqual(saved)
    },
  })
  const sql = await admin!`SELECT account, sum(amount_minor)::text AS total FROM orbis_daily_ledger.postings
    WHERE owner_id = ${reconciliationOwner} GROUP BY account ORDER BY account`
  // 1000 + 1001 - 208 - 1001 + 709 cash; no duplicated correction and no loss of personal cash.
  expect(sql).toEqual([{ account: 'cash', total: '1501' }, { account: 'expense', total: '208' }, { account: 'income', total: '-1709' }])
  const [audit] = await admin!`SELECT count(*)::int AS commands, count(reverses_operation_id)::int AS reversals
    FROM orbis_daily_ledger.commands WHERE owner_id = ${reconciliationOwner}`
  expect(audit).toEqual({ commands: 8, reversals: 1 })
  const foreign = await session('other').list()
  expect(foreign.some(row => row.command.id === replacement.id || row.command.id === receipt.id)).toBe(false)
})

it.skipIf(!fixtureUrl)('replays household corrections and partial settlements identically across Web and recovered SQLite', async () => {
  await checkHouseholdAdapterParity(parityOwner, () => session('parity-owner'))
  const actual = await admin!`SELECT account, sum(amount_minor)::text AS total FROM orbis_daily_ledger.postings
    WHERE owner_id = ${parityOwner} GROUP BY account ORDER BY account`
  expect(actual).toEqual([
    { account: 'bank', total: '1686' }, { account: 'cash', total: '8175' }, { account: 'expense', total: '269' },
    { account: 'income', total: '-805' }, { account: 'openingEquity', total: '-9600' },
    { account: 'payable', total: '-1000' }, { account: 'receivable', total: '1275' },
  ])
})

it.skipIf(!fixtureUrl)('keeps bill edits atomic, gated, payment-safe and owner-scoped in PostgreSQL', async () => {
  const web=session('bill-edit-owner')
  expect(await web.list()).toEqual([])
  expect(web.atomicBillCorrection).toBe(true)
  const base={version:1 as const,date:when,kind:'bill' as const,note:'Test bill',
    billType:'electricity' as const,category:'monthlyBillBudget' as const,dueDate:'2026-12-05',amountMinor:'90000'}
  const bill={...base,id:crypto.randomUUID()}
  const paid={...base,id:crypto.randomUUID()}
  await web.save(bill)
  await web.save(paid)
  const payment:Command={version:1,id:crypto.randomUUID(),kind:'billPay',date:when,obligationId:paid.id,wallet:'cash',note:'',amountMinor:'5000'}
  await web.save(payment)
  const correction=(old:typeof bill)=>({reversal:{kind:'reversal' as const,version:1 as const,id:crypto.randomUUID(),
    originalId:old.id,date:old.date,note:''},
    replacement:{...old,id:crypto.randomUUID(),correctionOf:old.id,amountMinor:'95000',dueDate:'2026-12-07'}})
  const input=correction(bill)
  const before=await web.list()
  await expect(web.savePartyCorrection!(correction(paid))).rejects.toThrow('DAILY_SETTLEMENT_EXISTS')
  await expect(web.savePartyCorrection!({...input,replacement:{...input.replacement,note:'unexpected rename'}}))
    .rejects.toThrow('DAILY_CORRECTION_INVALID')
  const outsider=session('bill-edit-other')
  await outsider.list()
  await expect(outsider.savePartyCorrection!(input)).rejects.toThrow('DAILY_CORRECTION_INVALID')
  expect(await outsider.list()).toEqual([])
  expect(await web.list()).toEqual(before)
  const [first,retry]=await Promise.all([web.savePartyCorrection!(input),web.savePartyCorrection!(input)])
  expect(first).toEqual(retry)
  expect(first.postings).toEqual([])
  const reopened=await session('bill-edit-owner').list()
  expect(reopened).toHaveLength(before.length+2)
  expect(reopened.find(row=>row.command.id===payment.id)).toEqual(before.find(row=>row.command.id===payment.id))
  const racing={...base,id:crypto.randomUUID()}
  await web.save(racing)
  const race=await Promise.allSettled([web.savePartyCorrection!(correction(racing)),
    web.save({...payment,id:crypto.randomUUID(),obligationId:racing.id})])
  expect(race.filter(row=>row.status==='fulfilled')).toHaveLength(1)
  expect(race.filter(row=>row.status==='rejected')).toHaveLength(1)
})

it.skipIf(!fixtureUrl)('commits the selected household removal once across Web and checks tenant, stale confirmation and transaction rollback',async()=>{
  const actor='category-removal-owner'
  const writer=session(actor,handler,true)
  await writer.list()
  const common={version:1 as const,date:when,note:''}
  const id=()=>crypto.randomUUID()
  const regular={...common,id:id(),kind:'bill',billType:'electricity',category:'monthlyBillBudget',dueDate:when,amountMinor:'80000'} as const
  const paid={...common,id:id(),kind:'billPay',wallet:'cash',obligationId:regular.id,amountMinor:'30000'} as const
  const emi={...regular,id:id(),billType:'emi',amountMinor:'20000'} as const
  const school={...regular,id:id(),billType:'school',category:'education',amountMinor:'30000'} as const
  const food={...common,id:id(),kind:'expense',wallet:'cash',category:'food',amountMinor:'15000'} as const
  const plan={...common,id:id(),kind:'budget',category:'monthlyBillBudget',date:'2026-11-01',amountMinor:'90000'} as const
  for(const row of [command(4118,'100000'),regular,paid,emi,school,food,plan]) await writer.save(row)
  const before=await writer.list()
  const snapshot=await householdRemovalPlan(before,[],'monthlyBillBudget')
  const request={id:id(),key:'monthlyBillBudget',expected:snapshot.expected}
  await expect(writer.removeHouseholdCategory!({...request,expected:'0'.repeat(64)})).rejects.toThrow('DAILY_CATEGORY_REMOVAL_STALE')
  const unrelated=session('other',handler,true)
  await unrelated.list()
  await expect(unrelated.removeHouseholdCategory!(request)).rejects.toThrow('DAILY_CATEGORY_REMOVAL_STALE')
  await admin!.unsafe(`CREATE FUNCTION orbis_daily_ledger.fixture_deny_removal() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN IF NEW.command_body->>'kind'='householdRemoval' THEN RAISE EXCEPTION 'fixture failure after marker insert'; END IF; RETURN NEW; END $$`)
  await admin!.unsafe(`CREATE TRIGGER test_fixture_deny_removal AFTER INSERT ON orbis_daily_ledger.commands
    FOR EACH ROW EXECUTE FUNCTION orbis_daily_ledger.fixture_deny_removal()`)
  try {
    await expect(writer.removeHouseholdCategory!(request)).rejects.toThrow()
    expect(await writer.list()).toEqual(before)
  } finally {
    await admin!.unsafe('DROP TRIGGER test_fixture_deny_removal ON orbis_daily_ledger.commands; DROP FUNCTION orbis_daily_ledger.fixture_deny_removal()')
  }
  const [first,replayed]=await Promise.all([writer.removeHouseholdCategory!(request),writer.removeHouseholdCategory!(request)])
  expect(first).toEqual(replayed)
  const reopened=session(actor,handler,true)
  const after=await reopened.list()
  expect(after.filter(row=>row.command.kind==='householdRemoval')).toHaveLength(1)
  const visible=visibleHouseholdLedger(after)
  expect(summarizeDailyIncome(visible,when)).toMatchObject({balance:{cash:85000n},month:{expense:15000n}})
  expect(householdView(visible,when).billRows.map(row=>row.command.id).sort()).toEqual([emi.id,school.id].sort())
  expect(budgets(visible,when,false,undefined,true).reduce((sum,row)=>sum+(row.limit??0n),0n)).toBe(50000n)
  await expect(reopened.save({...paid,id:id(),amountMinor:'100'})).rejects.toThrow('DAILY_CATEGORY_ALREADY_REMOVED')
  await expect(session(actor).list()).rejects.toThrow('DAILY_WEB_UPGRADE_REQUIRED')
  await expect(reopened.save(first.command)).rejects.toThrow('DAILY_CATEGORY_REMOVAL_INVALID')
})
