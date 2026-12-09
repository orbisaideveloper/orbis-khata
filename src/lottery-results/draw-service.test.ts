import { expect, it, vi } from 'vitest'
import { createDrawService } from './draw-service'
import { drawFixture } from './draw.fixture'
import { normalizeDraw } from './draw-json'
const date = '2026-11-20', slot = '8pm'
it('reuses ready private JSON for any ticket without touching the provider', async () => {
  const fetchImpl = vi.fn<typeof fetch>()
  const rpc = vi.fn(async () => ({ state: 'ready', payload: normalizeDraw(drawFixture(), date, slot), pdf: 'https://sambad.com/draw.pdf' }))
  const load = createDrawService({ rpc, token: () => 'private', fetchImpl })
  expect((await load(date, slot)).draw.date).toBe(date)
  expect(fetchImpl).not.toHaveBeenCalled()
})
it('only the admitted lease fetches one full result, verifies PDF and commits private data', async () => {
  const rpc = vi.fn().mockResolvedValueOnce({ state: 'claim', lease: 'lease' }).mockResolvedValueOnce(true)
  const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ success: true, data: drawFixture() })).mockResolvedValueOnce(new Response('%PDF-fixture'))
  const result = await createDrawService({ rpc, fetchImpl, token: () => 'server-only-token' })(date, slot, true)
  expect(result.pdf).toBe('https://sambad.com/draw.pdf')
  expect(fetchImpl.mock.calls[0][0]).toContain('/v2/dear/result?')
  expect(fetchImpl.mock.calls[0][0]).not.toContain('/ticket/check')
  expect(JSON.stringify(rpc.mock.calls)).not.toContain('server-only-token')
  expect(rpc.mock.calls[1][1].p_payload.prizes).toHaveLength(6)
})
it('rejects concurrent waits and wrong/incomplete JSON without no-prize or leaked URLs', async () => {
  const fetchImpl = vi.fn<typeof fetch>()
  await expect(createDrawService({ rpc: async () => ({ state: 'wait' }), fetchImpl, token: () => '' })(date, slot)).rejects.toThrow('TICKET_BUSY')
  expect(fetchImpl).not.toHaveBeenCalled()
  const wrong = drawFixture(); wrong.slot = '6pm'
  for (const response of [Response.json({ success: true, data: wrong }), new Response('', { status: 429, headers: { 'retry-after': '60' } }), Response.json({ success: true, data: { ...drawFixture(), status: 'pending' } })]) {
    const rpc = vi.fn().mockResolvedValueOnce({ state: 'claim', lease: 'lease' }).mockResolvedValueOnce(true)
    const load = createDrawService({ rpc, fetchImpl: async () => response, token: () => 'private' })
    await expect(load(date, slot)).rejects.toThrow()
    expect(rpc.mock.calls[1][1].p_payload).toBeNull()
    expect(rpc.mock.calls[1][1].p_pdf).toBeNull()
  }
})
it('keeps valid JSON usable if the PDF is unavailable; a stale completion is never served', async () => {
  const rpc = vi.fn().mockResolvedValueOnce({ state: 'claim', lease: 'lease' }).mockResolvedValueOnce(true)
  const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ success: true, data: drawFixture() })).mockResolvedValueOnce(new Response('not a PDF'))
  expect((await createDrawService({ rpc, fetchImpl, token: () => 'private' })(date, slot)).draw.prizes).toHaveLength(6)
  expect(rpc.mock.calls[1][1].p_reason).toBe('PDF_PENDING')
  const stale = vi.fn().mockResolvedValueOnce({ state: 'claim', lease: 'lease' }).mockResolvedValueOnce(false)
  await expect(createDrawService({ rpc: stale, fetchImpl: async () => Response.json({ success: true, data: { ...drawFixture(), files: {} } }), token: () => 'private' })(date, slot)).rejects.toThrow('TICKET_BUSY')
})

