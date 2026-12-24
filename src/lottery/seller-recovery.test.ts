import { readOnlineSellerRecovery } from '../accounting/api';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { recoverSellerEntry, readSellerRecoveryWorkspace, prepareLegacyPhoneSellerForSave, acknowledgeExactNativeLegacySeller } from './seller-recovery';
import { emptyDeviceLocalSnapshot, validateDeviceLocalSnapshot } from '../demo/store'
import { encryptFinancialBackup, generateFinancialBackupKey, inspectFinancialBackup } from '../sync/financial-backup'
import { lotteryStateKey } from '../sync/lottery-transfer'
import { runLottery } from './service';
import type { LotteryWorkspace } from '../../vendor/foundation-lottery/src/admin/models/lotteryAccountingTypes';
import type { LotteryAccountingClient } from '../../vendor/foundation-lottery/src/admin/models/lotteryAccountingClient';

vi.mock('../accounting/api',()=>({readOnlineSellerRecovery:vi.fn()}));
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();});
const actor='11111111-1111-7111-8111-111111111111';
beforeEach(()=>{vi.resetModules();vi.stubGlobal('indexedDB',new IDBFactory());});
async function fixture(){
 let state:unknown={};
 async function run(method:string,payload:Record<string,unknown>={}){const answer=await runLottery(state,{method,payload,operationId:crypto.randomUUID()},actor);state=answer.state;return answer.result;}
 const org=await run('createOrganization',{name:'Synthetic recovery'});
 const party=await run('createParty',{organizationId:org.id,name:'Synthetic seller',partyType:'SELLER',ticketRatePaise:'1000'});
 const scope={ownerKind:'PUBLIC_USER' as const,ownerId:actor,organizationId:org.id};
 const {getLotteryAccountingLocalStore}=await import('../../vendor/foundation-lottery/src/admin/models/lotteryAccountingLocalStore');
 const store=getLotteryAccountingLocalStore()!;
 const row={partyId:party.id,dispatchQuantity:'10',morningReturnQuantity:'1',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionRupees:'2'};
 await store.stageSellerRow(scope,'2026-11-16',row);await store.markSellerRowSyncError!(scope,'2026-11-16',row,'SELLER DRAFT CONFLICT');
 const record=(await store.listSellerRows(scope))[0];
 const api={saveDailySellerDraft:vi.fn(async payload=>(await run('createDailySellerDraft',payload)).sale),updateDailySellerDraft:vi.fn(async (id,payload)=>(await run('updateDailySellerDraft',{...payload,saleId:id})).sale)} as unknown as LotteryAccountingClient;
 const read=()=>run('getWorkspace',{organizationId:org.id}) as Promise<LotteryWorkspace>;
 return {store,scope,row,record,api,read,run,getState:()=>state,context:{store,scope,api,read,active:()=>true}};
}
it('retries the original operation once, verifies server readback and retains a recovery copy',async()=>{
 const f=await fixture();const op=await f.store.getSellerSyncOperation!(f.scope,f.record.occurredAt,f.record.partyId);
 await expect(recoverSellerEntry(f.context,f.record,'retry')).resolves.toBe('confirmed');
 expect(f.api.saveDailySellerDraft).toHaveBeenCalledWith(expect.objectContaining({operationId:op!.operationId,expectedVersion:0}));
 expect((await f.read()).draftSales).toHaveLength(1);
 expect(await f.store.listSellerRows(f.scope)).toEqual([]);expect(await f.store.listPendingOutbox(f.scope)).toEqual([]);
 expect(await f.store.listSellerRecoveryCopies!(f.scope)).toHaveLength(1);
 await expect(recoverSellerEntry(f.context,f.record,'retry')).rejects.toThrow('RECOVERY_LOCAL_CHANGED');
 expect(f.api.saveDailySellerDraft).toHaveBeenCalledOnce();
});
it('acknowledges an already saved identical draft without posting again',async()=>{
 const f=await fixture();const operation=await f.store.getSellerSyncOperation!(f.scope,f.record.occurredAt,f.record.partyId);
 await f.run('createDailySellerDraft',{organizationId:f.scope.organizationId,partyId:f.row.partyId,occurredAt:'2026-11-16',dispatchQuantity:'10',morningReturnQuantity:'1',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionPaise:'200',operationId:operation!.operationId,expectedVersion:0});
 const before=await f.read();await recoverSellerEntry(f.context,f.record,'retry');
 expect(f.api.saveDailySellerDraft).not.toHaveBeenCalled();expect(await f.read()).toEqual(before);
});
it('discards only the selected local change and archives it, preserving server accounting and other owner/company rows',async()=>{
 const f=await fixture();const other={...f.scope,organizationId:'other-company'};await f.store.stageSellerRow(other,'2026-11-16',f.row);
 const foreign={...f.scope,ownerId:'other-owner'};await f.store.stageSellerRow(foreign,'2026-11-16',f.row);
 await f.run('recordStockMovement',{organizationId:f.scope.organizationId,type:'RECEIPT',quantity:100});
 await f.run('recordSale',{organizationId:f.scope.organizationId,partyId:f.row.partyId,occurredAt:'2026-11-16',dispatchQuantity:'15',morningReturnQuantity:'0',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionPaise:'0'});
 await f.run('recordPayment',{organizationId:f.scope.organizationId,partyId:f.row.partyId,occurredAt:'2026-11-16',direction:'RECEIPT',totalAmountPaise:'6000',methodSplit:{cashPaise:'6000'}});
 const before=await f.read();expect(before.payments).toHaveLength(1);expect(before.ledgerEntries.length).toBeGreaterThan(0);
 await recoverSellerEntry(f.context,f.record,'discard');
 expect(await f.read()).toEqual(before);expect(await f.store.listSellerRows(other)).toHaveLength(1);expect(await f.store.listSellerRows(foreign)).toHaveLength(1);
 expect(await f.store.listSellerRecoveryCopies!(f.scope)).toHaveLength(1);expect(f.api.saveDailySellerDraft).not.toHaveBeenCalled();
});
it('preserves local data on offline read, switched actor or newer local edits',async()=>{
 const f=await fixture();await expect(recoverSellerEntry({...f.context,read:async()=>{throw Error('offline')}},f.record,'discard')).rejects.toThrow('offline');
 await expect(recoverSellerEntry({...f.context,active:()=>false},f.record,'retry')).rejects.toThrow('RECOVERY_SCOPE_INVALID');
 const changedRead=async()=>{await f.store.stageSellerRow(f.scope,f.record.occurredAt,{...f.row,dispatchQuantity:'12'});return f.read();};
 await expect(recoverSellerEntry({...f.context,read:changedRead},f.record,'discard')).rejects.toThrow('RECOVERY_LOCAL_CHANGED');
 expect((await f.store.listSellerRows(f.scope))[0].row.dispatchQuantity).toBe('12');expect(await f.store.listPendingOutbox(f.scope)).toHaveLength(1);
});
it('does not silently replace a different server entry',async()=>{
 const f=await fixture();await f.run('createDailySellerDraft',{organizationId:f.scope.organizationId,partyId:f.row.partyId,occurredAt:'2026-11-16',dispatchQuantity:'15',morningReturnQuantity:'0',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionPaise:'0'});
 const before=await f.read();await expect(recoverSellerEntry(f.context,f.record,'retry')).rejects.toThrow('RECOVERY_SERVER_DIFFERS');
 expect(await f.read()).toEqual(before);expect(await f.store.listSellerRows(f.scope)).toHaveLength(1);expect(f.api.updateDailySellerDraft).not.toHaveBeenCalled();
});

