import { afterEach, expect, it, vi } from 'vitest'
import { createKhataDataClient } from './api'
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.resetModules(); localStorage.clear() })
it.each(['http://data.example', 'https://u@data.example', 'https://:p@data.example', 'https://data.example/?x=1', 'https://data.example/#x'])('rejects unsafe data URL %s', url => {
  expect(() => createKhataDataClient({ url, token: async () => 'token' })).toThrow('KHATA_DATA_ENDPOINT_INVALID')
})
it('rejects oversized responses and preserves only string database error codes', async () => {
  const fetchImpl = vi.fn().mockResolvedValueOnce(new Response('x'.repeat(2000001))).mockResolvedValueOnce(Response.json({ code: 'P0001' }, { status: 422 })).mockResolvedValueOnce(Response.json({ code: 3 }, { status: 500 }))
  const request = createKhataDataClient({ url: 'https://data.example', token: async () => 'token', fetchImpl })
  await expect(request('companies', {})).rejects.toThrow('KHATA_DATA_RESPONSE_INVALID')
  await expect(request('companies', {})).rejects.toMatchObject({ code: 'P0001' })
  await expect(request('companies', {})).rejects.toMatchObject({ code: undefined })
})
it('routes all product operations to its own gateway and strips client-supplied ownership', async () => {
  vi.resetModules(); vi.stubEnv('VITE_KHATA_DATA_URL', 'https://data.example/khata')
  const accessToken = vi.fn().mockResolvedValue('central.token')
  vi.doMock('../auth/client', () => ({ authClient: { central: { accessToken } } }))
  const fetcher = vi.fn().mockImplementation(async () => Response.json({ data: [] })); vi.stubGlobal('fetch', fetcher)
  const api = await import('./api')
  await api.companies('ignored-owner')
  await api.createRecord('khata_companies', { id: 'c', name: 'Shop', owner_id: 'forged' })
  await api.report('c', '2026-01-01', '2026-01-31', '', 0)
  await api.report('c', '2026-01-01', '2026-01-31', 'p', 50)
  await api.post({ id: 'v', company: 'c', party: 'p', kind: 'sale', date: '2026-01-01', amount: '100', method: 'cash', reference: '', note: '', reverses: null })
  expect(fetcher.mock.calls.map(call => JSON.parse(call[1].body).operation)).toEqual(['companies', 'create', 'report', 'report', 'post'])
  expect(JSON.parse(fetcher.mock.calls[1][1].body).input.row).toEqual({ id: 'c', name: 'Shop' })
  expect(JSON.parse(fetcher.mock.calls[2][1].body).input.party).toBeNull()
  expect(JSON.parse(fetcher.mock.calls[3][1].body).input.party).toBe('p')
  expect(fetcher.mock.calls.every(call => call[0] === 'https://data.example/khata')).toBe(true)
  expect(accessToken).toHaveBeenCalledTimes(5)
  vi.doUnmock('../auth/client')
})
it('does not issue gateway requests when either its endpoint or account is unconfigured', async () => {
  const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher)
  vi.resetModules(); vi.stubEnv('VITE_KHATA_DATA_URL', '')
  await expect((await import('./api')).companies('u')).rejects.toThrow('KHATA_DATA_NOT_CONFIGURED')
  vi.resetModules(); vi.stubEnv('VITE_KHATA_DATA_URL', 'https://data.example')
  vi.doMock('../auth/client', () => ({ authClient: null }))
  await expect((await import('./api')).companies('u')).rejects.toThrow('KHATA_DATA_NOT_CONFIGURED')
  expect(fetcher).not.toHaveBeenCalled(); vi.doUnmock('../auth/client')
})