it('reads a fragmented PDF signature and rejects a truncated stream', async () => {
  for (const chunks of [['%', 'P', 'D', 'F', '-'], ['%', 'P']]) {
    const rpc = vi.fn().mockResolvedValueOnce({ state: 'claim', lease: 'lease' }).mockResolvedValueOnce(true)
    const stream = new ReadableStream({ start(controller) {
      for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk))
      controller.close()
    } })
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ success: true, data: drawFixture() })).mockResolvedValueOnce(new Response(stream))
    const result = await createDrawService({ rpc, fetchImpl, token: () => 'private' })(date, slot, true)
    expect(result.pdf).toBe(chunks.length === 5 ? 'https://sambad.com/draw.pdf' : null)
    expect(result.draw.prizes).toHaveLength(6)
  }
})

it('returns a ready API result with no PDF when the stored PDF field is absent', async ()=>{
  const fetchImpl = vi.fn()
  const cached=normalizeDraw(drawFixture(),date,slot)
  const load=createDrawService({rpc:async ()=>({state:'ready',payload:cached}),token:()=>'',fetchImpl})
  await expect(load(date,slot)).resolves.toEqual({draw:cached,pdf:null})
  expect(fetchImpl).not.toHaveBeenCalled()
})
it.each([
  {status:401, reason:'PROVIDER_AUTH', wait:300},
  {status:403, reason:'PROVIDER_AUTH', wait:300},
  {status:429, reason:'PROVIDER_LIMIT', wait:300},
  {status:503, reason:'UPSTREAM_UNAVAILABLE', wait:30},
])('preserves the dated cached draw rather than treating provider status $status as no prize',async ({status,reason,wait})=>{
  const cached=normalizeDraw(drawFixture(),date,slot)
  const rpc=vi.fn().mockResolvedValueOnce({state:'claim',lease:'known',payload:cached}).mockResolvedValueOnce(true)
  const fetchImpl = vi.fn().mockResolvedValue(new Response(null,{status}))
  const load=createDrawService({rpc,fetchImpl,token:()=> 'fixture-only'})
  await expect(load(date,slot)).resolves.toEqual({draw:cached,pdf:null})
  expect(rpc).toHaveBeenNthCalledWith(2,'lottery_draw_finish',{p_date:date,p_slot:slot,p_lease:'known',p_payload:null,p_pdf:null,p_reason:reason,p_wait:wait})
})
it.each([' ','x'.repeat(4097)])('does not fetch when the configured provider credential is missing or oversized (%#)',async token=>{
  const rpc=vi.fn().mockResolvedValueOnce({state:'claim',lease:'known'}).mockResolvedValueOnce(true)
  const fetchImpl = vi.fn()
  await expect(createDrawService({rpc,fetchImpl,token:()=>token})(date,slot)).rejects.toThrow('TICKET_UNAVAILABLE')
  expect(fetchImpl).not.toHaveBeenCalled()
  expect(rpc.mock.calls[1][1]).toMatchObject({p_payload:null,p_reason:'PROVIDER_AUTH',p_wait:300})
})
it.each([
  new Response(null,{status:404}),
  new Response(null),
  new Response('%PDF-',{headers:{'content-length':'12000001'}}),
])('keeps valid results intact when PDF is missing, bodyless, or oversized (%#)',async pdfResponse=>{
  const rpc = vi.fn().mockResolvedValueOnce({state:'claim',lease:'known'}).mockResolvedValueOnce(true)
  const fetchImpl = vi.fn().mockResolvedValueOnce(Response.json({success:true,data:drawFixture()})).mockResolvedValueOnce(pdfResponse)
  const result=await createDrawService({rpc,fetchImpl,token:()=>'fixture-only'})(date,slot,true)
  expect(result).toEqual({draw:normalizeDraw(drawFixture(),date,slot),pdf:null})
  expect(rpc.mock.calls[1][1]).toMatchObject({p_reason:'PDF_PENDING',p_pdf:null})
})
