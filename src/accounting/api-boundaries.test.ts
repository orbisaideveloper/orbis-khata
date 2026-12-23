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
  vi.doMock('../auth/client', () => ({ authClient: { auth: { getSession, getRelaySession:getSession } } }))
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

it('loads the recent statement through the authenticated Android customer gateway', async () => {
  vi.stubEnv('VITE_KHATA_DATA_URL', 'https://data.example/khata')
  const getSession = vi.fn().mockResolvedValue({
    data: { session: { user: { id: 'recipient' }, access_token: 'recipient.synthetic' } }, error: null,
  })
  vi.doMock('../auth/client', () => ({ authClient: { auth: { getSession, getRelaySession:getSession } } }))
  const fetcher = vi.fn().mockResolvedValue(Response.json({ data: { rows: [] } }))
  vi.stubGlobal('fetch', fetcher)
  try {
    const { requestOnlineCustomerView } = await import('./api')
    const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    await expect(requestOnlineCustomerView('another-recipient', { action: 'recent-statement', id })).rejects.toThrow('AUTH_REQUIRED')
    await expect(requestOnlineCustomerView('recipient', { action: 'revoke', id })).rejects.toThrow('KHATA_CUSTOMER_ACTION_INVALID')
    expect(fetcher).not.toHaveBeenCalled()
    await expect(requestOnlineCustomerView('recipient', { action: 'recent-statement', id })).resolves.toEqual({ rows: [] })
    expect(fetcher).toHaveBeenCalledOnce()
    expect(fetcher.mock.calls[0][1].headers.authorization).toBe('Bearer recipient.synthetic')
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toMatchObject({
      operation: 'party-sharing', input: { action: 'recent-statement', id },
    })
  } finally {
    vi.doUnmock('../auth/client')
  }
})

it('limits Android QA to the exact accepted outgoing Lottery statement, never a cloud book', async () => {
  const sender = '11111111-1111-4111-8111-111111111111'
  const viewer = '55555555-5555-4555-8555-555555555555'
  const id = '22222222-2222-4222-8222-222222222222'
  const company = '33333333-3333-4333-8333-333333333333'
  const party = '44444444-4444-4444-8444-444444444444'
  const recipient = 'ORB-U-ABCDEFGH'
  const scope = { module: 'lottery' as const, company, party, companyName: 'Test account', partyName: 'Test seller' }
  const link = { ...scope, id, recipient, outgoing: true, status: 'accepted', revision: 0, acknowledged: 0, resync: false }
  const patch = { scope, reset: true, upsert: [], remove: [] }
  const publish = { action: 'publish' as const, id, base: 0, patch }
  const getSession = vi.fn().mockResolvedValue({ data: { session: { user: { id: sender }, access_token: 'qa-fixture' } } })
  vi.doMock('../native-local/route', () => ({ androidLocalFirst: () => true }))
  vi.doMock('../auth/client', () => ({ authClient: { auth: { getSession, getRelaySession:getSession } } }))
  vi.stubEnv('VITE_KHATA_QA_CENTRE', 'true')
  vi.stubEnv('VITE_KHATA_QA_STATEMENT_URL', 'https://gqyaxsczlmvppxuoqbox.supabase.co/functions/v1/orbis-khata-test-relay')
  const fetcher = vi.fn<typeof fetch>()
  vi.stubGlobal('fetch', fetcher)
  try {
    const api = await import('./api')
    await expect(api.requestStatementRelay(party, { action: 'list' })).rejects.toThrow('AUTH_REQUIRED')
    await expect(api.requestOnlineDailyLedger(sender, { action: 'save' })).rejects.toThrow('KHATA_QA_CLOUD_BOOK_BLOCKED')
    await expect(api.requestDriveRecovery(sender)).rejects.toThrow('KHATA_QA_CLOUD_BOOK_BLOCKED')
    await expect(api.requestOnlineCustomerView(sender, { action: 'list' })).rejects.toThrow('KHATA_QA_CLOUD_BOOK_BLOCKED')
    await expect(api.requestStatementRelay(sender, { action: 'revoke', id })).rejects.toThrow('KHATA_QA_RELAY_SCOPE_BLOCKED')
    expect(fetcher).not.toHaveBeenCalled()
    for (const data of [[{ ...link, recipient: 'invalid' }], [{ ...link, status: 'pending' }],
      [{ ...link, module: 'khata' }], [link, link], null]) {
      fetcher.mockResolvedValueOnce(Response.json({ data }))
      await expect(api.requestStatementRelay(sender, { action: 'list' })).rejects.toThrow('KHATA_QA_RELAY_RESPONSE_INVALID')
    }
    const allow = (outgoing=true) => fetcher.mockResolvedValueOnce(Response.json({ data: [{ ...link, outgoing }] }))
    allow()
    await expect(api.requestStatementRelay(sender, { ...publish, id: party })).rejects.toThrow('KHATA_QA_RELAY_SCOPE_BLOCKED')
    allow()
    await expect(api.requestStatementRelay(sender, { ...publish, patch: { ...patch, scope: { ...scope, party: company } } }))
      .rejects.toThrow('KHATA_QA_RELAY_SCOPE_BLOCKED')
    allow()
    await expect(api.requestStatementRelay(sender, { action: 'list' })).resolves.toEqual([link])
    allow()
    fetcher.mockResolvedValueOnce(Response.json({ data: { revision: 1 } }))
    await expect(api.requestStatementRelay(sender, publish)).resolves.toEqual({ revision: 1 })
    expect(fetcher.mock.calls.every(([url, init]) => String(url).includes('/orbis-khata-test-relay/customer-relay') && init?.redirect === 'error')).toBe(true)
    const inputs = fetcher.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).input)
    expect(inputs.slice(0, -1).every(input => input.action === 'list-scoped' && input.id === '00000000-0000-4000-8000-000000000001')).toBe(true)
    expect(inputs.at(-1)).toEqual({ ...publish, action: 'publish-scoped' })
    getSession.mockResolvedValue({ data: { session: { user: { id: viewer }, access_token: 'recipient-test' } } })
    allow(false)
    await expect(api.requestStatementRelay(viewer, publish)).rejects.toThrow('KHATA_QA_RELAY_SCOPE_BLOCKED')
    allow(false)
    await expect(api.requestStatementRelay(viewer, { action: 'pull', id: party })).rejects.toThrow('KHATA_QA_RELAY_SCOPE_BLOCKED')
    allow(false)
    fetcher.mockResolvedValueOnce(Response.json({ data: { saved: true } }))
    await expect(api.requestStatementRelay(viewer, { action: 'ack', id, revision: 2 })).resolves.toEqual({ saved: true })
    expect(JSON.parse(String(fetcher.mock.calls.at(-1)?.[1]?.body)).input).toEqual({ action: 'ack-scoped', id, revision: 2 })

  } finally {
    vi.doUnmock('../native-local/route')
    vi.doUnmock('../auth/client')
  }
})