it('reads cloud companies with the matching ORBIS session only', async () => {
  vi.resetModules()
  vi.stubEnv('VITE_KHATA_DATA_URL', 'https://data.example/khata')
  const getSession = vi.fn().mockResolvedValue({ data: { session: { user: { id: 'actor' }, access_token: 'bound.token' } } })
  vi.doMock('../auth/client', () => ({ authClient: { auth: { getSession } } }))
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ data: [{ id: 'cloud-company', name: 'Cloud' }] }))
    .mockResolvedValueOnce(Response.json({ data: [{ id: 'invalid' }] }))
  vi.stubGlobal('fetch', fetcher)
  try {
    const { readOnlineCompanies } = await import('./api')
    await expect(readOnlineCompanies('different')).rejects.toThrow('AUTH_REQUIRED')
    expect(fetcher).not.toHaveBeenCalled()
    await expect(readOnlineCompanies('actor')).resolves.toEqual([{ id: 'cloud-company', name: 'Cloud' }])
    expect(fetcher.mock.calls[0][1]).toMatchObject({ headers: { authorization: 'Bearer bound.token' } })
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toMatchObject({ operation: 'companies', input: {} })
    await expect(readOnlineCompanies('actor')).rejects.toThrow('KHATA_COMPANY_LIST_INVALID')
  } finally {
    vi.doUnmock('../auth/client')
  }
})

it('refuses to recover an original Daily Ledger receipt with a revoked, absent, or different account', async () => {
  vi.stubEnv('VITE_KHATA_DATA_URL','https://data.example/khata')
  const getSession=vi.fn()
  vi.doMock('../auth/client',()=>({authClient:{auth:{getSession}}}))
  const fetcher = vi.fn()
  vi.stubGlobal('fetch',fetcher)
  try {
    const {requestOnlineDailyLedger}=await import('./api')
    const input={action:'list',after:'0',businessAccounts:true}
    const valid={user:{id:'first-owner'},access_token:'first.synthetic'}
    for (const state of [
      {data:{session:null},error:null},
      {data:{session:valid},error:{code:'CUSTOMER_LOGIN_REQUIRED'}},
      {data:{session:{...valid,user:{id:'different-owner'}}},error:null},
      {data:{session:{...valid,access_token:''}},error:null},
    ]) {
      getSession.mockResolvedValueOnce(state)
      await expect(requestOnlineDailyLedger('first-owner',input)).rejects.toThrow('AUTH_REQUIRED')
    }
    expect(fetcher).not.toHaveBeenCalled()
    getSession.mockResolvedValue({data:{session:valid},error:null})
    fetcher.mockResolvedValueOnce(Response.json({code:'DAILY_REFERENCE_INVALID'},{status:422}))
    await expect(requestOnlineDailyLedger('first-owner',input)).rejects.toMatchObject({message:'DAILY_REFERENCE_INVALID',status:422})
    fetcher.mockResolvedValueOnce(Response.json({code:'NOT_DAILY_'},{status:503}))
    await expect(requestOnlineDailyLedger('first-owner',input)).rejects.toMatchObject({message:'KHATA_DATA_REQUEST_FAILED',status:503})
    expect(fetcher.mock.calls.every(call=>call[1].headers.authorization==='Bearer first.synthetic')).toBe(true)
  } finally {vi.doUnmock('../auth/client')}
})

it('never serves a previous token’s cached masters after an account switch or an older response completing', async () => {
  let token: string | null='old-owner'
  let finish:(value:Response)=>void=()=>{}
  const delayed=new Promise<Response>(resolve=>{finish=resolve})
  const fetchImpl=vi.fn<typeof fetch>()
    .mockReturnValueOnce(delayed)
    .mockResolvedValueOnce(Response.json({data:{company:'new'}}))
    .mockResolvedValueOnce(Response.json({data:{company:'new after expiry'}}))
  const client=createKhataDataClient({url:'https://data.example',token:async()=>token,fetchImpl})
  const first=client('masters',{company:'sample'})
  await vi.waitFor(()=>expect(fetchImpl).toHaveBeenCalledOnce())
  token='new-owner'
  const next=await client('masters',{company:'sample'})
  expect(next).toEqual({company:'new'})
  finish(Response.json({data:{company:'old'}}))
  await expect(first).resolves.toEqual({company:'old'})
  await expect(client('masters',{company:'sample'})).resolves.toEqual({company:'new'})
  expect(fetchImpl).toHaveBeenCalledTimes(2)
  token=null
  await expect(client('masters',{company:'sample'})).rejects.toThrow('AUTH_REQUIRED')
  token='new-owner'
  await expect(client('masters',{company:'sample'})).resolves.toEqual({company:'new after expiry'})
  expect(fetchImpl.mock.calls.map(([,opts]) => (opts?.headers as Record<string,string>).authorization))
    .toEqual(['Bearer old-owner','Bearer new-owner','Bearer new-owner'])
})