it('rolls back local resolution if recovery-copy storage fails',async()=>{
 const f=await fixture();const outbox=await f.store.getSellerSyncOperation!(f.scope,f.record.occurredAt,f.record.partyId);
 const original=IDBObjectStore.prototype.put;
 vi.spyOn(IDBObjectStore.prototype,'put').mockImplementation(function(this:IDBObjectStore,value,...rest){
   if(value?.entityType==='SELLER_RECOVERY')throw Error('copy write failed');
   return original.call(this,value,...rest);
 });
 await expect(f.store.resolveSellerRecovery!(f.scope,f.record,outbox,'discarded')).rejects.toThrow('copy write failed');
 expect(await f.store.listSellerRows(f.scope)).toEqual([f.record]);expect(await f.store.listPendingOutbox(f.scope)).toHaveLength(1);expect(await f.store.listSellerRecoveryCopies!(f.scope)).toEqual([]);
});
it('reads only the selected party/day and verifies the returned identity',async()=>{
 const f=await fixture();const workspace=await f.read();const request={organizationId:f.scope.organizationId,partyId:f.row.partyId,occurredAt:f.record.occurredAt};
 const snapshot={organization:workspace.organization,partyId:f.row.partyId,occurredAt:f.record.occurredAt,draftSales:[],sales:[]};
 vi.mocked(readOnlineSellerRecovery).mockResolvedValue({actor,version:1,snapshot});
 expect((await readSellerRecoveryWorkspace(actor,request)).organization.id).toBe(f.scope.organizationId);
 expect(readOnlineSellerRecovery).toHaveBeenCalledWith(actor,request);
 vi.mocked(readOnlineSellerRecovery).mockResolvedValue({actor:'other',version:1,snapshot});
 await expect(readSellerRecoveryWorkspace(actor,request)).rejects.toThrow('RECOVERY_SCOPE_INVALID');
});
it('keeps the outbox after an uncertain server acknowledgement and safely confirms on the next retry',async()=>{
 const f=await fixture();let count=0;
 const read=async()=>{count++;if(count===2)throw Error('confirmation offline');return f.read();};
 await expect(recoverSellerEntry({...f.context,read},f.record,'retry')).rejects.toThrow('confirmation offline');
 expect(await f.store.listPendingOutbox(f.scope)).toHaveLength(1);
 await recoverSellerEntry(f.context,f.record,'retry');expect(f.api.saveDailySellerDraft).toHaveBeenCalledOnce();expect((await f.read()).draftSales).toHaveLength(1);
});