it('ordinary Android ignores a configured QA URL and never adds a private scope action',async()=>{
 const actor='11111111-1111-4111-8111-111111111111'
 vi.stubEnv('VITE_KHATA_QA_CENTRE','false')
 vi.stubEnv('VITE_KHATA_QA_STATEMENT_URL','https://private.example.test/orbis-khata-test-relay')
 vi.stubEnv('VITE_KHATA_DATA_URL','https://data.example/khata')
 const getRelaySession=vi.fn().mockResolvedValue({data:{session:{user:{id:actor},access_token:'fixture'}}})
 vi.doMock('../auth/client',()=>({authClient:{auth:{getRelaySession}}}))
 vi.doMock('../native-local/route',()=>({androidLocalFirst:()=>true}))
 const fetcher=vi.fn().mockResolvedValue(Response.json({data:[]}))
 vi.stubGlobal('fetch',fetcher)
 try {
   const {requestStatementRelay}=await import('./api')
   await expect(requestStatementRelay(actor,{action:'list'})).resolves.toEqual([])
   expect(fetcher).toHaveBeenCalledTimes(1)
   expect(String(fetcher.mock.calls[0][0])).toBe('https://data.example/khata/customer-relay')
   expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body)).input).toEqual({action:'list'})
 }finally{vi.doUnmock('../auth/client');vi.doUnmock('../native-local/route')}
})

it('retains only HTTP status for invalid relay JSON and rejects an oversized stream without accepting data',async()=>{
 const api=await import('./api')
 const malformed=api.createKhataDataClient({url:'https://fixture.invalid',token:async()=> 'fixture',fetchImpl:vi.fn().mockResolvedValue(new Response('<html>private value</html>',{status:503}))})
 await expect(malformed('customer-relay',{action:'list'})).rejects.toMatchObject({message:'KHATA_DATA_RESPONSE_INVALID',status:503})
 const huge=api.createKhataDataClient({url:'https://fixture.invalid',token:async()=> 'fixture',fetchImpl:vi.fn().mockResolvedValue(new Response('x'.repeat(2000001)))})
 await expect(huge('customer-relay',{action:'list'})).rejects.toThrow('KHATA_DATA_RESPONSE_INVALID')
})

