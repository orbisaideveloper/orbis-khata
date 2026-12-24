import {afterEach,expect,it,vi} from 'vitest'
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react'
import {IDBFactory} from 'fake-indexeddb'
import {runLottery} from './service'
import {DailySellerEntry} from '../../vendor/foundation-lottery/src/admin/dashboard/sections/DailySellerEntry'
import {readSellerRecoveryWorkspace} from './seller-recovery'
import {LotterySyncDetails} from './LotterySyncDetails'
import type {LotteryWorkspace} from '../../vendor/foundation-lottery/src/admin/models/lotteryAccountingTypes'

vi.mock('./seller-recovery', async importOriginal=>({
 ...await importOriginal<typeof import('./seller-recovery')>(),
 readSellerRecoveryWorkspace:vi.fn(),
 usesPhoneSellerRecovery:()=>true,
}))
afterEach(()=>{cleanup();localStorage.clear();vi.unstubAllGlobals();vi.resetAllMocks()})

it.each(['Grid','Table'])('one intentional %s Save posts unchanged recovered V34 rows after upgrade, with no typing or replay',async(view)=>{
 const owner='11111111-1111-7111-8111-111111111111',day='2026-12-23'
 vi.stubGlobal('indexedDB',new IDBFactory());vi.resetModules()
 const {getLotteryAccountingLocalStore}=await import('../../vendor/foundation-lottery/src/admin/models/lotteryAccountingLocalStore')
 const store=getLotteryAccountingLocalStore()!
 let state:unknown={}
 const execute=async(method:string,payload:Record<string,unknown>)=>{
  const r=await runLottery(state,{method,payload,operationId:crypto.randomUUID()},owner)
  state=r.state;return r.result
 }
 const {id:organizationId}=await execute('createOrganization',{name:'Legacy synthetic'})
 const scope={ownerId:owner,organizationId,ownerKind:'PUBLIC_USER' as const}
 const names=view==='Grid'?['Recovered first']:['Recovered first','Recovered second']
 for(const name of names){
  const {id:partyId}=await execute('createParty',{organizationId,name,partyType:'SELLER',ticketRatePaise:'100'})
  const row={partyId,dispatchQuantity:'720',morningReturnQuantity:'0',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionRupees:'0'}
  await store.stageSellerRow(scope,day,row)
  await store.markSellerRowSyncError!(scope,day,row,'NEGATIVE_STOCK')
 }
 const read=()=>execute('getWorkspace',{organizationId}) as Promise<LotteryWorkspace>
 vi.mocked(readSellerRecoveryWorkspace).mockImplementation(async(actor,request)=>{
  expect(actor).toBe(owner)
  const workspace=await read()
  return {organization:workspace.organization,partyId:request.partyId,occurredAt:request.occurredAt,draftSales:[],sales:[]}
 })
 const finalize=vi.fn(async(payload:Record<string,unknown>)=>(await execute('finalizeDailySellerEntry',payload)).sale)
 const combined=vi.fn(async(payload:Record<string,unknown>)=>(await execute('saveDailySellerWithReceipt',payload)).sale)
 const payment=vi.fn()
 const workspace=await read()
 render(<DailySellerEntry organizationId={organizationId} workspace={workspace} localScope={scope} localStore={store}
   allowDeviceFinalize onFinalize={finalize} onSaveBillAndReceipt={combined} onSavePayment={payment} onSaveDraft={vi.fn()} onUpdateDraft={vi.fn()} onDeleteDraft={vi.fn()}
   onCorrectPosted={vi.fn()} onUpdateTdsRate={vi.fn()}/>)
 fireEvent.change(screen.getByLabelText('Entry date for all sellers'),{target:{value:day}})
 if(view==='Table')fireEvent.click(screen.getByRole('button',{name:'Table view'}))
 await waitFor(()=>expect(screen.getByLabelText(names.at(-1)+' dispatch')).toHaveValue('720'))
 if(view==='Grid')fireEvent.change(screen.getByLabelText('Receipt Cash'),{target:{value:'2'}})
 expect(finalize).not.toHaveBeenCalled();expect(combined).not.toHaveBeenCalled();expect(payment).not.toHaveBeenCalled()
 fireEvent.click(screen.getByRole('button',{name:view==='Table'?'Save table':'Save row'}))
 if(view==='Table')await screen.findByText('Saved 2 seller entries.')
 await waitFor(()=>expect(finalize.mock.calls.length+combined.mock.calls.length).toBe(names.length))
 await waitFor(async()=>expect(await store.listSellerRows(scope)).toEqual([]))
 const after=await read();expect(after.sales).toHaveLength(names.length);expect(after.payments).toHaveLength(view==='Grid'?1:0)
 expect(after.summary.methodBalances?.cashPaise).toBe(view==='Grid'?'200':'0')
 expect(after.summary.stock.closing).toBe(String(-720*names.length))
 expect(await store.listSellerRecoveryCopies!(scope)).toHaveLength(names.length)
 expect(await store.listPendingOutbox(scope)).toEqual([])
 fireEvent.click(screen.getByRole('button',{name:view==='Table'?'Save table':'Save row'}))
 if(view==='Table')await screen.findByText('No changed seller entries.')
 expect(finalize.mock.calls.length+combined.mock.calls.length).toBe(names.length)
 expect(payment).not.toHaveBeenCalled()
})