it('atomically rejects a competing recovery from a second browser connection',async()=>{
 const f=await fixture();const operation=await f.store.getSellerSyncOperation!(f.scope,f.record.occurredAt,f.record.partyId);
 vi.resetModules();const {getLotteryAccountingLocalStore}=await import('../../vendor/foundation-lottery/src/admin/models/lotteryAccountingLocalStore');
 const second=getLotteryAccountingLocalStore()!;
 const results=await Promise.allSettled([
  f.store.resolveSellerRecovery!(f.scope,f.record,operation,'discarded'),
  second.resolveSellerRecovery!(f.scope,f.record,operation,'discarded'),
 ]);
 expect(results.filter(result=>result.status==='fulfilled')).toHaveLength(1);
 expect(results.filter(result=>result.status==='rejected')).toHaveLength(1);
 expect(await f.store.listSellerRecoveryCopies!(f.scope)).toHaveLength(1);
});

it('updates a genuinely unsent edit using its original draft ID and expected revision',async()=>{
 const f=await fixture();const sale=await f.run('createDailySellerDraft',{organizationId:f.scope.organizationId,partyId:f.row.partyId,occurredAt:'2026-11-16',dispatchQuantity:'10',morningReturnQuantity:'1',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionPaise:'200'});
 const saved=sale.sale;
 const edited={...f.row,saleId:saved.id,status:'DRAFT' as const,syncVersion:saved.syncVersion,dispatchQuantity:'12'};
 await f.store.stageSellerRow(f.scope,f.record.occurredAt,edited);
 const pending=(await f.store.listSellerRows(f.scope))[0];const operation=await f.store.getSellerSyncOperation!(f.scope,pending.occurredAt,pending.partyId);
 await recoverSellerEntry(f.context,pending,'retry');
 expect(f.api.updateDailySellerDraft).toHaveBeenCalledWith(saved.id,expect.objectContaining({operationId:operation!.operationId,expectedVersion:operation!.expectedVersion}));
 const after=await f.read();expect(after.draftSales).toHaveLength(1);expect(after.draftSales[0].dispatchQuantity).toBe(12);
});

it('retains pending recovery when fallback storage cannot be marked, even after server save',async()=>{
 const f=await fixture();await expect(recoverSellerEntry({...f.context,beforeResolve:()=>{throw Error('fallback unavailable')}},f.record,'retry')).rejects.toThrow('fallback unavailable');
 expect(await f.store.listPendingOutbox(f.scope)).toHaveLength(1);expect((await f.read()).draftSales).toHaveLength(1);
 await recoverSellerEntry(f.context,f.record,'retry');expect(f.api.saveDailySellerDraft).toHaveBeenCalledOnce();
});

it('recovers a wrong-day local bill identity onto the reviewed day without altering neighbouring bills or payments',async()=>{
 const f=await fixture();
 const save=async(day:string,commission:string)=> (await f.run('createDailySellerDraft',{organizationId:f.scope.organizationId,partyId:f.row.partyId,occurredAt:day,dispatchQuantity:'10',morningReturnQuantity:'1',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionPaise:commission})).sale;
 await save('2026-11-14','0'); const previous=await save('2026-11-15','100'); const target=await save('2026-11-16','0');
 const mixed={...f.row,saleId:previous.id,reference:previous.reference,syncVersion:previous.syncVersion};
 await f.store.stageSellerRow(f.scope,'2026-11-16',mixed);
 const pending=(await f.store.listSellerRows(f.scope))[0];const before=await f.read();
 await expect(recoverSellerEntry(f.context,pending,'retry')).rejects.toThrow('RECOVERY_SERVER_DIFFERS');
 const reviewed=before.draftSales.find(sale=>sale.id===target.id)!;
 await recoverSellerEntry(f.context,pending,'keep-local',reviewed);
 const after=await f.read();
 expect(after.draftSales).toHaveLength(3);
 expect(after.draftSales.filter(sale=>sale.id!==target.id)).toEqual(before.draftSales.filter(sale=>sale.id!==target.id));
 expect(after.draftSales.find(sale=>sale.id===target.id)?.commissionPaise).toBe('200');
 expect(after.payments).toEqual(before.payments);
 expect(f.api.updateDailySellerDraft).toHaveBeenCalledWith(target.id,expect.objectContaining({expectedVersion:target.syncVersion,occurredAt:'2026-11-16'}));
 expect(await f.store.listPendingOutbox(f.scope)).toHaveLength(0);
 expect(await f.store.listSellerRecoveryCopies!(f.scope)).toHaveLength(1);
});

