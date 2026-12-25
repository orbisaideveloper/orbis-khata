import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react'
import {afterEach,expect,it,vi} from 'vitest'
import {DailySellerEntry} from '../../vendor/foundation-lottery/src/admin/dashboard/sections/DailySellerEntry'
import type {LotteryWorkspace} from '../../vendor/foundation-lottery/src/admin/models/lotteryAccountingTypes'
import type {ReceiptWorkingEntry} from './receipt-working'
import type {ReceiptWorkingPort} from './use-native-receipt-working'

const native=vi.hoisted(()=>({read:vi.fn(),write:vi.fn(),ack:vi.fn()}))
vi.mock('../native-local/route',()=>({androidLocalFirst:()=>true}))
vi.mock('../native-local/runtime',()=>({readNativeSellerReceiptWorking:native.read,writeNativeSellerReceiptWorking:native.write,acknowledgeNativeSellerReceiptWorking:native.ack}))
afterEach(()=>{cleanup();sessionStorage.clear();vi.resetAllMocks()})
it.each(['before-save','failed-save','commit-uncertain'])('receipt input restart %s restores only unconfirmed values and preserves the original operation ID',async(mode)=>{
 const rows=new Map<string,ReceiptWorkingEntry>(),ack=new Set<string>()
 const actor='owner',organizationId='org',partyId='seller'
 const port:ReceiptWorkingPort={
  read:async()=>[...rows.values()].filter(value=>!ack.has(value.operationId)),
  write:async(_actor,_org,_day,entry)=>{rows.set(entry.partyId,entry)},
  acknowledge:vi.fn().mockRejectedValue(new Error('cleanup failed after confirmed Save')),
 }
 const workspace={organization:{id:organizationId,tdsRateBps:0,userLedgerStorage:'CLOUD'},
  parties:[{id:partyId,name:'Synthetic seller',partyType:'SELLER',ticketRatePaise:'100'}],
  draftSales:[],sales:[],payments:[],stockistEntries:[],periods:[]} as unknown as LotteryWorkspace
 const payment=vi.fn(async(payload:Record<string,unknown>)=>{ack.add(String(payload.nativeReceiptOperationId))})
 if(mode==='failed-save')payment.mockRejectedValueOnce(new Error('synthetic local failure'))
 if(mode==='commit-uncertain')payment.mockImplementationOnce(async payload=>{ack.add(String(payload.nativeReceiptOperationId));throw new Error('synthetic uncertain acknowledgement')})
 const finalize=vi.fn(),combined=vi.fn()
 const props={workspace,organizationId,localStore:null,localScope:{ownerKind:'PUBLIC_USER' as const,ownerId:actor},
  allowDeviceFinalize:true,receiptWorkingPort:port,onSavePayment:payment,onFinalize:finalize,onSaveBillAndReceipt:combined,
  onSaveDraft:vi.fn(),onUpdateDraft:vi.fn(),onDeleteDraft:vi.fn(),onCorrectPosted:vi.fn(),onUpdateTdsRate:vi.fn()}
 const first=render(<DailySellerEntry {...props}/>)
 await waitFor(()=>expect(screen.getByLabelText('Receipt Cash')).toBeEnabled())
 fireEvent.change(screen.getByLabelText('Receipt Cash'),{target:{value:'12.34'}})
 await waitFor(()=>expect(rows.get(partyId)?.draft.amounts.cashPaise).toBe('12.34'))
 expect(payment).not.toHaveBeenCalled()
 if(mode!=='before-save'){
  fireEvent.click(screen.getByRole('button',{name:'Save row'}))
  await screen.findByText(/Receipt not confirmed/)
 }
 const originalId=rows.get(partyId)?.operationId
 first.unmount()
 const second=render(<DailySellerEntry {...props}/>)
 await waitFor(()=>expect(screen.getByLabelText('Receipt Cash')).toBeEnabled())
 if(mode==='commit-uncertain'){
  expect(screen.getByLabelText('Receipt Cash')).toHaveValue('')
  expect(payment).toHaveBeenCalledOnce()
 }else{
  expect(screen.getByLabelText('Receipt Cash')).toHaveValue('12.34')
  fireEvent.click(screen.getByRole('button',{name:'Save row'}))
  await waitFor(()=>expect(screen.getByLabelText('Receipt Cash')).toHaveValue(''))
  expect(payment).toHaveBeenCalledTimes(mode==='failed-save'?2:1)
 }
 expect(payment.mock.calls.every(([payload])=>payload.nativeReceiptOperationId===originalId&&payload.totalAmountPaise==='1234')).toBe(true)
 expect(finalize).not.toHaveBeenCalled();expect(combined).not.toHaveBeenCalled()
 second.unmount()
 render(<DailySellerEntry {...props}/>)
 await waitFor(()=>expect(screen.getByLabelText('Receipt Cash')).toBeEnabled())
 expect(screen.getByLabelText('Receipt Cash')).toHaveValue('')
})

it('upgrades a surviving old submitted receipt input without retyping or automatic posting',async()=>{
 const actor='old-owner',organizationId='old-org',partyId='old-seller',day=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Kolkata'})
 const id='11e11111-1111-4111-8111-111111111111'
 const signature=JSON.stringify({organizationId,partyId,occurredAt:day,direction:'RECEIPT',totalAmountPaise:'2051',methodSplit:{cashPaise:'2051'}})
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(signature))),b=>b.toString(16).padStart(2,'0')).join('')
 sessionStorage.setItem('orbis.lottery.pending.v1:'+actor+':recordPayment:'+digest,JSON.stringify({id,signature}))
 let migrated:ReceiptWorkingEntry[]=[]
 native.read.mockImplementation(async()=>migrated)
 native.write.mockImplementation(async(_a,_o,_d,entry)=>{migrated=[entry]})
 native.ack.mockResolvedValue(undefined)
 const workspace={organization:{id:organizationId,tdsRateBps:0,userLedgerStorage:'CLOUD'},
  parties:[{id:partyId,name:'Old seller',partyType:'SELLER',ticketRatePaise:'100'}],
  draftSales:[],sales:[],payments:[],stockistEntries:[],periods:[]} as unknown as LotteryWorkspace
 const pay=vi.fn().mockResolvedValue(undefined)
 render(<DailySellerEntry workspace={workspace} organizationId={organizationId} localScope={{ownerKind:'PUBLIC_USER',ownerId:actor}}
  localStore={null} allowDeviceFinalize onSavePayment={pay} onFinalize={vi.fn()} onSaveBillAndReceipt={vi.fn()} onSaveDraft={vi.fn()} onUpdateDraft={vi.fn()}
  onDeleteDraft={vi.fn()} onCorrectPosted={vi.fn()} onUpdateTdsRate={vi.fn()}/>)
 await waitFor(()=>expect(screen.getByLabelText('Receipt Cash')).toHaveValue('20.51'))
 expect(native.write).toHaveBeenCalledExactlyOnceWith(actor,organizationId,day,expect.objectContaining({operationId:id,partyId}))
 expect(pay).not.toHaveBeenCalled()
 fireEvent.click(screen.getByRole('button',{name:'Save row'}))
 await waitFor(()=>expect(pay).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({nativeReceiptOperationId:id,totalAmountPaise:'2051',partyId})))
})
