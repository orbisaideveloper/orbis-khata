import { describe, expect, it, vi } from 'vitest'
import { createKhataGateway, createCentralVerifier, createKhataSessionVerifier, khataOperation } from './server-gateway'
const principal = { orbisIdentityId: '11111111-1111-7111-8111-111111111111', displayId: 'ORB-U-23456789' }
const uuid = '22222222-2222-4222-8222-222222222222'
const envelope = (operation: string, input: unknown) => ({ version: 'orbis.khata.data.v1', operation, input })
function request(body: unknown = envelope('companies', {}), extras: RequestInit = {}) {
  return new Request('https://gateway.example.test', { method: 'POST', headers: { authorization: 'Bearer central.access', origin: 'https://khata.example.test' }, body: JSON.stringify(body), ...extras })
}
function gateway(accepted = true) {
  const verify = vi.fn().mockResolvedValue(accepted ? principal : null), execute = vi.fn().mockResolvedValue([{ name: 'own company' }])
  return { handle: createKhataGateway({admit:async()=>({allowed:true,retryAfter:0}), origins: ['https://khata.example.test'], verify, execute }), verify, execute }
}
describe('product-owned Khata gateway', () => {
  it('rejects every valid private QA relay command before ordinary authentication, admission or database execution', async () => {
    const scope = {module:'lottery',company:uuid,party:uuid,companyName:'Fixture',partyName:'Fixture'}
    const commands = [{action:'list-scoped',id:uuid},{action:'pull-scoped',id:uuid,detailVersion:2},
      {action:'ack-scoped',id:uuid,revision:1},{action:'resync-scoped',id:uuid},
      {action:'publish-scoped',id:uuid,base:0,patch:{reset:true,scope,upsert:[],remove:[]}}]
    const verify=vi.fn().mockResolvedValue(principal), admit=vi.fn().mockResolvedValue({allowed:true,retryAfter:0}),
      execute=vi.fn().mockResolvedValue([])
    const handle=createKhataGateway({origins:['https://khata.example.test'],verify,admit,execute})
    for(const command of commands) {
      const body=envelope('customer-relay',command)
      expect(khataOperation(body)).toBeNull()
      expect(khataOperation(body,'qa-statement-only')).not.toBeNull()
      expect((await handle(request(body))).status).toBe(400)
    }
    expect(verify).not.toHaveBeenCalled()
    expect(admit).not.toHaveBeenCalled()
    expect(execute).not.toHaveBeenCalled()
    const ordinary=envelope('customer-relay',{action:'list'})
    expect(khataOperation(ordinary,'qa-statement-only')).toBeNull()
    expect((await handle(request(ordinary))).status).toBe(200)
    expect(execute).toHaveBeenCalledExactlyOnceWith(principal,{operation:'customer-relay',input:{action:'list'}})
  })
  it('derives ownership from the verified central session', async () => {
    const { handle, execute } = gateway()
    expect((await handle(request())).status).toBe(200)
    expect(execute).toHaveBeenCalledWith(principal, { operation: 'companies', input: {} })
  })
  it('rejects a revoked session without database access', async () => {
    const { handle, execute } = gateway(false)
    expect((await handle(request())).status).toBe(401);expect(execute).not.toHaveBeenCalled()
  })
  it.each([envelope('companies', { owner_id: uuid }), envelope('create', { table: 'khata_companies', row: { id: uuid, name: 'Own', owner_id: uuid } }),
    envelope('sql', { query: 'delete from ledger' }), envelope('create', { table: 'auth.users', row: { id: uuid, name: 'Owner' } })])('blocks forged ownership, arbitrary SQL and unapproved tables', async body => {
    const { handle, execute } = gateway();expect((await handle(request(body))).status).toBe(400);expect(execute).not.toHaveBeenCalled()
  })
  it('handles preflight and rejects unapproved origins/methods before token verification', async () => {
    const { handle, verify } = gateway()
    expect((await handle(new Request('https://gateway.example.test', { method: 'OPTIONS', headers: { origin: 'https://khata.example.test' } }))).status).toBe(204)
    expect((await handle(request(undefined, { headers: { origin: 'https://evil.test', authorization: 'Bearer token' } }))).status).toBe(403)
    expect((await handle(new Request('https://gateway.example.test'))).status).toBe(405);expect(verify).not.toHaveBeenCalled()
  })
  it('does not echo database or credential details', async () => {
    const { handle, execute } = gateway();execute.mockRejectedValue(new Error('secret database connection password'))
    const response = await handle(request());expect(response.status).toBe(503);expect(await response.text()).not.toContain('secret')
  })
  it('accepts only bounded accounting operations', () => {
    const report = { company: uuid, from: '2026-01-01', to: '2026-01-31', party: null, offset: 0 }
    const post = { id: uuid, company: uuid, party: uuid, kind: 'receipt', date: '2026-01-01', amount: '12500', method: 'cash', reference: '', note: '', reverses: null }
    for (const value of [envelope('companies', {}), envelope('report', report), envelope('post', post), envelope('create', { table: 'khata_companies', row: { id: uuid, name: 'Shop' } }), envelope('create', { table: 'khata_parties', row: { id: uuid, name: 'Party', company_id: uuid, kind: 'customer' } })]) expect(khataOperation(value)).not.toBeNull()
    for (const value of [null, [], {}, envelope('post', { ...post, amount: '0' }), envelope('post', { ...post, amount: '12.50' }), envelope('report', { ...report, offset: -1 }), envelope('report', { ...report, from: '2026-02-30' }), envelope('post', { ...post, party: 'someone-else' })]) expect(khataOperation(value)).toBeNull()
  })
  it('verifies each token remotely and validates the returned identity', async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ version: 'orbis.customer.v1', customer: principal }))).mockResolvedValueOnce(new Response('{}', { status: 401 })).mockResolvedValueOnce(new Response(JSON.stringify({ version: 'orbis.customer.v1', customer: { ...principal, orbisIdentityId: uuid } })))
    const verify = createCentralVerifier({ baseUrl: 'https://admin.example.test', fetchImpl })
    expect(await verify('central.token')).toEqual(principal);expect(await verify('revoked.token')).toBeNull()
    await expect(verify('wrong.identity')).rejects.toThrow('CENTRAL_RESPONSE_INVALID')
  })
  it('marks test access only after server-key Central verification', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => Response.json({
      version: 'orbis.customer.v1', customer: principal, dailyLedgerTestSession: true,
    }))
    const baseUrl = 'https://admin.example.test'
    expect(await createCentralVerifier({ baseUrl, fetchImpl, dailyLedgerWebTest: true })('token')).toEqual(principal)
    const verificationKey = 'synthetic-service-verification-key'
    const verify = createCentralVerifier({ baseUrl, fetchImpl, verificationKey, dailyLedgerWebTest: true })
    expect(await verify('token')).toEqual({ ...principal, dailyLedgerTestSession: true })
    expect(fetchImpl).toHaveBeenLastCalledWith(baseUrl + '/api/v1/service/customer/session',
      expect.objectContaining({ headers: expect.objectContaining({ 'x-orbis-verification-key': verificationKey }) }))
    fetchImpl.mockResolvedValueOnce(new Response('{}', { status: 401 }))
    expect(await verify('expired')).toBeNull()
  })
})