it('does not start a relay POST after the diagnostic cancelled a stalled central session',async()=>{
 vi.stubEnv('VITE_KHATA_DATA_URL','https://data.example/khata')
 let finish!:(value:unknown)=>void
 const getRelaySession=vi.fn(()=>new Promise(resolve=>{finish=resolve}))
 vi.doMock('../auth/client',()=>({authClient:{auth:{getRelaySession}}}))
 vi.doMock('../native-local/route',()=>({androidLocalFirst:()=>false}))
 const fetcher=vi.fn();vi.stubGlobal('fetch',fetcher)
 try{
  const {requestStatementRelay}=await import('./api')
  const control=new AbortController(), phase=vi.fn()
  const run=requestStatementRelay('actor',{action:'list'},{signal:control.signal,phase})
  control.abort()
  finish({data:{session:{user:{id:'actor'},access_token:'fixture-token'}}})
  await expect(run).rejects.toMatchObject({name:'AbortError'})
  expect(fetcher).not.toHaveBeenCalled()
  expect(phase.mock.calls).toEqual([['session']])
 }finally{vi.doUnmock('../auth/client');vi.doUnmock('../native-local/route')}
})
it('cancels a live relay transport and refuses late response data',async()=>{
 const controller=new AbortController(),phase=vi.fn()
 let finish!:(r:Response)=>void
 const fetchImpl=vi.fn<typeof fetch>().mockImplementation(()=>new Promise(resolve=>{finish=resolve}))
 const request=createKhataDataClient({url:'https://fixture.invalid',token:async()=> 'fixture',fetchImpl,signal:controller.signal,relayPhase:phase})
 const pending=request('customer-relay',{action:'list'})
 await Promise.resolve()
 controller.abort()
 expect(fetchImpl.mock.calls[0][1]?.signal?.aborted).toBe(true)
 finish(Response.json({data:[]}))
 await expect(pending).rejects.toMatchObject({name:'AbortError'})
 expect(phase.mock.calls).toEqual([['request']])
})

it('binds ordinary Lottery dispatch to the initiated verified actor and token, with final synchronous guard',async()=>{
 const actor='11111111-1111-4111-8111-111111111111',other='55555555-5555-4555-8555-555555555555';
 vi.stubEnv('VITE_KHATA_DATA_URL','https://data.example/khata')
 let current={customer:{orbisIdentityId:actor},accessToken:'actor-token'}
 const getRelaySession=vi.fn().mockResolvedValue({data:{session:{user:{id:actor},access_token:'actor-token'}}})
 vi.doMock('../auth/client',()=>({authClient:{auth:{getRelaySession},central:{snapshot:()=>current}}}))
 vi.doMock('../native-local/route',()=>({androidLocalFirst:()=>false}))
 const fetcher=vi.fn().mockResolvedValue(Response.json({data:{saved:true}}))
 vi.stubGlobal('fetch',fetcher)
 try{
  const {requestOwnerBoundLottery}=await import('./api')
  const command={method:'saveDailySellerWithReceipt',payload:{},operationId:'fixture'}
  const guard=vi.fn()
  await expect(requestOwnerBoundLottery(other,command,guard)).rejects.toThrow('AUTH_REQUIRED')
  expect(fetcher).not.toHaveBeenCalled()
  current={customer:{orbisIdentityId:other},accessToken:'other-token'}
  await expect(requestOwnerBoundLottery(actor,command,guard)).rejects.toThrow('AUTH_REQUIRED')
  expect(fetcher).not.toHaveBeenCalled()
  current={customer:{orbisIdentityId:actor},accessToken:'actor-token'}
  await expect(requestOwnerBoundLottery(actor,command,()=>{throw Error('SELLER_COMBINED_NOT_AVAILABLE')})).rejects.toThrow('SELLER_COMBINED_NOT_AVAILABLE')
  expect(fetcher).not.toHaveBeenCalled()
  await expect(requestOwnerBoundLottery(actor,command,guard)).resolves.toEqual({saved:true})
  expect(fetcher).toHaveBeenCalledTimes(1)
  expect(fetcher.mock.calls[0][1].headers.authorization).toBe('Bearer actor-token')
  expect(JSON.parse(String(fetcher.mock.calls[0][1].body)).input).toEqual(command)
 }finally{vi.doUnmock('../auth/client');vi.doUnmock('../native-local/route')}
})
