import { expect, it, vi } from 'vitest'
import { createKhataDataClient } from '../accounting/api'
import { runLottery } from '../lottery/service'
import { emptyDeviceLocalSnapshot } from '../demo/store'
import { lotteryStateKey, stageLotteryPull } from './lottery-transfer'

const actor = '01234567-89ab-7def-8123-456789abcdef'
const payload = (state: unknown) => ({ version: 1, actor, state })
async function firstState() {
  return (await runLottery({}, { method: 'createOrganization', payload: { name: 'Test' }, operationId: crypto.randomUUID() }, actor)).state
}

it('imports, advances, and repeats without changing Khata records or duplicating Lottery rows', async () => {
  const first = await firstState()
  const current = { ...emptyDeviceLocalSnapshot(), companies: [{ id: 'khata', name: 'Local' }] }
  const imported = await stageLotteryPull(current, actor, payload(first))
  const second = structuredClone(first)
  second.foundationAccountingOrganization[0].name = 'Updated on web'
  const updated = await stageLotteryPull(imported.snapshot, actor, payload(second))
  expect(updated.snapshot.companies).toEqual(current.companies)
  expect(updated.snapshot.workspaceEvents[lotteryStateKey].result).toEqual(second)
  expect((await stageLotteryPull(updated.snapshot, actor, payload(second))).changed).toBe(false)
})

it('preserves unsynced local changes and rejects a foreign actor or invalid record set', async () => {
  const first = await firstState()
  const imported = await stageLotteryPull(emptyDeviceLocalSnapshot(), actor, payload(first))
  const edited = structuredClone(imported.snapshot)
  edited.workspaceEvents[lotteryStateKey].result = { ...first, foundationLotteryPayment: [{ id: 'local' }] }
  await expect(stageLotteryPull(edited, actor, payload(first))).rejects.toThrow('LOTTERY_SYNC_LOCAL_CONFLICT')
  await expect(stageLotteryPull(edited, 'other', payload(first))).rejects.toThrow('LOTTERY_EXPORT_INVALID')
  await expect(stageLotteryPull(edited, actor, payload({ unknown: [] }))).rejects.toThrow('LOTTERY_EXPORT_INVALID')
})

it('transfers real sale, split receipt and ledger projections without changing their totals', async () => {
  let state = await firstState()
  const org = state.foundationAccountingOrganization[0].id
  const run = async (method: string, payload: Record<string, unknown>) => {
    const answer = await runLottery(state, { method, payload, operationId: crypto.randomUUID() }, actor)
    state = answer.state
    return answer.result as Record<string, any>
  }
  const party = await run('createParty', { organizationId: org, name: 'Synthetic seller', partyType: 'SELLER', ticketRatePaise: '1000' })
  const stockist = await run('createParty', { organizationId: org, name: 'Synthetic stockist', partyType: 'STOCKIST', ticketRatePaise: '1000' })
  await run('saveDailyStockistEntry', { organizationId: org, partyId: stockist.id, occurredAt: '2026-11-01', purchaseQuantity: '20', morningReturnQuantity: '0', dayReturnQuantity: '0', eveningReturnQuantity: '0', commissionPaise: '0' })
  await run('recordSale', { organizationId: org, partyId: party.id, occurredAt: '2026-11-01', dispatchQuantity: '10', morningReturnQuantity: '0', dayReturnQuantity: '0', eveningReturnQuantity: '0', commissionPaise: '0' })
  await run('recordPayment', { organizationId: org, partyId: party.id, occurredAt: '2026-11-01', direction: 'RECEIPT', totalAmountPaise: '6000', methodSplit: { cashPaise: '4000', bankPaise: '1000', pwtPaise: '1000' } })
  const before = await run('getWorkspace', { organizationId: org })
  const imported = await stageLotteryPull(emptyDeviceLocalSnapshot(), actor, payload(state))
  const local = imported.snapshot.workspaceEvents[lotteryStateKey].result
  const after = await runLottery(local, { method: 'getWorkspace', payload: { organizationId: org } }, actor)
  expect(after.result).toEqual(before)
  expect(before.payments).toHaveLength(1)
})