describe('shared gateway admission',()=>{
 it('returns a retry hint and never posts while identity quota is exhausted',async()=>{
  const execute=vi.fn(),admit=vi.fn().mockResolvedValue({allowed:false,retryAfter:12});
  const handle=createKhataGateway({origins:['https://khata.example.test'],verify:async()=>principal,admit,execute});
  const response=await handle(request());expect(response.status).toBe(429);expect(response.headers.get('retry-after')).toBe('12');expect(await response.json()).toEqual({code:'KHATA_RATE_LIMITED'});expect(execute).not.toHaveBeenCalled();expect(admit).toHaveBeenCalledWith(principal);
 });
 it('fails closed when quota storage is unavailable and releases the ingress slot',async()=>{
  const execute=vi.fn(),admit=vi.fn().mockRejectedValueOnce(new Error('private quota database')).mockResolvedValue({allowed:true,retryAfter:0});
  const handle=createKhataGateway({maximumConcurrent:1,origins:['https://khata.example.test'],verify:async()=>principal,admit,execute});
  const response=await handle(request());expect(response.status).toBe(503);expect(await response.text()).not.toContain('private');expect(execute).not.toHaveBeenCalled();expect((await handle(request())).status).toBe(200);
 });
 it('preserves central authentication rate-limit responses',async()=>{
  const verify=createCentralVerifier({baseUrl:'https://admin.example.test',fetchImpl:async()=>new Response('{}',{status:429,headers:{'retry-after':'15'}})});
  await expect(verify('token')).rejects.toMatchObject({status:429,code:'KHATA_RATE_LIMITED',retryAfter:15});
 });
});

