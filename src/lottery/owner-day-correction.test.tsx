import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { OwnerDayCorrection } from './OwnerDayCorrection'
import { requestBooksBack } from '../books-navigation'
import type { LotteryWorkspace, LotteryParty } from '../../vendor/foundation-lottery/src/admin/models/lotteryAccountingTypes'
const date='2026-12-15'
const party={id:'seller',name:'Historical Seller',partyType:'SELLER',ticketRatePaise:'2000'} as LotteryParty
const base={id:'bill',partyId:'seller',reference:'SAL1',occurredAt:date,status:'POSTED',updatedAt:date+'T00:00:00Z',dispatchQuantity:100,morningReturnQuantity:10,dayReturnQuantity:0,eveningReturnQuantity:0,commissionPaise:'10000',ticketRatePaise:'1000',tdsRateBps:200,netPayablePaise:'80200',syncVersion:3}
const receipt={id:'receipt',partyId:'seller',reference:'R1',occurredAt:date,direction:'RECEIPT',updatedAt:date+'T00:00:00Z',totalAmountPaise:'50000',methodSplit:{cashPaise:'50000'},correctionVersion:2}
const workspace={organization:{id:'org'},sales:[base,{...base,id:'other-sale',partyId:'other'},{...base,id:'other-day',occurredAt:'2026-12-16'}],draftSales:[],payments:[receipt,{...receipt,id:'receipt2',reference:'R2',totalAmountPaise:'10000',methodSplit:{bankPaise:'10000'}},{...receipt,id:'other-pay',reference:'OTHER',partyId:'other'}],stockistEntries:[]} as unknown as LotteryWorkspace
afterEach(()=>{cleanup();vi.restoreAllMocks()})
function view(overrides:Partial<React.ComponentProps<typeof OwnerDayCorrection>>={}){
 const save=vi.fn().mockImplementation(async (input)=>({committed:true,operationId:input.nativeDayOperationId})),refresh=vi.fn().mockResolvedValue(true),onBack=vi.fn()
 render(<OwnerDayCorrection workspace={workspace} party={party} date={date} save={save} refresh={refresh} onBack={onBack} dayBalancePaise={30000n} {...overrides}/>)
 return {save,refresh,onBack}
}
it('shows selected date full original Grid and multiple payments, only Edit/Back before editing',()=>{
 const {save}=view()
 expect(screen.getByRole('dialog',{name:'Owner day entry'})).toBeVisible()
 expect(screen.getByLabelText('Historical Seller dispatch')).toBeDisabled()
 expect(screen.getByLabelText('R1 Cash')).toHaveValue('500.00')
 expect(screen.getByLabelText('R2 Bank')).toHaveValue('100.00')
 expect(screen.queryByLabelText('OTHER Cash')).toBeNull()
 expect(screen.getAllByLabelText('Historical Seller dispatch')).toHaveLength(1)
 expect(screen.getByText('₹900.00')).toBeVisible() // historic ₹10 rate, not current ₹20
 expect(screen.queryByRole('button',{name:'Save'})).toBeNull()
 expect(save).not.toHaveBeenCalled()
})
it('edits the same grid, derives payment total, and sends one exact versioned change per changed entity',async()=>{
 const {save,refresh}=view()
 fireEvent.click(screen.getByRole('button',{name:'Edit'}))
 expect(screen.queryByRole('button',{name:'Edit'})).toBeNull()
 expect(screen.getByLabelText('R1 Cash')).toBeEnabled()
 fireEvent.change(screen.getByLabelText('R1 Cash'),{target:{value:'0'}})
 fireEvent.change(screen.getByLabelText('Historical Seller morning return'),{target:{value:'9'}})
 expect(save).not.toHaveBeenCalled()
 await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Save'})))
 expect(save).toHaveBeenCalledTimes(1)
 expect(save.mock.calls[0][0]).toMatchObject({organizationId:'org',partyId:'seller',occurredAt:date,changes:[
  {entityType:'SELLER_SALE',entityId:'bill',expectedVersion:3,replacement:{morningReturnQuantity:'9'}},
  {entityType:'PAYMENT',entityId:'receipt',expectedVersion:2,replacement:{totalAmountPaise:'0'}},
 ]})
 expect(refresh).toHaveBeenCalledOnce()
 expect(screen.getByRole('button',{name:'Edit'})).toBeVisible()
})
it('warns on Back and Android Back; retry uses identical request after uncertain Save',async()=>{
 const save=vi.fn().mockRejectedValueOnce(new Error('timeout')).mockImplementationOnce(async (input)=>({committed:true,operationId:input.nativeDayOperationId}))
 const {onBack}=view({save})
 vi.spyOn(window,'confirm').mockReturnValue(false)
 fireEvent.click(screen.getByRole('button',{name:'Edit'}))
 fireEvent.change(screen.getByLabelText('R1 Cash'),{target:{value:'0'}})
 expect(requestBooksBack()).toBe(true)
 expect(window.confirm).toHaveBeenCalledOnce()
 expect(onBack).not.toHaveBeenCalled()
 await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Save'})))
 expect(screen.getByRole('alert')).toHaveTextContent('Save not confirmed')
 expect(screen.getByLabelText('R1 Cash')).toHaveValue('0')
 await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Save'})))
 expect(save.mock.calls[1][0]).toEqual(save.mock.calls[0][0])
 expect(screen.getByRole('button',{name:'Edit'})).toBeVisible()
})
it.each(['STOCKIST','SERVICE_STOCKIST'] as const)('reuses the %s Grid and preserves separate payment records',async(partyType)=>{
 const stockist={...party,id:'stockist',name:'Stockist',partyType} as LotteryParty
 const entry={id:'s1',partyId:'stockist',partyName:'Stockist',reference:'ST1',occurredAt:date,source:'DAILY',updatedAt:date+'T00:00:00Z',purchaseQuantity:'20',morningReturnQuantity:'2',dayReturnQuantity:'0',eveningReturnQuantity:'0',unitRatePaise:'500',tdsRateBps:200,netPayablePaise:'8902',commissionPaise:'100',correctionVersion:4}
 const w={...workspace,stockistEntries:[entry],payments:[{...receipt,partyId:'stockist',direction:'PAYMENT'}]} as unknown as LotteryWorkspace
 const {save}=view({party:stockist,workspace:w})
 const dialog=within(screen.getByRole('dialog',{name:'Owner day entry'}))
 expect(dialog.getByLabelText('Stockist purchase')).toBeDisabled()
 expect(dialog.getByLabelText('R1 Cash')).toHaveValue('500.00')
 fireEvent.click(dialog.getByRole('button',{name:'Edit'}))
 fireEvent.change(dialog.getByLabelText('Stockist morning return'),{target:{value:'1'}})
 await act(async()=>fireEvent.click(dialog.getByRole('button',{name:'Save'})))
 expect(save.mock.calls[0][0].partyType).toBe(partyType)
 expect(save.mock.calls[0][0].changes).toMatchObject([{entityType:'STOCKIST_ENTRY',entityId:'s1',expectedVersion:4,replacement:{morningReturnQuantity:'1'}}])
})
it('keeps editable inputs on confirmed rejection and does not mislabel it as an uncertain commit',async()=>{
 const save=vi.fn().mockRejectedValueOnce(Object.assign(new Error('PAYMENT HAS SETTLEMENTS'),{code:'PAYMENT_HAS_SETTLEMENTS'}))
 const {refresh}=view({save})
 fireEvent.click(screen.getByRole('button',{name:'Edit'}))
 fireEvent.change(screen.getByLabelText('R1 Cash'),{target:{value:'0'}})
 await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Save'})))
 expect(screen.getByRole('alert')).toHaveTextContent('Accounts unchanged')
 expect(screen.getByRole('alert')).toHaveTextContent('linked settlements')
 expect(screen.getByLabelText('R1 Cash')).toBeEnabled()
 expect(refresh).not.toHaveBeenCalled()
})
it('refuses a second edit when a confirmed commit cannot be refreshed',async()=>{
 const refresh=vi.fn().mockResolvedValue(false)
 view({refresh})
 fireEvent.click(screen.getByRole('button',{name:'Edit'}))
 fireEvent.change(screen.getByLabelText('R1 Cash'),{target:{value:'0'}})
 await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Save'})))
 expect(screen.getByRole('status')).toHaveTextContent('Saved; reopen statement')
 expect(screen.getByRole('button',{name:'Edit'})).toBeDisabled()
 expect(screen.queryByText(/Closing balance/)).toBeNull()
})