it('rejects duplicate IDs, broken relations and incompatible scalar data before staging', async () => {
  const state = await firstState()
  const original = state.foundationAccountingOrganization[0]
  for (const change of [
    { ...state, foundationAccountingOrganization: [original, original] },
    { ...state, foundationAccountingOrganization: [{ ...original, name: 12 }] },
    { ...state, foundationAccountingOrganization: [{ id: 'missing-fields' }] },
  ]) {
    await expect(stageLotteryPull(emptyDeviceLocalSnapshot(), actor, payload(change))).rejects.toThrow()
  }
})

it('establishes a baseline for identical legacy data while retaining local receipts', async () => {
  const first = await firstState()
  const current = emptyDeviceLocalSnapshot()
  current.workspaceEvents[lotteryStateKey] = { payload: '', result: first }
  current.workspaceEvents['android-lottery:receipt:old'] = { payload: 'local', result: { id: 'receipt' } }
  const matched = await stageLotteryPull(current, actor, payload(first))
  expect(matched.changed).toBe(false)
  expect(matched.snapshot.workspaceEvents['android-lottery:receipt:old']).toEqual(current.workspaceEvents['android-lottery:receipt:old'])
  expect(matched.snapshot.workspaceEvents['web-lottery-sync:baseline']).toBeDefined()
})

it('retains the exact legacy UTF-16 digest despite changed key/row insertion order', async () => {
  const state = await firstState()
  const org = state.foundationAccountingOrganization[0]
  // Mixed-case/non-ASCII keys distinguish byte-stable order from locale collation.
  Object.assign(org, { Z: 'last in locale', a: 'first in locale', 'é': 'accent', '😀': 'supplementary' })
  const legacyText = (value: unknown): string => {
    if (Array.isArray(value)) return '[' + value.map(legacyText).join(',') + ']'
    if (value && typeof value === 'object') {
      const object = value as Record<string, unknown>
      return '{' + Object.keys(object).sort((a, b) => Number(a > b) - Number(a < b)).map(key => JSON.stringify(key) + ':' + legacyText(object[key])).join(',') + '}'
    }
    return JSON.stringify(value) ?? 'null'
  }
  const normalized = Object.fromEntries(Object.entries(state).filter(([, rows]) => Array.isArray(rows) && rows.length))
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(legacyText(normalized)))), byte => byte.toString(16).padStart(2, '0')).join('')
  const current = emptyDeviceLocalSnapshot()
  current.workspaceEvents[lotteryStateKey] = { payload: '', result: state }
  current.workspaceEvents['web-lottery-sync:baseline'] = { payload: '', result: { digest, syncedAt: 'legacy' } }
  const changed = structuredClone(state)
  changed.foundationAccountingOrganization[0] = Object.fromEntries(Object.entries(org).reverse())
  changed.foundationAccountingOrganization[0].name = 'Updated safely'
  const imported = await stageLotteryPull(current, actor, payload(changed))
  expect(imported.changed).toBe(true)
  expect(imported.snapshot.workspaceEvents[lotteryStateKey].result).toEqual(changed)
  expect((await stageLotteryPull(imported.snapshot, actor, payload(changed))).changed).toBe(false)
})