it('exports Lottery only for the verified identity and rejects caller-supplied owners', async () => {
  const { handle, execute } = gateway()
  expect((await handle(request(envelope('lottery-export', {})))).status).toBe(200)
  expect(execute).toHaveBeenCalledWith(principal, { operation: 'lottery-export', input: {} })
  execute.mockClear()
  expect((await handle(request(envelope('lottery-export', { actor: uuid })))).status).toBe(400)
  expect(execute).not.toHaveBeenCalled()
})

it('validates bounded seller recovery scopes and rejects supplied owners and invalid dates',async()=>{
 const input={organizationId:uuid,partyId:uuid,occurredAt:'2026-11-16',saleId:uuid};
 const {handle,execute}=gateway();
 expect((await handle(request(envelope('lottery-seller-recovery',input)))).status).toBe(200);
 expect(execute).toHaveBeenCalledWith(principal,{operation:'lottery-seller-recovery',input});
 for(const invalid of [{...input,owner:uuid},{...input,occurredAt:'2026-02-30'},{...input,partyId:'invalid'},{...input,saleId:'invalid'}]) expect(khataOperation(envelope('lottery-seller-recovery',invalid))).toBeNull();
});

it('dedicated relay path accepts bounded statements but rejects unrelated financial operations',async()=>{
 const {handle,execute}=gateway()
 const body=envelope('customer-relay',{action:'list'})
 const headers={authorization:'Bearer central.access',origin:'https://khata.example.test'}
 expect((await handle(new Request('https://gateway.example.test/customer-relay',{method:'POST',headers,body:JSON.stringify(body)}))).status).toBe(200)
 expect(execute).toHaveBeenCalledWith(principal,{operation:'customer-relay',input:{action:'list'}})
 execute.mockClear()
 expect((await handle(new Request('https://gateway.example.test/customer-relay',{method:'POST',headers,body:JSON.stringify(envelope('companies',{}))}))).status).toBe(400)
 expect(execute).not.toHaveBeenCalled()
})

it('preserves public verification for ordinary operations when the Daily Ledger key is configured', async () => {
  const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async (_url) => new Response(null, { status: 403 }))
  const verify = createKhataSessionVerifier({
    baseUrl: 'https://admin.example.test', verificationKey: 'fixture-key-'.padEnd(32, 'x'),
    dailyLedgerCapability: true, fetchImpl,
  })
  for (const operation of ['companies', 'lottery', 'customer-relay'] as const) {
    await expect(verify('fixture', operation)).resolves.toBeNull()
  }
  await expect(verify('fixture', 'daily-ledger')).rejects.toMatchObject({ status: 503, code: 'DAILY_WEB_UNAVAILABLE' })
  expect(fetchImpl.mock.calls.slice(0, 3).map(([url, init]) => [new URL(String(url)).pathname,
    new Headers(init?.headers).has('x-orbis-verification-key')]))
    .toEqual(Array.from({ length: 3 }, () => ['/api/v1/customer/session', false]))
  expect(String(fetchImpl.mock.calls.at(-1)?.[0])).toBe('https://admin.example.test/api/v1/service/customer/session?product=orbis-khata')
})

it.each([undefined, 'invalid', 'x'.repeat(257)])('denies Daily Ledger without a valid key and preserves ordinary verification (%s)', async verificationKey => {
  const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 401 }))
  const verify = createKhataSessionVerifier({ baseUrl: 'https://admin.example.test', verificationKey, fetchImpl })
  expect(() => verify('fixture', 'daily-ledger')).toThrow('DAILY_WEB_UNAVAILABLE')
  expect(fetchImpl).not.toHaveBeenCalled()
  await expect(verify('fixture', 'companies')).resolves.toBeNull()
  expect(String(fetchImpl.mock.calls[0]?.[0])).toBe('https://admin.example.test/api/v1/customer/session')
  expect(new Headers(fetchImpl.mock.calls[0]?.[1]?.headers).has('x-orbis-verification-key')).toBe(false)
})

it.each(['expense-report','inventory-report'])('requires exact date and paging boundaries for %s', operation => {
  const input = {company:uuid,from:'2028-02-29',to:'2028-02-29',offset:0}
  expect(khataOperation(envelope(operation, input))).toEqual({operation,input})
  for (const patch of [
    {company:123},{company:'not-a-company'},{from:'2027-02-29'},{to:'bad'},{to:'2028-02-28'},
    {offset:'1'},{offset:-1},{offset:1.1},{offset:Number.MAX_SAFE_INTEGER+1},{metadata:'unexpected'},
  ]) expect(khataOperation(envelope(operation,{...input,...patch}))).toBeNull()
})