it('warns on browser unload only while changes are unsaved and blocks invalid payment input',async()=>{
 const {save}=view()
 const clean=new Event('beforeunload',{cancelable:true})
 window.dispatchEvent(clean)
 expect(clean.defaultPrevented).toBe(false)
 fireEvent.click(screen.getByRole('button',{name:'Edit'}))
 fireEvent.change(screen.getByLabelText('R1 Cash'),{target:{value:'not-a-number'}})
 const unsaved=new Event('beforeunload',{cancelable:true})
 window.dispatchEvent(unsaved)
 expect(unsaved.defaultPrevented).toBe(true)
 await act(async()=>fireEvent.click(screen.getByRole('button',{name:'Save'})))
 expect(screen.getByRole('alert')).toHaveTextContent('INVALID_PAYMENT')
 expect(save).not.toHaveBeenCalled()
})
it('announces legacy or settlement restrictions as native accessible status output',()=>{
 view({workspace:{...workspace,draftSales:[{...base} as never],settlements:[{saleId:'bill'} as never]}})
 const status=screen.getAllByRole('status')
 expect(status.some(node=>node.tagName==='OUTPUT'&&node.textContent?.includes('old draft or legacy'))).toBe(true)
 expect(status.some(node=>node.tagName==='OUTPUT'&&node.textContent?.includes('Settlement-linked'))).toBe(true)
 expect(screen.getByRole('button',{name:'Edit'})).toBeDisabled()
})
