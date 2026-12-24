import {beforeEach,expect,it,vi} from 'vitest';
const bridge=vi.hoisted(()=>({request:vi.fn(),session:vi.fn()}));
vi.mock('../accounting/api',()=>({requestOwnerBoundLottery:(_actor:string,input:unknown,guard:()=>void)=>{guard();return bridge.request('lottery',input)}}));
vi.mock('../auth/client',()=>({authClient:{auth:{getSession:bridge.session}}}));
import {lotteryAccountingClient as api} from '../../vendor/foundation-lottery/src/admin/models/lotteryAccountingClient';
import {lotteryFetch} from './transport';
beforeEach(()=>{sessionStorage.clear();bridge.request.mockReset().mockResolvedValue({});bridge.session.mockReset().mockResolvedValue({data:{session:{user:{id:'owner'}}}});});
it('routes every inherited form into only the Khata lottery gateway with original response shapes',async()=>{
 const payload={organizationId:'org',partyId:'party'};
 const calls:[()=>Promise<unknown>,string][]=[
  [()=>api.createOrganization({name:'Shop'}),'createOrganization'],[()=>api.createParty(payload),'createParty'],[()=>api.updatePartyProfile(payload),'updatePartyProfile'],[()=>api.updateOrganizationTdsRate({organizationId:'org',tdsRateBps:200}),'updateOrganizationTdsRate'],[()=>api.updateUserLedgerStorage({organizationId:'org',userLedgerStorage:'CLOUD'}),'updateUserLedgerStorage'],[()=>api.createPeriod(payload),'createPeriod'],[()=>api.createFinancialYearPeriod(payload),'createFinancialYearPeriod'],[()=>api.recordStockMovement(payload),'recordStockMovement'],[()=>api.saveDailyStockistEntry(payload),'saveDailyStockistEntry'],[()=>api.clearDailyEntries({organizationId:'org',occurredAt:'2026-10-30',scope:'ALL'}),'clearDailyEntries'],[()=>api.recordSale(payload),'recordSale'],[()=>api.saveDailySellerDraft(payload),'createDailySellerDraft'],[()=>api.updateDailySellerDraft('sale',payload),'updateDailySellerDraft'],[()=>api.deleteDailySellerDraft('sale',payload),'deleteDailySellerDraft'],[()=>api.postDailySellerDraft('sale',payload),'postDailySellerDraft'],[()=>api.correctPostedSale('sale',payload),'correctPostedSale'],[()=>api.recordPayment(payload),'recordPayment'],[()=>api.recordSettlement(payload),'recordSettlement'],[()=>api.createExpenseCategory(payload),'createExpenseCategory'],[()=>api.updateExpenseCategory('cat',payload),'updateExpenseCategory'],[()=>api.createExpenseProfile(payload),'createExpenseProfile'],[()=>api.updateExpenseProfile('profile',payload),'updateExpenseProfile'],[()=>api.recordExpenseBill(payload),'recordExpenseBill'],[()=>api.recordExpensePayment(payload),'recordExpensePayment'],[()=>api.recordCustomerBill(payload),'recordCustomerBill'],[()=>api.previewAccountingVoid!('PAYMENT','p',payload),'previewAccountingVoid'],[()=>api.voidAccountingTransaction!('PAYMENT','p',payload),'voidAccountingTransaction'],[()=>api.correctAccountingTransaction!('PAYMENT','p',payload),'correctAccountingTransaction'],
 ];
 for(const [call,method] of calls){await call();expect(bridge.request).toHaveBeenLastCalledWith('lottery',expect.objectContaining({method,payload:expect.any(Object)}));}
 bridge.request.mockResolvedValueOnce([{id:'org'}]);expect(await api.listOrganizations()).toEqual([{id:'org'}]);
 bridge.request.mockResolvedValueOnce({organization:{id:'org'}});expect(await api.loadWorkspace('org')).toEqual({organization:{id:'org'}});
 expect(bridge.request).toHaveBeenLastCalledWith('lottery',{method:'getWorkspace',payload:{organizationId:'org',view:'compact-v1'}});
 bridge.request.mockResolvedValueOnce({sale:{id:'draft'}});expect(await api.saveDailySellerDraft(payload)).toEqual({id:'draft'});
 bridge.request.mockResolvedValueOnce({payment:{id:'payment'}});expect(await api.recordPayment(payload)).toEqual({id:'payment'});
 bridge.request.mockResolvedValueOnce({calculated:{netPayablePaise:'90200'},ledger:[]});expect(await api.previewSale(payload)).toHaveProperty('calculated.netPayablePaise','90200');
});