it('refuses keeping phone values when the reviewed server revision changed',async()=>{
 const f=await fixture();await f.run('createDailySellerDraft',{organizationId:f.scope.organizationId,partyId:f.row.partyId,occurredAt:'2026-11-16',dispatchQuantity:'20',morningReturnQuantity:'0',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionPaise:'0'});
 const reviewed=(await f.read()).draftSales[0];
 await f.run('updateDailySellerDraft',{organizationId:f.scope.organizationId,saleId:reviewed.id,partyId:f.row.partyId,occurredAt:'2026-11-16',dispatchQuantity:'21',morningReturnQuantity:'0',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionPaise:'0',expectedVersion:reviewed.syncVersion});
 const before=await f.read();
 await expect(recoverSellerEntry(f.context,f.record,'keep-local',reviewed)).rejects.toThrow('RECOVERY_SERVER_CHANGED');
 expect(await f.read()).toEqual(before);expect(await f.store.listSellerRows(f.scope)).toHaveLength(1);
 expect(f.api.updateDailySellerDraft).not.toHaveBeenCalled();
});

it('reuses the same recovery operation after a request fails before acknowledgement',async()=>{
 const f=await fixture();await f.run('createDailySellerDraft',{organizationId:f.scope.organizationId,partyId:f.row.partyId,occurredAt:'2026-11-16',dispatchQuantity:'20',morningReturnQuantity:'0',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionPaise:'0'});
 const reviewed=(await f.read()).draftSales[0];
 vi.mocked(f.api.updateDailySellerDraft).mockRejectedValueOnce(Error('offline'));
 await expect(recoverSellerEntry(f.context,f.record,'keep-local',reviewed)).rejects.toThrow('offline');
 await recoverSellerEntry(f.context,f.record,'keep-local',reviewed);
 const calls=vi.mocked(f.api.updateDailySellerDraft).mock.calls;
 expect(calls).toHaveLength(2);expect(calls[0][1].operationId).toBe(calls[1][1].operationId);
 expect((await f.read()).draftSales).toHaveLength(1);
});

it('keeps posted accounting immutable when phone values differ',async()=>{
 const f=await fixture();await f.run('recordStockMovement',{organizationId:f.scope.organizationId,type:'RECEIPT',quantity:100});
 await f.run('recordSale',{organizationId:f.scope.organizationId,partyId:f.row.partyId,occurredAt:'2026-11-16',dispatchQuantity:'20',morningReturnQuantity:'0',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionPaise:'0'});
 const before=await f.read();
 await expect(recoverSellerEntry(f.context,f.record,'keep-local',before.sales[0])).rejects.toThrow('RECOVERY_POSTED_ENTRY');
 expect(await f.read()).toEqual(before);expect(await f.store.listPendingOutbox(f.scope)).toHaveLength(1);expect(f.api.updateDailySellerDraft).not.toHaveBeenCalled();
});

it('rejects malformed and cross-scope bounded responses without clearing a local entry',async()=>{
 const f=await fixture();const request={organizationId:f.scope.organizationId,partyId:f.row.partyId,occurredAt:f.record.occurredAt};
 const good={organization:{id:f.scope.organizationId,userLedgerStorage:'CLOUD'},partyId:f.row.partyId,occurredAt:f.record.occurredAt,draftSales:[],sales:[]};
 for(const snapshot of [{...good,partyId:'foreign'},{...good,occurredAt:'2026-11-15'},{...good,organization:{...good.organization,userLedgerStorage:'DEVICE'}},{...good,draftSales:[{id:'invalid',partyId:f.row.partyId}]},{...good,draftSales:[null]}]) {
  vi.mocked(readOnlineSellerRecovery).mockResolvedValue({actor,version:1,snapshot});
  await expect(readSellerRecoveryWorkspace(actor,request)).rejects.toThrow(/RECOVERY_/);
 }
 expect(await f.store.listSellerRows(f.scope)).toHaveLength(1);
});

async function expectRetainedSeller(f: Awaited<ReturnType<typeof fixture>>) {
 expect(await f.store.listSellerRows(f.scope)).toEqual([f.record])
 expect(await f.store.listPendingOutbox(f.scope)).toHaveLength(1)
 expect(await f.store.listSellerRecoveryCopies!(f.scope)).toEqual([])
}

