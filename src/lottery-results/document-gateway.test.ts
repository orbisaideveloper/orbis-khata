import { afterEach, expect, it, vi } from 'vitest'
import { createDocumentGateway } from './document-gateway'
afterEach(() => vi.useRealTimers())
it('allows anonymous viewers only public selected-draw PDF metadata, never the private dataset', async () => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-21T12:00:00Z'))
  const document = vi.fn(async () => ({ date: '2026-11-20', slot: '6pm', sambadUrl: 'https://sambad.com/draw.pdf', prizes: ['private'] }))
  const handler = createDocumentGateway({ origins: ['https://app.test'], document })
  const request = (body: object, origin='https://app.test') => new Request('https://data.test/document', { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const response = await handler(request({ date: '2026-11-20', slot: '6pm' }))
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ date: '2026-11-20', slot: '6pm', sambadUrl: 'https://sambad.com/draw.pdf' })
  expect((await handler(request({ date: '2000-01-01', slot: '6pm' }))).status).toBe(400)
  expect((await handler(request({}, 'https://evil.test'))).status).toBe(403)
  document.mockRejectedValueOnce(new Error('TICKET_BUSY'))
  const busy = await handler(request({ date: '2026-11-20', slot: '6pm' }))
  expect(busy.status).toBe(429)
  expect(busy.headers.get('retry-after')).toBe('30')
})

it('advertises allowed document preflight without resolving a draw; rejects unsupported methods and media',async()=>{
 const document=vi.fn(async()=>({date:'2026-11-20',slot:'6pm',sambadUrl:null}))
 const handler=createDocumentGateway({origins:['https://app.test'],document})
 const allowed={'origin':'https://app.test'}
 const req=(method:string,headers:HeadersInit={})=>new Request('https://data.test/document',{method,headers})
 const preflight=await handler(req('OPTIONS',allowed))
 expect(preflight.status).toBe(204)
 expect(preflight.headers.get('access-control-allow-origin')).toBe(allowed.origin)
 expect((await handler(req('GET',allowed))).status).toBe(405)
 expect((await handler(req('POST',allowed))).status).toBe(415)
 expect((await handler(req('POST'))).status).toBe(403)
 expect(document).not.toHaveBeenCalled()
})

it('returns unavailable without a throttle hint or leaking the internal provider error',async()=>{
 vi.useFakeTimers({toFake:['Date']})
 vi.setSystemTime(new Date('2026-11-21T12:00:00Z'))
 const warning=vi.spyOn(console,'warn').mockImplementation(()=>{})
 try {
  const document=vi.fn().mockRejectedValueOnce(new Error('private provider failure')).mockRejectedValueOnce('not-an-error')
  const handler=createDocumentGateway({origins:['https://app.test'],document})
  for(let i=0;i<2;i++){
   const request=new Request('https://data.test/document',{method:'POST',headers:{origin:'https://app.test','content-type':'application/json'},body:JSON.stringify({date:'2026-11-20',slot:'6pm'})})
   const result=await handler(request)
   expect(result.status).toBe(503)
   expect(result.headers.get('retry-after')).toBeNull()
   expect(await result.json()).toEqual({code:'DOCUMENT_UNAVAILABLE'})
  }
  expect(document).toHaveBeenCalledTimes(2)
  expect(JSON.stringify(warning.mock.calls)).not.toContain('private provider failure')
 } finally { warning.mockRestore() }
})