it('shows a failed phone bill as save not confirmed, not a delivery sync error',()=>{
 render(<LotterySyncDetails label="Sync error" records={[{key:'r',partitionKey:'p',entityType:'SELLER_DAILY',partyId:'s',
  occurredAt:'2026-12-23',syncState:'ERROR',updatedAt:1,row:{partyId:'s',dispatchQuantity:'10',morningReturnQuantity:'0',
   dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionRupees:'0'}}]} workspace={{parties:[{id:'s',name:'Synthetic'}]} as LotteryWorkspace} warning={null}/>)
 fireEvent.click(screen.getByRole('button',{name:'Accounting local sync status'}))
 expect(screen.getByText('Save not confirmed (1)',{selector:'.lottery-sync-summary'})).toBeVisible()
 expect(screen.getByText('2026-12-23 · Save not confirmed')).toBeVisible()
 expect(screen.queryByText('Sync error')).not.toBeInTheDocument()
})
it('keeps both bill and receipt unsaved when atomic Save is unavailable on Android',async()=>{
 const party={id:'seller',name:'Synthetic bill and receipt',partyType:'SELLER',ticketRatePaise:'100'}
 const workspace={organization:{id:'org',tdsRateBps:0,userLedgerStorage:'CLOUD'},parties:[party],
  draftSales:[],sales:[],payments:[],stockistEntries:[],periods:[]} as unknown as LotteryWorkspace
 const finalize=vi.fn(),payment=vi.fn()
 render(<DailySellerEntry organizationId="org" workspace={workspace} localStore={null} allowDeviceFinalize
   onFinalize={finalize} onSavePayment={payment} onSaveDraft={vi.fn()} onUpdateDraft={vi.fn()} onDeleteDraft={vi.fn()}
   onCorrectPosted={vi.fn()} onUpdateTdsRate={vi.fn()}/>)
 fireEvent.change(screen.getByLabelText('Synthetic bill and receipt dispatch'),{target:{value:'10'}})
 fireEvent.change(screen.getByLabelText('Receipt Cash'),{target:{value:'2'}})
 expect(screen.queryByRole('button',{name:'Save receipt'})).not.toBeInTheDocument()
 fireEvent.click(screen.getByRole('button',{name:'Save row'}))
 await screen.findByText(/Bill and receipt not saved/)
 expect(finalize).not.toHaveBeenCalled();expect(payment).not.toHaveBeenCalled()
 expect(screen.getByLabelText('Receipt Cash')).toHaveValue('2')
 expect(screen.getByLabelText('Synthetic bill and receipt dispatch')).toHaveValue('10')
})