it.each([
 ['does not confirm a recovered seller draft without an exact authoritative readback','RECOVERY_NOT_CONFIRMED'],
 ['does not remove the local operation when confirmation arrives for a foreign workspace','RECOVERY_SCOPE_INVALID'],
] as const)('%s', async (_label,code) => {
 const f=await fixture()
 const initial=await f.read()
 const read=vi.fn()
  .mockResolvedValueOnce(initial)
  .mockImplementationOnce(async () => {
   if (code==='RECOVERY_NOT_CONFIRMED') return initial
   const updated=await f.read()
   return {...updated,organization:{...updated.organization,id:crypto.randomUUID()}}
  })
 await expect(recoverSellerEntry({...f.context,read},f.record,'retry')).rejects.toThrow(code)
 expect(read).toHaveBeenCalledTimes(2)
 expect(f.api.saveDailySellerDraft).toHaveBeenCalledOnce()
 await expectRetainedSeller(f)
 expect((await f.read()).payments).toEqual(initial.payments)
})

it('does not send an operation that was not durably retained for this seller row', async () => {
 const f=await fixture()
 const operation=await f.store.getSellerSyncOperation!(f.scope,f.record.occurredAt,f.record.partyId)
 expect(operation).not.toBeNull()
 const getSellerSyncOperation=vi.fn()
  .mockResolvedValueOnce(null)
  .mockResolvedValueOnce({...operation,payload:{...f.row,dispatchQuantity:'20'}})
 const store={...f.store,getSellerSyncOperation}
 for (const attempt of [1,2]) {
  await expect(recoverSellerEntry({...f.context,store},f.record,'retry')).rejects.toThrow('RECOVERY_OPERATION_MISSING')
  expect(getSellerSyncOperation).toHaveBeenCalledTimes(attempt)
 }
 expect(f.api.saveDailySellerDraft).not.toHaveBeenCalled()
 await expectRetainedSeller(f)
})

it('does not guess which authoritative seller row to use when readback is ambiguous', async () => {
 const f=await fixture()
 const created=await f.run('createDailySellerDraft',{organizationId:f.scope.organizationId,partyId:f.row.partyId,occurredAt:'2026-11-16',
  dispatchQuantity:'10',morningReturnQuantity:'1',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionPaise:'200'})
 const actual=await f.read()
 const ambiguous={...actual,draftSales:[created.sale,{...created.sale,id:crypto.randomUUID()}]}
 await expect(recoverSellerEntry({...f.context,read:async()=>ambiguous},f.record,'retry')).rejects.toThrow('RECOVERY_AMBIGUOUS')
 expect(f.api.saveDailySellerDraft).not.toHaveBeenCalled()
 expect(f.api.updateDailySellerDraft).not.toHaveBeenCalled()
 await expectRetainedSeller(f)
})

it('retains a committed draft and local operation if the owner switches before acknowledgement', async () => {
 const f=await fixture()
 let reads=0
 const read=async()=>{
  reads++
  return f.read()
 }
 const active=()=>reads<2
 await expect(recoverSellerEntry({...f.context,read,active},f.record,'retry')).rejects.toThrow('RECOVERY_SCOPE_INVALID')
 expect((await f.read()).draftSales).toHaveLength(1)
 await expectRetainedSeller(f)
 await expect(recoverSellerEntry(f.context,f.record,'retry')).resolves.toBe('confirmed')
 expect(f.api.saveDailySellerDraft).toHaveBeenCalledOnce()
 expect((await f.read()).draftSales).toHaveLength(1)
})

it('does not send a seller draft when the scope becomes inactive after its authoritative lookup', async () => {
 const f=await fixture()
 const active=vi.fn().mockReturnValueOnce(true).mockReturnValue(false)
 await expect(recoverSellerEntry({...f.context,active},f.record,'retry')).rejects.toThrow('RECOVERY_SCOPE_INVALID')
 expect(f.api.saveDailySellerDraft).not.toHaveBeenCalled()
 expect((await f.read()).draftSales).toEqual([])
 await expectRetainedSeller(f)
})

it('repairs acknowledgement without reapplying already matching reviewed phone values', async () => {
 const f=await fixture()
 const original=await f.store.getSellerSyncOperation!(f.scope,f.record.occurredAt,f.record.partyId)
 await f.run('createDailySellerDraft',{organizationId:f.scope.organizationId,partyId:f.row.partyId,
  occurredAt:f.record.occurredAt,dispatchQuantity:'10',morningReturnQuantity:'1',dayReturnQuantity:'0',
  eveningReturnQuantity:'0',commissionPaise:'200',operationId:original!.operationId,expectedVersion:0})
 const before=await f.read()
 await expect(recoverSellerEntry(f.context,f.record,'keep-local',before.draftSales[0])).resolves.toBe('confirmed')
 expect(await f.read()).toEqual(before)
 expect(f.api.saveDailySellerDraft).not.toHaveBeenCalled()
 expect(f.api.updateDailySellerDraft).not.toHaveBeenCalled()
 expect(await f.store.listPendingOutbox(f.scope)).toEqual([])
 expect(await f.store.listSellerRecoveryCopies!(f.scope)).toHaveLength(1)
})

