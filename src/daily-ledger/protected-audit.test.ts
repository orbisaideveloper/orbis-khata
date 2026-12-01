// @vitest-environment node
import { expect, it, vi } from 'vitest'
import { createCentralVerifier } from '../accounting/server-gateway'
import { GatewayRejection } from '../accounting/gateway-admission'
import { centralDailyAuditGrant } from './central-grant'
import { executeDailyLedgerWeb, type DailyLedgerDatabase, type DailyLedgerPrincipal } from './server-service'
import { post, type Command } from './journal'
import { dailyWebInput } from './web-contract'

const owner = '018d0000-0000-7000-8000-000000000101'
const foreign = '018d0000-0000-7000-8000-000000000102'
const audit = { version: 'orbis.daily-ledger.audit.v1', ownerId: owner, tier: 'Premium',
  active: true, certified: true, role: 'owner', capability: 'auditLedger' }
const grant = centralDailyAuditGrant(audit, owner)!
const principal: DailyLedgerPrincipal = { orbisIdentityId: owner, dailyLedgerAudit: grant }
const currentDay = () => '2026-11-28'
const id = (suffix: string) => `018d0000-0000-7000-8000-${suffix.padStart(12, '0')}`
const original: Command = { version: 1, kind: 'income', id: id('10'), date: currentDay(),
  wallet: 'cash', amountMinor: '2500', note: 'private customer details' }
const reversal: Command = { version: 1, kind: 'reversal', id: id('11'), date: currentDay(),
  note: 'private correction note', originalId: original.id }

function database() {
  const page = vi.fn(async () => ({ through: '2', nextCursor: null, records: [
    { revision: '1', digest: 'f'.repeat(64), entry: post(original) },
    { revision: '2', digest: 'a'.repeat(64), entry: post(reversal, post(original)) },
  ] }))
  const write = vi.fn()
  return { db: { page, write } as unknown as DailyLedgerDatabase, page, write }
}

it('rejects arbitrary audit claims; ordinary ledger grant never implies protected access', () => {
  expect(centralDailyAuditGrant(audit, owner)).toEqual(grant)
  for (const claim of [null, {}, { ...audit, ownerId: foreign }, { ...audit, tier: 'Plus' },
    { ...audit, capability: 'webLedger' }, { ...audit, certified: false },
    { ...audit, active: false }, { ...audit, role: 'user' },
    { ...audit, version: 'orbis.daily-ledger.web.v1' }]) {
    expect(centralDailyAuditGrant(claim, owner)).toBeUndefined()
  }
  expect(dailyWebInput({ action: 'audit', after: '0' })).toBe(true)
  for (const input of [{ action: 'audit', after: '1' }, { action: 'audit', after: '0', owner },
    { action: 'audit', after: '01' }, { action: 'audit', after: '3', through: '2' }]) {
    expect(dailyWebInput(input)).toBe(false)
  }
})

it('Central verifies a separate, owner-scoped audit grant only through service-key path', async () => {
  const fetchImpl = vi.fn<typeof fetch>(async () => Response.json({
    version: 'orbis.customer.v1', customer: { orbisIdentityId: owner, displayId: 'ORB-U-23456789' },
    dailyLedgerAudit: audit,
  }))
  const verify = createCentralVerifier({ baseUrl: 'https://central.example', verificationKey: 'synthetic-server-key',
    dailyLedgerCapability: true, fetchImpl })
  expect((await verify('signed-token'))?.dailyLedgerAudit).toEqual(grant)
  expect(fetchImpl).toHaveBeenCalledWith('https://central.example/api/v1/service/customer/session?product=orbis-khata', expect.anything())
  const publicVerify = createCentralVerifier({ baseUrl: 'https://central.example', fetchImpl })
  expect((await publicVerify('signed-token'))?.dailyLedgerAudit).toBeUndefined()
})

it('fail-closed audit access: no separate grant, revoked, wrong owner, and test sessions avoid DB reads', async () => {
  const { db, page, write } = database()
  for (const claimant of [
    { orbisIdentityId: owner, dailyLedgerTestSession: true as const },
    { orbisIdentityId: owner, dailyLedger: { ...grant, grants: ['webLedger' as const] } },
    { orbisIdentityId: owner, dailyLedgerAudit: { ...grant, active: false } },
    { orbisIdentityId: foreign, dailyLedgerAudit: grant },
  ]) {
    await expect(executeDailyLedgerWeb(db, claimant, { action: 'audit', after: '0' }, currentDay))
      .rejects.toMatchObject({ status: 403, code: 'DAILY_AUDIT_FORBIDDEN' } satisfies Partial<GatewayRejection>)
  }
  expect(page).not.toHaveBeenCalled()
  expect(write).not.toHaveBeenCalled()
})

it('returns only immutable bounded metadata, with owner-derived scope and stable raw revision cursor', async () => {
  const { db, page, write } = database()
  const result = await executeDailyLedgerWeb(db, principal, { action: 'audit', after: '0' }, currentDay)
  expect(page).toHaveBeenCalledWith(owner, '0', undefined)
  expect(result).toEqual({ through: '2', nextCursor: null, records: [
    { revision: '2', operationId: reversal.id, date: currentDay(), kind: 'reversal', references: [original.id] },
  ] })
  expect(JSON.stringify(result)).not.toContain('2500')
  expect(JSON.stringify(result)).not.toContain('private')
  expect(write).not.toHaveBeenCalled()
  const paged = { ...db, page: vi.fn(async () => ({ through: '25', nextCursor: '20', records: [] })) }
  expect(await executeDailyLedgerWeb(paged, principal, { action: 'audit', after: '0' }, currentDay))
    .toEqual({ through: '25', nextCursor: '20', records: [] })
  await expect(executeDailyLedgerWeb(db, principal, { action: 'audit', after: '0', owner: foreign }, currentDay))
    .rejects.toMatchObject({ status: 400 })
})
