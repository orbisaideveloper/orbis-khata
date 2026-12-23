import { afterEach, expect, it, vi } from 'vitest'
import { readSellerRecoveryWorkspace, recoverSellerEntry } from './seller-recovery'
import { projectPhoneSellerRecovery } from './seller-recovery-phone'
import { readOnlineSellerRecovery } from '../accounting/api'
import { readNativeSellerRecovery } from '../native-local/runtime'
import type { AccountingSellerWorkingRecord, LotteryAccountingLocalStore } from '../../vendor/foundation-lottery/src/admin/models/lotteryAccountingLocalStore'
import type { LotteryAccountingClient } from '../../vendor/foundation-lottery/src/admin/models/lotteryAccountingClient'
vi.mock('../native-local/route',()=>({androidLocalFirst:()=>true}))
vi.mock('../accounting/api',()=>({readOnlineSellerRecovery:vi.fn()}))
vi.mock('../native-local/runtime',()=>({readNativeSellerRecovery:vi.fn()}))
afterEach(()=>{vi.resetAllMocks();vi.unstubAllEnvs()})
const actor='fixture-owner'
const request={organizationId:'fixture-org',partyId:'fixture-seller',occurredAt:'2026-12-19'}
const row={partyId:request.partyId,dispatchQuantity:'500',morningReturnQuantity:'30',dayReturnQuantity:'20',eveningReturnQuantity:'50',commissionRupees:'50'}
const org={id:request.organizationId,userLedgerStorage:'CLOUD'}
const synthetic={
 foundationAccountingOrganization:[org],
 foundationAccountingParty:[{id:request.partyId,organizationId:org.id,partyType:'SELLER'}],
 foundationLotterySale:[
  {id:'fixture-1',organizationId:org.id,partyId:request.partyId,reference:'fixture',occurredAt:request.occurredAt,status:'POSTED',
   dispatchQuantity:500,morningReturnQuantity:30,dayReturnQuantity:20,eveningReturnQuantity:50,commissionPaise:'5000'},
  {id:'outside',organizationId:'outside-org',partyId:request.partyId,occurredAt:request.occurredAt,status:'POSTED'},
 ],
}
it.each(['true','false'])('reads the same phone record with QA flag %s; never falls back to production when local read fails',async(flag)=>{
 vi.stubEnv('VITE_KHATA_QA_CENTRE',flag)
 const result=projectPhoneSellerRecovery(synthetic,request)
 vi.mocked(readNativeSellerRecovery).mockResolvedValueOnce(result).mockRejectedValueOnce(new Error('RECOVERY_SCOPE_INVALID'))
 await expect(readSellerRecoveryWorkspace(actor,request)).resolves.toEqual(result)
 await expect(readSellerRecoveryWorkspace(actor,request)).rejects.toThrow('RECOVERY_SCOPE_INVALID')
 expect(readNativeSellerRecovery).toHaveBeenCalledWith(actor,request)
 expect(readOnlineSellerRecovery).not.toHaveBeenCalled()
 expect(result.sales.map(s=>s.id)).toEqual(['fixture-1'])
 expect(()=>projectPhoneSellerRecovery(synthetic,{...request,partyId:'outside'})).toThrow('RECOVERY_SCOPE_INVALID')
 expect(projectPhoneSellerRecovery(synthetic,{...request,occurredAt:'2026-12-21'}).sales).toEqual([])
 expect(()=>projectPhoneSellerRecovery({...synthetic,foundationLotterySale:[...synthetic.foundationLotterySale,
  {...synthetic.foundationLotterySale[0],id:'duplicate'}]},request)).toThrow('RECOVERY_AMBIGUOUS')
})
it.each(['true','false'])('QA flag %s: acknowledges an identical posting or archives only; never replays a legacy cloud draft', async(flag)=>{
 vi.stubEnv('VITE_KHATA_QA_CENTRE',flag)
 const scope={ownerKind:'PUBLIC_USER' as const,ownerId:actor,organizationId:org.id}
 const record={key:'fixture',row,partyId:row.partyId,occurredAt:request.occurredAt,syncState:'PENDING'} as AccountingSellerWorkingRecord
 const resolve=vi.fn().mockResolvedValue(undefined)
 const store={resolveSellerRecovery:resolve,listSellerRows:vi.fn().mockResolvedValue([record]),getSellerSyncOperation:vi.fn().mockResolvedValue(null)} as unknown as LotteryAccountingLocalStore
 const save=vi.fn()
 const api={saveDailySellerDraft:save,updateDailySellerDraft:save} as unknown as LotteryAccountingClient
 const ctx={scope,store,api,active:()=>true,read:async()=>projectPhoneSellerRecovery(synthetic,request)}
 await expect(recoverSellerEntry(ctx,record,'retry')).resolves.toBe('confirmed')
 expect(resolve).toHaveBeenLastCalledWith(scope,record,null,'confirmed')
 const missing={...ctx,read:async()=>({organization:org,sales:[],draftSales:[]})}
 await expect(recoverSellerEntry(missing,record,'retry')).rejects.toThrow('RECOVERY_PHONE_NOT_CONFIRMED')
 await expect(recoverSellerEntry(ctx,record,'keep-local')).rejects.toThrow('RECOVERY_PHONE_NOT_CONFIRMED')
 expect(resolve).toHaveBeenCalledTimes(1)
 await expect(recoverSellerEntry(missing,record,'discard')).resolves.toBe('discarded')
 expect(resolve).toHaveBeenLastCalledWith(scope,record,null,'discarded')
 expect(save).not.toHaveBeenCalled()
})