it('does not create a replacement draft for reviewed local values without a durable operation', async () => {
 const f=await fixture()
 const getSellerSyncOperation=async()=>null
 await expect(recoverSellerEntry({...f.context,store:{...f.store,getSellerSyncOperation}},f.record,'keep-local',null))
  .rejects.toThrow('RECOVERY_OPERATION_MISSING')
 expect(f.api.saveDailySellerDraft).not.toHaveBeenCalled()
 expect((await f.read()).draftSales).toEqual([])
 await expectRetainedSeller(f)
})


it('reopens an interrupted seller draft without treating browser working rows as financial backup records', async () => {
 const f = await fixture()
 await f.run('recordStockMovement', {organizationId:f.scope.organizationId, type:'RECEIPT', quantity:25})
 await f.run('recordSale', {organizationId:f.scope.organizationId, partyId:f.row.partyId, occurredAt:'2026-11-15',
   dispatchQuantity:'8', morningReturnQuantity:'0', dayReturnQuantity:'0', eveningReturnQuantity:'0', commissionPaise:'0'})
 await f.run('recordPayment', {organizationId:f.scope.organizationId, partyId:f.row.partyId, occurredAt:'2026-11-15',
   direction:'RECEIPT', totalAmountPaise:'2500', methodSplit:{cashPaise:'2500'}})
 const pending = (await f.store.listPendingOutbox(f.scope))[0]
 expect(pending.operationId).toBeTruthy()
 let reads=0
 const interruptRead = async () => {
   if (++reads === 2) throw Error('synthetic confirmation interrupted')
   return f.read()
 }
 await expect(recoverSellerEntry({...f.context, read:interruptRead}, f.record, 'retry')).rejects.toThrow('synthetic confirmation interrupted')
 const saved = await f.read()
 expect(saved.payments).toHaveLength(1)
 expect(saved.draftSales).toHaveLength(1)
 expect(saved.summary.methodBalances).toMatchObject({cashPaise:'2500',bankPaise:'0',pwtPaise:'0'})
 const canonicalDraft = saved.draftSales[0]
 const unsentDate = '2026-11-17'
 await f.store.stageSellerRow(f.scope,unsentDate,{...f.row,dispatchQuantity:'21'})
 const unsent=(await f.store.getSellerSyncOperation!(f.scope,unsentDate,f.row.partyId))!
 expect(unsent.operationId).not.toBe(pending.operationId)

 const financial = emptyDeviceLocalSnapshot()
 financial.workspaceEvents[lotteryStateKey]={payload:'',result:f.getState()}
 const recoveryKey=generateFinancialBackupKey()
 const archive=await encryptFinancialBackup(actor,financial,recoveryKey)
 const snapshot=validateDeviceLocalSnapshot(await inspectFinancialBackup(archive,actor,recoveryKey))
 expect(Object.keys(snapshot.workspaceEvents)).toEqual([lotteryStateKey])
 const canonicalText=JSON.stringify(snapshot)
 expect(canonicalText).toContain(pending.operationId) // Canonical server receipt, not a browser outbox row.
 expect(canonicalText).not.toContain(unsent.operationId)
 const onRestore=await runLottery(snapshot.workspaceEvents[lotteryStateKey].result,
   {method:'getWorkspace',payload:{organizationId:f.scope.organizationId}},actor)
 expect(onRestore.result.draftSales.map((sale:{id:string})=>sale.id)).toEqual([canonicalDraft.id])
 expect(onRestore.result.sales.map((sale:{id:string})=>sale.id)).toEqual(saved.sales.map(sale=>sale.id))
 expect(onRestore.result.ledgerEntries).toEqual(saved.ledgerEntries)
 expect(onRestore.result.payments).toEqual(saved.payments)

 vi.resetModules()
 const {getLotteryAccountingLocalStore}=await import('../../vendor/foundation-lottery/src/admin/models/lotteryAccountingLocalStore')
 const reopened=getLotteryAccountingLocalStore()!
 const rows=await reopened.listSellerRows(f.scope)
 const record=rows.find(row=>row.occurredAt===f.record.occurredAt)!
 expect(rows.find(row=>row.occurredAt===unsentDate)?.row.dispatchQuantity).toBe('21')
 expect((await reopened.listPendingOutbox(f.scope)).map(op=>op.operationId).sort()).toEqual([pending.operationId,unsent.operationId].sort())
 await expect(recoverSellerEntry({...f.context, store:reopened},record,'retry')).resolves.toBe('confirmed')
 expect(f.api.saveDailySellerDraft).toHaveBeenCalledTimes(1)
 expect((await reopened.listPendingOutbox(f.scope)).map(op=>op.operationId)).toEqual([unsent.operationId])
 expect((await f.read()).draftSales.map(sale=>sale.id)).toEqual([canonicalDraft.id])
 expect((await f.read()).ledgerEntries).toEqual(saved.ledgerEntries)
})