it('preserves exact counts, descending export order and independent ledger totals at the supported response boundary', async () => {
  let state = await firstState()
  const organizationId = state.foundationAccountingOrganization[0].id
  const run = async (method: string, input: Record<string, unknown>) => {
    const result = await runLottery(state, { method, payload: { organizationId, ...input }, operationId: crypto.randomUUID() }, actor)
    state = result.state
    return result.result
  }
  const seller = await run('createParty', { name: 'Seller test row', partyType: 'SELLER', ticketRatePaise: '1000' })
  await run('recordStockMovement', { type: 'RECEIPT', quantity: 25 })
  await run('recordSale', { partyId: seller.id, occurredAt: '2026-11-18', dispatchQuantity: '10',
    morningReturnQuantity: '0', dayReturnQuantity: '0', eveningReturnQuantity: '0', commissionPaise: '0' })
  await run('recordPayment', { partyId: seller.id, occurredAt: '2026-11-18', direction: 'RECEIPT',
    totalAmountPaise: '3500', methodSplit: { cashPaise: '3000', pwtPaise: '500' } })
  const original = state.foundationAccountingParty[0]
  const parties = (count: number) => Array.from({ length: count }, (_, index) => {
    const ordinal = String(count - index).padStart(12, '0')
    return { ...original, id: '22222222-2222-4222-8222-' + ordinal, name: 'Synthetic export seller ' + ordinal, uniqueCode: 'seller-code-' + ordinal }
  })
  const withParties = (count: number) => ({ ...state, foundationAccountingParty: [original, ...parties(count)] })
  const remoteState = withParties(1500)
  const responseBody = JSON.stringify({data:payload(remoteState)})
  const limit = 2_000_000
  expect(responseBody.length).toBeLessThan(limit)
  // JSON whitespace is not a record. Test the exact transport boundary separately
  // from the below/above-limit populated export sizes.
  const acceptedBody = responseBody.padEnd(limit, ' ')
  const oversizedBody = JSON.stringify({data:payload(withParties(6000))})
  expect(oversizedBody.length).toBeGreaterThan(limit)
  const fetchImpl = async () => new Response(acceptedBody)
  const request = createKhataDataClient({ url: 'https://data.example.test', token: async () => 'synthetic-token', fetchImpl })
  const received = await request('lottery-export', {})
  const first = await stageLotteryPull(emptyDeviceLocalSnapshot(), actor, received)
  const restored = first.snapshot.workspaceEvents[lotteryStateKey].result as typeof remoteState
  expect(restored).toEqual(remoteState)
  expect(restored.foundationAccountingParty).toHaveLength(1501)
  expect(new Set(restored.foundationAccountingParty.map((party: {id: string})=> party.id)).size).toBe(1501)
  expect(restored.foundationAccountingParty.at(1)?.id).toBe('22222222-2222-4222-8222-000000001500')
  expect(restored.foundationAccountingParty.at(-1)?.id).toBe('22222222-2222-4222-8222-000000000001')
  const read = await runLottery(restored, { method: 'getWorkspace', payload: { organizationId } }, actor)
  expect(read.result.sales).toHaveLength(1)
  expect(read.result.payments).toHaveLength(1)
  expect(read.result.summary.methodBalances).toMatchObject({ cashPaise:'3000', bankPaise:'0', pwtPaise:'500' })
  expect((await stageLotteryPull(first.snapshot, actor, received)).changed).toBe(false)

  const reject = (body: string) => createKhataDataClient({
    url:'https://data.example.test', token:async()=> 'synthetic-token', fetchImpl: async()=>new Response(body)
  })('lottery-export', {})
  await expect(reject(acceptedBody + ' ')).rejects.toThrow('KHATA_DATA_RESPONSE_INVALID')
  await expect(reject(oversizedBody)).rejects.toThrow('KHATA_DATA_RESPONSE_INVALID')
  await expect(stageLotteryPull(first.snapshot, 'another-owner', received)).rejects.toThrow('LOTTERY_EXPORT_INVALID')
})

it('discards an interrupted whole export and retries with a complete fresh snapshot', async () => {
  const original = await firstState()
  const snapshot = emptyDeviceLocalSnapshot()
  const controller = new AbortController()
  const deadline = vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(controller.signal)
  let attempts = 0
  const request = createKhataDataClient({url:'https://data.example.test',token:async()=> 'synthetic-token',
    fetchImpl: async (_url, init) => {
      if (++attempts !== 1) return Response.json({data:payload(original)})
      expect(init?.signal).toBe(controller.signal)
      const stream = new ReadableStream<Uint8Array>({
        start(reader) {
          reader.enqueue(new TextEncoder().encode('{"data":{"version":1,'))
          init?.signal?.addEventListener('abort',()=>reader.error(init.signal?.reason),{once:true})
          controller.abort(new DOMException('synthetic timeout','TimeoutError'))
        }
      })
      return new Response(stream)
    }
  })
  try {
    await expect(request('lottery-export', {})).rejects.toMatchObject({name:'TimeoutError'})
    expect(deadline).toHaveBeenNthCalledWith(1, 15_000)
    expect(snapshot.workspaceEvents).toEqual({})
    const complete = await request('lottery-export', {})
    const restored = await stageLotteryPull(snapshot,actor,complete)
    expect(attempts).toBe(2)
    expect(restored.snapshot.workspaceEvents[lotteryStateKey].result).toEqual(original)
  } finally { deadline.mockRestore() }
})