it('distinguishes a transient Central session outage from missing credentials and retries with a recovered session',async()=>{
 bridge.session.mockResolvedValueOnce({data:{session:null},error:{code:'CENTRAL_ACCOUNT_UNAVAILABLE'}});
 await expect(api.loadWorkspace('org')).rejects.toMatchObject({code:'LOTTERY_SESSION_UNAVAILABLE'});
 expect(bridge.request).not.toHaveBeenCalled();
 bridge.session.mockResolvedValueOnce({data:{session:null},error:{code:'CUSTOMER_LOGIN_REQUIRED'}});
 await expect(api.loadWorkspace('org')).rejects.toMatchObject({code:'LOTTERY_LOGIN_REQUIRED'});
 expect(bridge.request).not.toHaveBeenCalled();
 bridge.request.mockResolvedValueOnce({organization:{id:'org'}});
 await expect(api.loadWorkspace('org')).resolves.toMatchObject({organization:{id:'org'}});
 expect(bridge.request).toHaveBeenCalledTimes(1);
});
it('persists distinct operation IDs for uncertain retries, including simultaneous different payloads',async()=>{
 bridge.request.mockRejectedValueOnce(Error('offline'));
 await expect(api.createParty({name:'First'})).rejects.toThrow();const first=bridge.request.mock.calls[0][1].operationId;
 await api.createParty({name:'Second'});expect(bridge.request.mock.calls[1][1].operationId).not.toBe(first);
 await api.createParty({name:'First'});expect(bridge.request.mock.calls[2][1].operationId).toBe(first);
 await api.createParty({name:'First'});expect(bridge.request.mock.calls[3][1].operationId).not.toBe(first);
});
it('requires central login, preserves business errors and rejects unsupported routes',async()=>{
 bridge.session.mockResolvedValueOnce({data:{session:null}});await expect(api.listOrganizations()).rejects.toThrow('LOTTERY LOGIN REQUIRED');expect(bridge.request).not.toHaveBeenCalled();
 bridge.request.mockResolvedValueOnce({lotteryError:'INVALID_PAYMENT'});await expect(api.recordPayment({})).rejects.toMatchObject({code:'INVALID_PAYMENT'});
 bridge.request.mockRejectedValueOnce({reason:'WRITES_DISABLED'});await expect(api.recordPayment({})).rejects.toMatchObject({code:'WRITES_DISABLED'});
 await expect(lotteryFetch('/unknown')).rejects.toThrow('LOTTERY_ROUTE_NOT_SUPPORTED');
});

it('rejects non-JSON request bodies before accessing the gateway',async()=>{
 await expect(lotteryFetch('/organizations',{method:'POST',body:new URLSearchParams({name:'Shop'})})).rejects.toThrow('LOTTERY_BODY_INVALID');
 expect(bridge.request).not.toHaveBeenCalled();
});

it('keeps the known workspace size diagnostic and conceals unexpected error details',async()=>{
 bridge.request.mockRejectedValueOnce(Object.assign(new Error('KHATA_DATA_RESPONSE_INVALID'), {
  workspaceDiagnostic:{startedAt:'2026-11-24T07:43:00.000Z',stage:'size',status:200,decodedChars:2200000,token:'never copy'},
 }));
 const failure=await api.loadWorkspace('org').catch((cause:unknown)=>cause);
 expect(failure).toMatchObject({code:'KHATA_DATA_RESPONSE_INVALID',workspaceDiagnostic:{stage:'size',status:200,decodedChars:2200000}});
 expect(JSON.stringify(failure)).not.toContain('never copy');
 bridge.request.mockRejectedValueOnce(new Error('internal details'));
 await expect(api.loadWorkspace('org')).rejects.toMatchObject({code:'LOTTERY_UNAVAILABLE'});
});