it('keeps an allowlisted failure for a backdated device-only row without creating a cloud operation', async () => {
 const {store,scope,row}=await fixture()
 const date='2026-11-15'
 await store.stageSellerRow(scope,date,row,'DEVICE')
 await store.markSellerRowSyncError!(scope,date,row,'NEGATIVE_STOCK')
 expect(await store.getSellerSyncOperation!(scope,date,row.partyId)).toBeNull()
 expect(await store.loadSellerRows(scope,date)).toMatchObject([{syncState:'ERROR',failureCode:'NEGATIVE_STOCK'}])
 expect(await store.loadSellerRows({...scope,ownerId:crypto.randomUUID()},date)).toEqual([])
 await store.markSellerRowSyncError!(scope,date,row,'private details must not persist on the row')
 expect((await store.loadSellerRows(scope,date))[0]).not.toHaveProperty('failureCode')
 await store.stageSellerRow(scope,date,row,'DEVICE')
 expect(await store.loadSellerRows(scope,date)).toMatchObject([{syncState:'LOCAL_SAVED'}])
})

it('hides only exact pending copies of a posted Seller sale, not unsent edits or different identities', async () => {
 const {sellerWorkingRecordMatchesPosted}=await import('../../vendor/foundation-lottery/src/admin/models/lotteryAccountingLocalProjection')
 const {record}=await fixture()
 const row={partyId:record.partyId,saleId:'posted',status:'POSTED' as const,syncVersion:4,dispatchQuantity:'500',
  morningReturnQuantity:'30',dayReturnQuantity:'20',eveningReturnQuantity:'50',commissionRupees:'50.00'}
 const pending={...record,row,syncState:'PENDING' as const}
 const posted={id:'posted',partyId:record.partyId,occurredAt:record.occurredAt,status:'POSTED',syncVersion:4,dispatchQuantity:500,
  morningReturnQuantity:30,dayReturnQuantity:20,eveningReturnQuantity:50,commissionPaise:'5000'}
 const workspace={sales:[posted]} as unknown as LotteryWorkspace
 expect(sellerWorkingRecordMatchesPosted(workspace,pending)).toBe(true)
 for(const diff of [{row:{...row,dayReturnQuantity:'0'}},{row:{...row,saleId:undefined}},{row:{...row,syncVersion:3}},
  {row:{...row,commissionRupees:'51'}},{occurredAt:'2026-11-17'},{syncState:'ERROR' as const},{partyId:'other-party'}]){
  expect(sellerWorkingRecordMatchesPosted(workspace,{...pending,...diff})).toBe(false)
 }
})

it('one-save recovery never creates an outbox or replaces an unresolved legacy operation', async () => {
 const f = await fixture()
 const legacy = await f.store.listPendingOutbox(f.scope)
 const row = {...f.row, dispatchQuantity:'12'}
 await expect(f.store.stageSellerRow(f.scope, f.record.occurredAt, row, 'RECOVERY_ONLY')).rejects.toThrow('SELLER_LEGACY_RECOVERY_REQUIRED')
 expect(await f.store.loadSellerRows(f.scope, f.record.occurredAt)).toEqual([f.record])
 expect(await f.store.listPendingOutbox(f.scope)).toEqual(legacy)
 await f.store.stageSellerRow(f.scope, '2026-11-17', row, 'RECOVERY_ONLY')
 expect(await f.store.loadSellerRows(f.scope, '2026-11-17')).toMatchObject([{ row, syncState:'LOCAL_SAVED' }])
 expect(await f.store.listPendingOutbox(f.scope)).toEqual(legacy)
})