it('cancels an over-limit Lottery export without reading the remainder and allows a fresh complete retry', async () => {
  const original = await firstState()
  const encoder = new TextEncoder()
  const body = JSON.stringify({data:payload(original)})
  const chunks = [encoder.encode(body.padEnd(2_000_000, ' ')), encoder.encode(' '), encoder.encode(' ')]
  let pulls = 0
  const cancel = vi.fn(() => new Promise<void>(() => {}))
  const stream = new ReadableStream<Uint8Array>({
    pull(reader) {
      const chunk = chunks[pulls++]
      if (chunk) reader.enqueue(chunk)
      else reader.close()
    },
    cancel,
  }, { highWaterMark: 0 })
  const fetchImpl = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(stream))
    .mockResolvedValueOnce(Response.json({data:payload(original)}))
  const request = createKhataDataClient({url:'https://data.example.test', token:async()=> 'synthetic-token', fetchImpl})
  await expect(request('lottery-export', {})).rejects.toThrow('KHATA_DATA_RESPONSE_INVALID')
  expect(pulls).toBe(2)
  expect(cancel).toHaveBeenCalledOnce()
  expect(stream.locked).toBe(false)
  const result = await request('lottery-export', {})
  const imported = await stageLotteryPull(emptyDeviceLocalSnapshot(), actor, result)
  expect(imported.snapshot.workspaceEvents[lotteryStateKey].result).toEqual(original)
})

it('retains the Lottery export UTF-16 limit when UTF-8 text is split across response chunks', async () => {
  const text = 'অ'.repeat(20) + '😀'
  const body = JSON.stringify({data:text}).padEnd(2_000_000, ' ')
  const encoder = new TextEncoder()
  const split = encoder.encode('{"data":"').length + 1
  const response = (input: string) => {
    const bytes = encoder.encode(input)
    return new Response(new ReadableStream<Uint8Array>({
      start(reader) {
        reader.enqueue(bytes.slice(0, split))
        reader.enqueue(bytes.slice(split))
        reader.close()
      },
    }))
  }
  const fetchImpl = vi.fn<typeof fetch>()
    .mockImplementationOnce(async () => response(body))
    .mockImplementationOnce(async () => response(body + ' '))
  const request = createKhataDataClient({url:'https://data.example.test', token:async()=> 'synthetic-token', fetchImpl})
  expect(encoder.encode(body).byteLength).toBeGreaterThan(body.length)
  await expect(request('lottery-export', {})).resolves.toBe(text)
  await expect(request('lottery-export', {})).rejects.toThrow('KHATA_DATA_RESPONSE_INVALID')
})

it('matches Response.text for a split UTF-8 BOM, invalid bytes, and a null Lottery export body', async () => {
  const encoder = new TextEncoder()
  const chunks = [new Uint8Array([0xef]), new Uint8Array([0xbb, 0xbf]), encoder.encode('{"data":"'),
    new Uint8Array([0xe0, 0x80]), encoder.encode('"}')]
  const response = () => new Response(new ReadableStream<Uint8Array>({
    start(reader) {
      for (const chunk of chunks) reader.enqueue(chunk)
      reader.close()
    },
  }))
  const fetchImpl = vi.fn<typeof fetch>().mockImplementationOnce(async () => response())
    .mockResolvedValueOnce(new Response(null))
  const request = createKhataDataClient({url:'https://data.example.test', token:async()=> 'synthetic-token', fetchImpl})
  expect(await request('lottery-export', {})).toBe(JSON.parse(await response().text()).data)
  await expect(request('lottery-export', {})).rejects.toThrow(SyntaxError)
})

it('bounds the decoder input even when the export stream delivers one oversized chunk', async () => {
  const decode = vi.spyOn(TextDecoder.prototype, 'decode')
  const text = 'অ'.repeat(2_000_001)
  const bytes = new TextEncoder().encode(JSON.stringify({data:text}))
  const cancel = vi.fn()
  const stream = new ReadableStream<Uint8Array>({
    start(reader) { reader.enqueue(bytes) },
    cancel,
  })
  const request = createKhataDataClient({ url:'https://data.example.test', token:async()=> 'synthetic-token',
    fetchImpl: async()=>new Response(stream) })
  try {
    await expect(request('lottery-export', {})).rejects.toThrow('KHATA_DATA_RESPONSE_INVALID')
    expect(decode.mock.calls.length).toBeGreaterThan(1)
    expect(Math.max(...decode.mock.calls.map(([input]) => input?.byteLength ?? 0))).toBeLessThanOrEqual(64 * 1024)
    expect(cancel).toHaveBeenCalledOnce()
    expect(stream.locked).toBe(false)
  } finally { decode.mockRestore() }
})