it('returns the server-created party identity for a master invitation without a second account lookup',async()=>{bridge.request.mockResolvedValueOnce({id:'created-party'});expect(await api.createParty({name:'New seller'})).toEqual({id:'created-party'});});

it('reads a specific history page without creating a pending financial operation', async () => {
  bridge.request.mockResolvedValueOnce({rows:[{id:'historical'}],nextCursor:null})
  const response = await lotteryFetch('/lottery/workspace/history?organizationId=own&cursor=revision-2')
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({rows:[{id:'historical'}],nextCursor:null})
  expect(bridge.request).toHaveBeenCalledExactlyOnceWith('lottery',{
    method:'getWorkspaceHistory',payload:{organizationId:'own',cursor:'revision-2'},
  })
  expect(sessionStorage).toHaveLength(0)
})

it('sends only the requested child category to the expense-category delete command', async () => {
  bridge.request.mockResolvedValueOnce({deleted:true})
  const response = await lotteryFetch('/lottery/expenses/categories/selected',{
    method:'DELETE',body:JSON.stringify({organizationId:'own'}),
  })
  expect(await response.json()).toEqual({deleted:true})
  expect(bridge.request).toHaveBeenCalledExactlyOnceWith('lottery',{
    method:'deleteExpenseCategory',payload:{organizationId:'own',categoryId:'selected'},operationId:expect.any(String),
  })
  expect(sessionStorage).toHaveLength(0)
})

it('retains the original operation across conflicting versions, but never reuses it after an acknowledged save', async () => {
  const submit = () => lotteryFetch('/lottery/payments',{method:'POST',body:JSON.stringify({organizationId:'own',amountPaise:'250'})})
  bridge.request.mockResolvedValueOnce({lotteryError:'VERSION_CONFLICT',currentVersion:4})
  const rejected = await submit()
  expect(rejected.status).toBe(422)
  expect(await rejected.json()).toEqual({error:{code:'VERSION_CONFLICT',currentVersion:4}})
  const op = bridge.request.mock.calls[0][1].operationId
  expect(sessionStorage).toHaveLength(1)
  bridge.request.mockResolvedValueOnce({payment:{id:'receipt-1'}})
  expect(await (await submit()).json()).toEqual({payment:{id:'receipt-1'}})
  expect(bridge.request.mock.calls[1][1].operationId).toBe(op)
  expect(sessionStorage).toHaveLength(0)
  await submit()
  expect(bridge.request.mock.calls[2][1].operationId).not.toBe(op)
})

it('does not reuse the signed-out owner’s uncertain operation after a profile switch', async () => {
  const submit = () => lotteryFetch('/lottery/payments',{method:'POST',body:JSON.stringify({organizationId:'own',amountPaise:'250'})})
  bridge.request.mockRejectedValueOnce(null)
  const lost = await submit()
  expect(await lost.json()).toEqual({error:{code:'LOTTERY_UNAVAILABLE'}})
  const op = bridge.request.mock.calls[0][1].operationId
  bridge.session.mockResolvedValueOnce({data:{session:null}})
  expect((await submit()).status).toBe(401)
  expect(bridge.request).toHaveBeenCalledOnce()
  bridge.session.mockResolvedValueOnce({data:{session:{user:{id:'other-owner'}}}})
  await submit()
  expect(bridge.request.mock.calls[1][1].operationId).not.toBe(op)
  await submit()
  expect(bridge.request.mock.calls[2][1].operationId).toBe(op)
})

it('uses a scoped, idempotent status command instead of deleting a party',async()=>{
 const payload={organizationId:'org',partyId:'party',active:false};
 bridge.request.mockRejectedValueOnce(Error('offline'));
 await expect(api.setPartyActive!(payload)).rejects.toThrow();
 const first=bridge.request.mock.calls[0][1];
 await api.setPartyActive!(payload);
 expect(bridge.request).toHaveBeenLastCalledWith('lottery',first);
 expect(first).toMatchObject({method:'setPartyActive',payload,operationId:expect.any(String)});
 await api.setPartyActive!({...payload,active:true});
 expect(bridge.request.mock.calls[2][1].operationId).not.toEqual(first.operationId);
 await expect(lotteryFetch('/lottery/parties/party/status',{method:'DELETE'})).rejects.toThrow('LOTTERY_ROUTE_NOT_SUPPORTED');
});