it('adopts an exact unsent older seller without posting, retains recovery and posts once through deliberate Save', async()=>{
 const f=await fixture(); const date=f.record.occurredAt;
 await f.run('recordPayment',{organizationId:f.scope.organizationId,partyId:f.row.partyId,occurredAt:date,
  direction:'RECEIPT',totalAmountPaise:'300',methodSplit:{cashPaise:'300'}})
 const before=await f.read()
 await prepareLegacyPhoneSellerForSave(f.context,f.row,date)
 expect(await f.read()).toEqual(before)
 expect(await f.store.listSellerRecoveryCopies!(f.scope)).toHaveLength(1)
 expect(await f.store.listPendingOutbox(f.scope)).toEqual([])
 expect(await f.store.listSellerRows(f.scope)).toMatchObject([{syncState:'LOCAL_SAVED',row:f.row}])
 await prepareLegacyPhoneSellerForSave(f.context,f.row,date)
 expect(await f.store.listSellerRecoveryCopies!(f.scope)).toHaveLength(1)
 const payload={organizationId:f.scope.organizationId,partyId:f.row.partyId,occurredAt:date,dispatchQuantity:'10',
  morningReturnQuantity:'1',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionPaise:'200',expectedStatus:'NEW',expectedVersion:0}
 await f.run('finalizeDailySellerEntry',payload)
 await expect(f.run('finalizeDailySellerEntry',payload)).rejects.toThrow('SELLER_FINAL_CONFLICT')
 const after=await f.read(); expect(after.sales).toHaveLength(1); expect(after.payments).toEqual(before.payments)
 expect(after.summary.stock.closing).toBe('-9')
})
it('retains old pending accounting if the row changed, already exists, scope changed or archive failed',async()=>{
 const f=await fixture(); const date=f.record.occurredAt
 const adopt=(context=f.context,row=f.row)=>prepareLegacyPhoneSellerForSave(context,row,date)
 await expect(adopt(f.context,{...f.row,dispatchQuantity:'12'})).rejects.toThrow('SELLER_LEGACY_RECOVERY_REQUIRED')
 await expect(adopt({...f.context,active:()=>false})).rejects.toThrow('SELLER_LEGACY_RECOVERY_REQUIRED')
 const original=IDBObjectStore.prototype.put
 const spy=vi.spyOn(IDBObjectStore.prototype,'put').mockImplementation(function(this:IDBObjectStore,value,...args){
   if(value?.entityType==='SELLER_RECOVERY') throw Error('copy failed')
   return original.call(this,value,...args)
 })
 await expect(adopt()).rejects.toThrow('copy failed');spy.mockRestore()
 await f.run('createDailySellerDraft',{organizationId:f.scope.organizationId,partyId:f.row.partyId,occurredAt:date,
  dispatchQuantity:'11',morningReturnQuantity:'0',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionPaise:'0'})
 await expect(adopt()).rejects.toThrow('SELLER_LEGACY_RECOVERY_REQUIRED')
 await expectRetainedSeller(f)
})

it('automatically acknowledges only an exactly matching posted legacy bill without replaying money',async()=>{
 const f=await fixture()
 const empty=await f.read()
 expect(await acknowledgeExactNativeLegacySeller(f.context,f.record,empty)).toBe(false)
 await f.run('finalizeDailySellerEntry',{organizationId:f.scope.organizationId,partyId:f.row.partyId,occurredAt:f.record.occurredAt,
  dispatchQuantity:'10',morningReturnQuantity:'1',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionPaise:'200',expectedStatus:'NEW',expectedVersion:0})
 const posted=await f.read()
 expect(await acknowledgeExactNativeLegacySeller(f.context,f.record,posted)).toBe(true)
 expect(await f.read()).toEqual(posted)
 expect(await f.store.listSellerRows(f.scope)).toEqual([])
 expect(await f.store.listSellerRecoveryCopies!(f.scope)).toHaveLength(1)
 expect(f.api.saveDailySellerDraft).not.toHaveBeenCalled()
 expect((await f.read()).payments).toEqual([])
})

it('restores an exact versioned legacy draft for one explicit final Save, but refuses a changed version',async()=>{
 const f=await fixture()
 const previous=await f.run('createDailySellerDraft',{organizationId:f.scope.organizationId,partyId:f.row.partyId,occurredAt:f.record.occurredAt,
  dispatchQuantity:'10',morningReturnQuantity:'1',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionPaise:'200'})
 const row={...f.row,saleId:previous.sale.id,status:'DRAFT' as const,syncVersion:previous.sale.syncVersion}
 await f.store.stageSellerRow(f.scope,f.record.occurredAt,row)
 const workspace=await f.read()
 const staleRead=async()=>({...workspace,draftSales:workspace.draftSales.map(sale=>({...sale,syncVersion:(sale.syncVersion??0)+1}))})
 await expect(prepareLegacyPhoneSellerForSave({...f.context,read:staleRead},row,f.record.occurredAt)).rejects.toThrow('SELLER_LEGACY_RECOVERY_REQUIRED')
 await prepareLegacyPhoneSellerForSave(f.context,row,f.record.occurredAt)
 expect(await f.read()).toEqual(workspace)
 await f.run('finalizeDailySellerEntry',{organizationId:f.scope.organizationId,partyId:row.partyId,occurredAt:f.record.occurredAt,saleId:row.saleId,
   dispatchQuantity:row.dispatchQuantity,morningReturnQuantity:row.morningReturnQuantity,dayReturnQuantity:row.dayReturnQuantity,
   eveningReturnQuantity:row.eveningReturnQuantity,commissionPaise:'200',expectedVersion:row.syncVersion,expectedStatus:'DRAFT'})
 expect((await f.read()).sales).toHaveLength(1)
 expect((await f.read()).draftSales).toEqual([])
 expect((await f.read()).payments).toEqual([])
})