it('accepts a bounded reversal but refuses malformed posted amounts, IDs and references', () => {
  const post = {id:uuid,company:uuid,party:uuid,kind:'reversal',date:'2028-02-29',
    amount:'999999999999',method:'bank',reference:'a'.repeat(80),note:'b'.repeat(500),reverses:uuid}
  expect(khataOperation(envelope('post',post))).toEqual({operation:'post',input:post})
  for (const patch of [
    {id:'wrong'},{company:'wrong'},{party:7},{date:'2028-02-30'},{kind:'unknown'}, {amount:50},
    {amount:'1000000000000'},{amount:'-1'},{reference:123},{reference:'a'.repeat(81)},
    {note:null},{note:'b'.repeat(501)},{reverses:'bad'},{method:'card'},{currency:'not in this contract'},
  ]) expect(khataOperation(envelope('post',{...post,...patch}))).toBeNull()
})

it('validates opening parties and item prices without inventing a missing cost or balance', () => {
  const party = {id:uuid,company:uuid,name:'Opening party',kind:'both',phone:'',email:'',address:'',
    credit_limit:'999999999999',credit_days:3650,opening_amount:'500',opening_side:'advance',
    opening_date:'2028-02-29',opening_account:'receivable'}
  for (const [operation,row,patches] of [
    ['party-save',party,[{credit_days:-1},{credit_days:3651},{credit_days:1.5},{credit_days:'12'},
      {credit_limit:'-1'},{opening_amount:null},{opening_amount:'0.25'},{opening_side:'other'},
      {opening_date:5},{opening_date:'28/02/2028'},{opening_account:'other'},{name:' '},
      {phone:'a'.repeat(31)},{email:null},{address:'a'.repeat(401)},{kind:'other'}]],
    ['item-save',{id:uuid,company:uuid,name:'Free sample',code:'S',unit:'piece',default_rate:'0'},
      [{name:' '},{code:2},{unit:' '},{unit:'x'.repeat(25)},{default_rate:'00'},{default_rate:-1},{default_rate:'1.20'}]],
  ] as const) {
    expect(khataOperation(envelope(operation,row))).toEqual({operation,input:row})
    for (const patch of patches) expect(khataOperation(envelope(operation,{...row,...patch}))).toBeNull()
  }
  expect(khataOperation(envelope('party-save',{...party,credit_limit:null,credit_days:null,opening_date:''}))).not.toBeNull()
  expect(khataOperation(envelope('item-save',{id:uuid,company:uuid,name:'Item',code:'',unit:'pc',default_rate:null}))).not.toBeNull()
})

const ledgerGrant = {version:'orbis.daily-ledger.web.v1',ownerId:principal.orbisIdentityId,
  tier:'Plus',active:true,certified:true,capability:'webLedger'}
const auditGrant = {...ledgerGrant,version:'orbis.daily-ledger.audit.v1',tier:'Premium',role:'owner',capability:'auditLedger'}

function grantResponse(dailyLedger: unknown, dailyLedgerAudit: unknown) {
  return createCentralVerifier({baseUrl:'https://admin.example.test', verificationKey:'local-only-fixture-key',
    dailyLedgerCapability:true,fetchImpl:async()=>Response.json({
      version:'orbis.customer.v1',customer:principal,dailyLedger,dailyLedgerAudit,
    })})('fixture.bearer')
}

it('maps independently verified account-owned grants including Premium and delegated audit roles', async () => {
  for (const role of ['owner','admin']) {
    expect(await grantResponse({...ledgerGrant,tier:'Premium'},{...auditGrant,role})).toMatchObject({
      dailyLedger:{tier:'Premium',grants:['webLedger'],scope:{scopeId:principal.orbisIdentityId}},
      dailyLedgerAudit:{tier:'Premium',grants:['auditLedger'],scope:{scopeId:principal.orbisIdentityId}},
    })
  }
  expect(await grantResponse(ledgerGrant,ledgerGrant)).toMatchObject({dailyLedger:{tier:'Plus',grants:['webLedger']}})
  expect(await grantResponse(ledgerGrant,ledgerGrant)).not.toHaveProperty('dailyLedgerAudit')
})