it('keeps status routes strict and binds both party writes to the route identity', async () => {
 const body=JSON.stringify({organizationId:'org',partyId:'other',active:false});
 for(const [path,method] of [
  ['/lottery/parties/party/status','POST'],['/lottery/parties/party/status/extra','PATCH'],
 ] as const) {
  await expect(lotteryFetch(path,{method,body})).rejects.toThrow('LOTTERY_ROUTE_NOT_SUPPORTED');
 }
 expect(bridge.request).not.toHaveBeenCalled();
 for(const [path,expected] of [
  ['/lottery/parties/party/profile','updatePartyProfile'],['/lottery/parties/party/status','setPartyActive'],
 ] as const) {
  await lotteryFetch(path,{method:'PATCH',body});
  expect(bridge.request).toHaveBeenLastCalledWith('lottery',{
   method:expected,payload:{organizationId:'org',partyId:'party',active:false},operationId:expect.any(String),
  });
 }
});

it('wakes only the relevant signed-in relay after a posted write succeeds, not a draft or rejected write',async()=>{
 const observe=vi.fn()
 window.addEventListener('khata-lottery-statement-committed',observe)
 try {
  const payload={organizationId:'org',partyId:'party'}
  await api.saveDailySellerDraft(payload)
  expect(observe).not.toHaveBeenCalled()
  bridge.request.mockResolvedValueOnce({lotteryError:'INVALID_PAYMENT'})
  await expect(api.recordPayment(payload)).rejects.toThrow()
  expect(observe).not.toHaveBeenCalled()
  await api.recordCustomerBill(payload)
  expect(observe).toHaveBeenCalledOnce()
  expect(observe.mock.calls[0][0].detail).toBe('owner')
 } finally {window.removeEventListener('khata-lottery-statement-committed',observe)}
})

it('reuses an uncertain final Save ID and wakes only the acknowledged actor statement',async()=>{
 const {lotteryCommitted}=await import('../customer-view/relay/wake')
 const received=vi.fn()
 window.addEventListener(lotteryCommitted,received)
 try {
  const payload={organizationId:'org',partyId:'party',saleId:'sale',expectedVersion:2,expectedStatus:'DRAFT'}
  const submit=()=>api.finalizeDailySellerEntry!(payload)
  bridge.request.mockRejectedValueOnce(new Error('offline'))
  await expect(submit()).rejects.toThrow()
  expect(received).not.toHaveBeenCalled()
  await api.updateDailySellerDraft('sale',payload)
  expect(received).not.toHaveBeenCalled()
  bridge.request.mockResolvedValueOnce({sale:{id:'sale',status:'POSTED'}})
  await expect(submit()).resolves.toMatchObject({id:'sale',status:'POSTED'})
  expect(bridge.request.mock.calls[2][1]).toEqual(bridge.request.mock.calls[0][1])
  expect(received).toHaveBeenCalledOnce()
  expect(received.mock.calls[0][0].detail).toBe('owner')
 } finally { window.removeEventListener(lotteryCommitted,received) }
})


