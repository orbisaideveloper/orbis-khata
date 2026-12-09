import { businessRejectionConfirmed } from './business-accounts'
// @vitest-environment node
import 'fake-indexeddb/auto'
import { expect, it, vi } from 'vitest'
import { recoverBusinessIntent, validateBusinessIntent } from './business-intent'
import { browserBusinessIntents } from './browser-business-intents'
import type { BusinessCash } from './journal'

const ownerA = '10000000-0000-4000-8000-000000000001'
const ownerB = '10000000-0000-4000-8000-000000000002'
const cash = (id = crypto.randomUUID()): BusinessCash => ({
  id, version: 1, kind: 'businessCash', date: '2026-12-08', partyId: ownerA, categoryId: ownerB,
  direction: 'receive', amountMinor: '250', note: 'Synthetic same-value receipt',
})

it('persists before posting, isolates owners, and never merges independent equal-value intents', async () => {
  const a = browserBusinessIntents(ownerA), b = browserBusinessIntents(ownerB)
  const first = cash(), second = cash()
  const winners = await Promise.all([a.stage({command:first}), a.stage({command:second})])
  expect(winners.filter(Boolean)).toHaveLength(1)
  const [kept, separate] = winners[0] ? [first, second] : [second, first]
  expect(await browserBusinessIntents(ownerA).read()).toEqual({command: validateBusinessIntent({command:kept}).command})
  expect(await b.read()).toBeUndefined()
  await a.clear(separate.id)
  expect((await a.read())?.command.id).toBe(kept.id)
  const live = recoverBusinessIntent(a)
  live.acknowledge(kept.id)
  expect((await recoverBusinessIntent(a).read())?.command.id).toBe(kept.id)
  expect(await live.read()).toBeUndefined()
  expect(await a.stage({command:separate})).toBe(true)
  expect((await a.read())?.command.id).toBe(separate.id)
  await a.clear(separate.id)
})

it('rejects a mismatched correction without modifying a pending intent', async () => {
  const port = browserBusinessIntents(ownerA)
  const command = {...cash(), correctionOf: crypto.randomUUID()}
  const reversal = {version:1, kind:'reversal', id:crypto.randomUUID(), originalId:command.correctionOf,
    date:command.date, note:''} as const
  await expect(port.stage({command,correction:{reversal,replacement:cash()}})).rejects.toThrow()
  expect(await port.stage({command,correction:{reversal,replacement:command}})).toBe(true)
  expect((await port.read())?.correction?.reversal.id).toBe(reversal.id)
  await port.clear(command.id)
})

it('unblocks only a known refusal with neither ID posted in a readable journal', async () => {
  const command = cash()
  const reversal = {...cash()}
  const correction = {replacement:command,reversal}
  const refusal = new Error('DAILY_REFERENCE_INVALID')
  const empty = async () => []
  expect(await businessRejectionConfirmed(refusal, command, correction, empty)).toBe(true)
  expect(await businessRejectionConfirmed(refusal, command, correction, empty, true)).toBe(false)
  expect(await businessRejectionConfirmed(Object.assign(refusal, {status:503}), command, correction, empty, true)).toBe(false)
  expect(await businessRejectionConfirmed(Object.assign(refusal, {status:422}), command, correction, empty, true)).toBe(true)
  expect(await businessRejectionConfirmed(refusal, command, correction, async () => [{command}])).toBe(false)
  expect(await businessRejectionConfirmed(refusal, command, correction, async () => [{command:reversal}])).toBe(false)
  expect(await businessRejectionConfirmed(refusal, command, correction, async () => { throw Error('offline') })).toBe(false)
  expect(await businessRejectionConfirmed(Error('timeout'), command, correction, async () => [])).toBe(false)
})

it('rejects a malformed scope or a cash correction without its reversal before staging', async () => {
  const valid = cash()
  await expect(browserBusinessIntents('invalid-owner').stage({command:valid})).rejects.toThrow('DAILY_SCOPE_INVALID')
  const port = browserBusinessIntents(ownerA)
  await expect(port.stage({command:{...valid,correctionOf:cash().id}})).rejects.toThrow('DAILY_BUSINESS_INTENT_INVALID')
  expect(await port.read()).toBeUndefined()
})

it.each([401,409,500])('does not clear the durable intent based on an ambiguous HTTP %d refusal', async status => {
  const list = async () => { throw new Error('Must not check journal for an inconclusive refusal') }
  const reason = Object.assign(Error('DAILY_REFERENCE_INVALID'), {status})
  expect(await businessRejectionConfirmed(reason, cash(), undefined, list, true)).toBe(false)
})

it('requires a readable owner-local journal with no receipt for HTTP 400', async () => {
  const command = cash()
  const reason = Object.assign(Error('DAILY_REFERENCE_INVALID'), {status:400})
  const other = cash()
  expect(await businessRejectionConfirmed(reason, command, undefined, async () => [{command:other}], true)).toBe(true)
  expect(await businessRejectionConfirmed(reason, command, undefined, async () => [{command}], true)).toBe(false)
  expect(await businessRejectionConfirmed(reason, command, undefined, async () => { throw Error('journal unreadable') }, true)).toBe(false)
})

it.each([
  { label: 'native IndexedDB error', error: new DOMException('Database unavailable', 'UnknownError') },
  { label: 'missing IndexedDB error', error: null },
])('fails closed on $label without losing the staged intent', async ({error}) => {
  const port = browserBusinessIntents(ownerA)
  const command = cash()
  expect(await port.stage({command})).toBe(true)
  const request = {error, onerror: () => {}, onsuccess: () => {}}
  const open = vi.spyOn(indexedDB, 'open').mockImplementationOnce(() => {
    queueMicrotask(() => request.onerror())
    return request as unknown as IDBOpenDBRequest
  })
  try {
    const read = port.read()
    if (error) await expect(read).rejects.toBe(error)
    else await expect(read).rejects.toMatchObject({ message: 'DAILY_BUSINESS_INTENT_STORAGE' })
    expect((await port.read())?.command.id).toBe(command.id)
  } finally {
    open.mockRestore()
    await port.clear(command.id)
  }
})