it.each([
  ['null', null,null], ['numeric', 99,99], ['absent version', {...ledgerGrant,version:undefined},{...auditGrant,version:undefined}],
  ['wrong version', {...ledgerGrant,version:'v2'},{...auditGrant,version:'v2'}],
  ['absent owner', {...ledgerGrant,ownerId:undefined},{...auditGrant,ownerId:undefined}],
  ['different owner',{...ledgerGrant,ownerId:uuid},{...auditGrant,ownerId:uuid}],
  ['missing tier', {...ledgerGrant,tier:undefined},{...auditGrant,tier:undefined}],
  ['ineligible tier',{...ledgerGrant,tier:'Free'},{...auditGrant,tier:'Plus'}],
  ['missing active',{...ledgerGrant,active:undefined},{...auditGrant,active:undefined}],
  ['inactive',{...ledgerGrant,active:false},{...auditGrant,active:false}],
  ['missing certification',{...ledgerGrant,certified:undefined},{...auditGrant,certified:undefined}],
  ['uncertified',{...ledgerGrant,certified:false},{...auditGrant,certified:false}],
  ['missing capability',{...ledgerGrant,capability:undefined},{...auditGrant,capability:undefined}],
  ['irrelevant capability',{...ledgerGrant,capability:'different'},{...auditGrant,capability:'webLedger'}],
] as const)('does not manufacture Daily Ledger or audit access from %s Central grant data', async (_label, web, audit) => {
  expect(await grantResponse(web,audit)).toEqual(principal)
})

it.each([undefined,'member','guest'])('does not treat an audit grant with role %s as privileged', async role => {
  const granted = await grantResponse(ledgerGrant,{...auditGrant,role})
  expect(granted).toHaveProperty('dailyLedger.grants',['webLedger'])
  expect(granted).not.toHaveProperty('dailyLedgerAudit')
})

it('keeps Daily Ledger snapshot cursors contiguous, bounded and fixed to a declared revision', () => {
  const ok = [
    {action:'list',after:'0'},
    {action:'list',after:'0',openingBalances:true,businessAccounts:true},
    {action:'audit',after:'9223372036854775807',through:'9223372036854775807'},
    {action:'list',after:'199',through:'200'},
  ]
  const denied = [
    {action:'list',after:'1'}, {action:'list',after:'001'}, {action:'list',after:0},
    {action:'list',after:'0',openingBalances:false}, {action:'list',after:'0',businessAccounts:false},
    {action:'list',after:'0',through:'9223372036854775808'}, {action:'list',after:'0',through:'99999999999999999999'},
    {action:'audit',after:'201',through:'200'}, {action:'audit',after:'0',through:'1',businessAccounts:true},
    {action:'list',after:'0',owner:uuid},
  ]
  for (const input of ok) expect(khataOperation(envelope('daily-ledger',input))).toEqual({operation:'daily-ledger',input})
  for (const input of denied) expect(khataOperation(envelope('daily-ledger',input))).toBeNull()
})

it('checks the Daily Ledger save command envelope before relying on atomic database validation', () => {
  const command = {version:1,id:uuid,kind:'person',date:'2026-12-01',name:'Synthetic person',note:''}
  const due = {id:principal.orbisIdentityId,kind:'openingReceivable',amountMinor:'8500'}
  const atomic = {action:'savePersonOpening',person:command,due}
  const correction = {action:'savePartyCorrection',reversal:{id:uuid},replacement:{id:principal.orbisIdentityId}}
  const ok = [
    atomic,{...atomic,due:{...due,kind:'openingPayable'}},correction,{...correction,categoryId:uuid},
    {action:'categorySave',change:{id:uuid}},{action:'saveCategorized',command,categoryId:uuid},
    {action:'save',command},{action:'categoryList'},
  ]
  for (const input of ok) expect(khataOperation(envelope('daily-ledger',input))).toEqual({operation:'daily-ledger',input})
  const badDue = [null,30,[],{...due,extra:1},{id:uuid,amountMinor:'1'},{...due,kind:'transfer'},
    {...due,id:true},{...due,amountMinor:12},{id:uuid,kind:due.kind,expectedTotal:'1'}]
  const denied = [
    ...badDue.map(value=>({...atomic,due:value})), {...atomic,person:null}, {...atomic,outer:uuid},
    {...correction,categoryId:null},{...correction,reversal:[]},{...correction,replacement:[]},{...correction,owner:uuid},
    {action:'categorySave',change:[]},{action:'categorySave',change:{},extra:false},{action:'categoryList',extra:false},
    {action:'saveCategorized',command,categoryId:0},{action:'saveCategorized',command:[],categoryId:uuid},
    {action:'saveCategorized',command},{action:'save',command:[]},{action:'save',command,categoryId:uuid},{action:'unsupported'},
  ]
  for (const input of denied) expect(khataOperation(envelope('daily-ledger',input))).toBeNull()
})