it('requires an exact current ordinary workspace capability before issuing any combined seller write',async()=>{
 const payload={bill:{organizationId:'cp26-org',partyId:'p'},receipt:{totalAmountPaise:'100'}};
 const combined=()=>api.saveDailySellerWithReceipt!(payload);
 bridge.request.mockResolvedValueOnce({organization:{id:'cp26-org'}});await api.loadWorkspace('cp26-org');
 await expect(combined()).rejects.toMatchObject({code:'SELLER_COMBINED_NOT_AVAILABLE'});
 expect(bridge.request).toHaveBeenCalledTimes(1);
 bridge.request.mockResolvedValueOnce({organization:{id:'cp26-org'},serviceCapabilities:{sellerAtomicSaveV1:'true'}});await api.loadWorkspace('cp26-org');
 await expect(combined()).rejects.toMatchObject({code:'SELLER_COMBINED_NOT_AVAILABLE'});
 expect(bridge.request).toHaveBeenCalledTimes(2);
 bridge.request.mockResolvedValueOnce({organization:{id:'other'},serviceCapabilities:{sellerAtomicSaveV1:true}});await api.loadWorkspace('cp26-org');
 await expect(combined()).rejects.toMatchObject({code:'SELLER_COMBINED_NOT_AVAILABLE'});
 expect(bridge.request).toHaveBeenCalledTimes(3);
 bridge.request.mockResolvedValueOnce({organization:{id:'cp26-org'},serviceCapabilities:{sellerAtomicSaveV1:true}});await api.loadWorkspace('cp26-org');
 bridge.request.mockRejectedValueOnce(Error('uncertain'));
 await expect(combined()).rejects.toThrow();
 const submitted=bridge.request.mock.calls.at(-1)?.[1];
 expect(submitted).toMatchObject({method:'saveDailySellerWithReceipt',payload,operationId:expect.any(String)});
 expect(bridge.request.mock.calls.filter(([,command])=>['recordPayment','finalizeDailySellerEntry'].includes(command.method))).toHaveLength(0);
 bridge.request.mockResolvedValueOnce({sale:{status:'POSTED',id:'bill'},payment:{id:'receipt'}});
 await expect(combined()).resolves.toMatchObject({id:'bill'});
 expect(bridge.request.mock.calls.at(-1)?.[1].operationId).toBe(submitted.operationId);
 bridge.session.mockResolvedValue({data:{session:{user:{id:'other-owner'}}}});
 await expect(combined()).rejects.toMatchObject({code:'SELLER_COMBINED_NOT_AVAILABLE'});
 bridge.session.mockResolvedValue({data:{session:{user:{id:'owner'}}}});
 await expect(combined()).rejects.toMatchObject({code:'SELLER_COMBINED_NOT_AVAILABLE'});
});

it('revokes ordinary combined capability on a newer failed workspace read and ignores a stale positive response',async()=>{
 const submit=()=>api.saveDailySellerWithReceipt!({bill:{organizationId:'cp26-race'},receipt:{}});
 let release!:(value:unknown)=>void;
 bridge.request.mockImplementationOnce(()=>new Promise(r=>{release=r}));
 const old=api.loadWorkspace('cp26-race');
 await vi.waitFor(()=>expect(release).toBeTypeOf('function'));
 bridge.request.mockRejectedValueOnce(Error('unavailable'));
 await expect(api.loadWorkspace('cp26-race')).rejects.toThrow();
 release({organization:{id:'cp26-race'},serviceCapabilities:{sellerAtomicSaveV1:true}});
 await old;
 await expect(submit()).rejects.toMatchObject({code:'SELLER_COMBINED_NOT_AVAILABLE'});
 expect(bridge.request).toHaveBeenCalledTimes(2);
});


it('does not dispatch a combined write if a newer workspace read revokes capability during hashing',async()=>{
 const org='cp26-digest-race';
 bridge.request.mockResolvedValueOnce({organization:{id:org},serviceCapabilities:{sellerAtomicSaveV1:true}});
 await api.loadWorkspace(org);
 const original=crypto.subtle.digest.bind(crypto.subtle);
 let release!:()=>void;
 const spy=vi.spyOn(crypto.subtle,'digest').mockImplementationOnce((...args)=>new Promise(resolve=>{release=()=>{void original(...args).then(resolve)}}));
 try{
  const pending=api.saveDailySellerWithReceipt!({bill:{organizationId:org},receipt:{}});
  await vi.waitFor(()=>expect(release).toBeTypeOf('function'));
  bridge.request.mockResolvedValueOnce({organization:{id:org}});
  await api.loadWorkspace(org);
  release();
  await expect(pending).rejects.toMatchObject({code:'SELLER_COMBINED_NOT_AVAILABLE'});
  expect(bridge.request).toHaveBeenCalledTimes(2);
 }finally{spy.mockRestore();}
});

it('never forwards Android receipt operation metadata to the ordinary server',async()=>{
 const result=await lotteryFetch('/lottery/payments',{method:'POST',body:JSON.stringify({nativeReceiptOperationId:'11e11111-1111-4111-8111-111111111111'})})
 expect(result.status).toBe(422)
 expect(bridge.request).not.toHaveBeenCalled()
})
