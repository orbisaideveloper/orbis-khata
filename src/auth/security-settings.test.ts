import {afterEach,beforeEach,expect,it,vi} from 'vitest'
import {googlePasswordChallenge, readSecurityStatus, updateSecurityPassword} from './security-settings'
const mocks=vi.hoisted(()=>({session:vi.fn(),fetch:vi.fn()}))
vi.mock('./client',()=>({authClient:{auth:{getSession:mocks.session}}}))
const signal=new AbortController().signal
beforeEach(()=>{
 vi.resetAllMocks();vi.stubEnv('VITE_ORBIS_CUSTOMER_API_URL','https://central.example.test')
 vi.stubGlobal('fetch',mocks.fetch)
 mocks.session.mockResolvedValue({error:null,data:{session:{user:{id:'fixture'},access_token:'fake-access'}}})
})
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs()})
it('reads only current-user verified accounts and never makes a request on identity change',async()=>{
 mocks.fetch.mockResolvedValue(Response.json({version:'orbis.customer.security.v1',passwordSet:false,googleAccounts:[{email:'sample@example.test'}]}))
 expect(await readSecurityStatus('fixture',signal)).toEqual({passwordSet:false,googleAccounts:[{email:'sample@example.test'}]})
 expect(mocks.fetch).toHaveBeenCalledWith('https://central.example.test/api/v1/customer/security',expect.objectContaining({credentials:'omit',cache:'no-store'}))
 await expect(readSecurityStatus('other',signal)).rejects.toThrow('SECURITY_SESSION_CHANGED')
 expect(mocks.fetch).toHaveBeenCalledTimes(1)
})
it('uses explicit Google challenge and separate set/change routes, without legacy recovery',async()=>{
 const nonce='n'.repeat(43)
 mocks.fetch.mockResolvedValueOnce(Response.json({nonce,nonceDigest:'a'.repeat(64),clientId:'123-test.apps.googleusercontent.com'}))
 expect((await googlePasswordChallenge('fixture',signal)).nonce).toBe(nonce)
 mocks.fetch.mockResolvedValueOnce(Response.json({passwordUpdated:true})).mockResolvedValueOnce(Response.json({passwordUpdated:true}))
 await updateSecurityPassword('fixture','synthetic',{nonce,idToken:'synthetic-proof'},signal)
 await updateSecurityPassword('fixture','synthetic',{currentPassword:'synthetic-old'},signal)
 expect(mocks.fetch.mock.calls.map(x=>new URL(x[0]).pathname)).toEqual(['/api/v1/customer/security/password/google-challenge','/api/v1/customer/security/password/set','/api/v1/customer/security/password/change'])
})
it('rejects server state not verified instead of assuming no password',async()=>{
 mocks.fetch.mockResolvedValueOnce(Response.json({version:'orbis.customer.security.v1',googleAccounts:[]}))
 await expect(readSecurityStatus('fixture',signal)).rejects.toThrow('SECURITY_UNAVAILABLE')
})
it.each([
 ['verified@example.test', true],
 ['a'.repeat(247)+'@e.test', true],
 ['a'.repeat(248)+'@e.test', false],
 ['missing-at.test', false],
 ['@example.test', false],
 [42, false],
 ['owner@@example.test', false],
 ['owner@.test', false],
 ['owner@example.', false],
 ['owner@exam ple.test', false],
 ['owner@example.test\n', false],
])('retains the verified-email boundary: %s',async(email,accepted)=>{
 mocks.fetch.mockResolvedValue(Response.json({version:'orbis.customer.security.v1',passwordSet:true,googleAccounts:[{email}]}))
 const result=readSecurityStatus('fixture',signal)
 if(accepted)await expect(result).resolves.toMatchObject({googleAccounts:[{email}]})
 else await expect(result).rejects.toThrow('SECURITY_UNAVAILABLE')
})
it('keeps a verified provider row with no exposed email',async()=>{
 mocks.fetch.mockResolvedValue(Response.json({version:'orbis.customer.security.v1',passwordSet:false,googleAccounts:[{email:null}]}))
 await expect(readSecurityStatus('fixture',signal)).resolves.toEqual({passwordSet:false,googleAccounts:[{email:null}]})
})

it.each(['http://central.example.test','https://user@central.example.test','https://central.example.test/other',
 'https://central.example.test/?next=other','https://central.example.test/#other'])
('does not send account proof to an unapproved endpoint origin form %s',async(base)=>{
 vi.stubEnv('VITE_ORBIS_CUSTOMER_API_URL',base)
 await expect(readSecurityStatus('fixture',signal)).rejects.toThrow('SECURITY_UNAVAILABLE')
 expect(mocks.fetch).not.toHaveBeenCalled()
})

it('rejects revoked, oversized, and nonobject status responses without assuming a password state',async()=>{
 for(const response of [new Response('denied',{status:403}),new Response('x'.repeat(65537)),Response.json([]),Response.json(null)]){
  mocks.fetch.mockResolvedValueOnce(response)
  await expect(readSecurityStatus('fixture',signal)).rejects.toThrow('SECURITY_UNAVAILABLE')
 }
})

it('stops a password change on a cancelled session and requires an explicit server acknowledgement',async()=>{
 const cancelled=new AbortController()
 cancelled.abort()
 await expect(updateSecurityPassword('fixture','synthetic',{currentPassword:'synthetic-old'},cancelled.signal))
  .rejects.toThrow('SECURITY_SESSION_CHANGED')
 expect(mocks.fetch).not.toHaveBeenCalled()
 mocks.fetch.mockResolvedValueOnce(Response.json({passwordUpdated:false}))
 await expect(updateSecurityPassword('fixture','synthetic',{currentPassword:'synthetic-old'},signal))
  .rejects.toThrow('SECURITY_UNAVAILABLE')
 expect(mocks.fetch).toHaveBeenCalledTimes(1)
})

it.each([{}, {clientId:'unrelated.example.test',nonce:'N'.repeat(43),nonceDigest:'a'.repeat(64)}])
('refuses unusable Google proof input from Central %s',async(payload)=>{
 mocks.fetch.mockResolvedValueOnce(Response.json(payload))
 await expect(googlePasswordChallenge('fixture',signal)).rejects.toThrow('SECURITY_UNAVAILABLE')
 expect(mocks.fetch.mock.calls[0][0]).toContain('/password/google-challenge')
})
