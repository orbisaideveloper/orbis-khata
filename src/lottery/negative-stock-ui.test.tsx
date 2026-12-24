import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { LotteryAccountingWorkspace } from '../../vendor/foundation-lottery/src/admin/dashboard/sections/LotteryAccountingWorkspace'
import type { LotteryAccountingClient } from '../../vendor/foundation-lottery/src/admin/models/lotteryAccountingClient'
import { runLottery } from './service'

afterEach(() => { cleanup(); localStorage.clear(); sessionStorage.clear(); vi.useRealTimers() })

it('shows negative stock without disabling intentional grid Save, then clears warning on stockist reconciliation', async () => {
 const owner='11111111-1111-7111-8111-111111111111'
 const day='2026-12-23'
 let state:unknown={}
 async function execute(method:string,payload:Record<string,unknown>={}) {
  const result=await runLottery(state,{method,payload,operationId:crypto.randomUUID()},owner,()=>new Date('2026-12-23T10:00:00Z'))
  state=structuredClone(result.state)
  return result.result
 }
 const {id:organizationId}=await execute('createOrganization',{name:'Negative stock fixture'})
 const {id:partyId}=await execute('createParty',{organizationId,name:'Test seller',partyType:'SELLER',ticketRatePaise:'1000'})
 await execute('createParty',{organizationId,name:'Test stockist',partyType:'STOCKIST',ticketRatePaise:'900'})
 await execute('finalizeDailySellerEntry',{organizationId,partyId,occurredAt:day,dispatchQuantity:'10',
  morningReturnQuantity:'0',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionPaise:'0',expectedStatus:'NEW',expectedVersion:0})
 const finalize=vi.fn(async(payload:Record<string,unknown>) => (await execute('finalizeDailySellerEntry',payload)).sale)
 const stockistSave=vi.fn(async(payload:Record<string,unknown>)=>execute('saveDailyStockistEntry',payload))
 const api={listOrganizations:()=>execute('listOrganizations'),loadWorkspace:(id:string)=>execute('getWorkspace',{organizationId:id}),
  finalizeDailySellerEntry:finalize,saveDailyStockistEntry:stockistSave} as unknown as LotteryAccountingClient
 render(<LotteryAccountingWorkspace api={api} localStore={null} localScope={{ownerKind:'PUBLIC_USER',ownerId:owner}}/>)
 fireEvent.click(await screen.findByRole('button',{name:'Daily entry'}))
 expect(await screen.findByText('Current recorded stock: -10 tickets. Entries can still be saved. Reconcile stockist purchases and returns.')).toBeVisible()
 fireEvent.change(screen.getByLabelText('Entry date for all sellers'), {target:{value:'2026-12-24'}})
 const field=screen.getByLabelText('Test seller dispatch')
 vi.useFakeTimers()
 fireEvent.change(field,{target:{value:'15'}})
 fireEvent.keyDown(field,{key:'Enter',code:'Enter'})
 fireEvent.blur(field)
 await act(async()=>{await vi.advanceTimersByTimeAsync(850)})
 vi.useRealTimers()
 expect(finalize).not.toHaveBeenCalled()
 const save=screen.getByRole('button',{name:'Save row'})
 expect(save).toBeEnabled()
 fireEvent.click(save)
 await waitFor(()=>expect(finalize).toHaveBeenCalledTimes(1))
 await waitFor(()=>expect(screen.getByText('Current recorded stock: -25 tickets. Entries can still be saved. Reconcile stockist purchases and returns.')).toBeVisible())
 fireEvent.click(screen.getByRole('button',{name:'Stockist Purchase'}))
 const purchase=await screen.findByLabelText('Test stockist purchase')
 fireEvent.change(screen.getByLabelText('Entry date for all stockists'), {target:{value:'2026-12-23'}})
 fireEvent.change(purchase,{target:{value:'40'}})
 fireEvent.keyDown(purchase,{key:'Enter',code:'Enter'})
 fireEvent.blur(purchase)
 expect(stockistSave).not.toHaveBeenCalled()
 fireEvent.click(screen.getByRole('button',{name:'Save table'}))
 await waitFor(()=>expect(stockistSave).toHaveBeenCalledTimes(1))
 await waitFor(()=>expect(screen.queryByText(/Current recorded stock:/)).not.toBeInTheDocument())
 const workspace=await execute('getWorkspace',{organizationId})
 expect(workspace.summary.stock.closing).toBe('15')
 expect(workspace.summary.netPayablePaise).toBe('25000')
 expect(workspace.sales).toHaveLength(2)
 expect(workspace.summary.anomalies).not.toContain('NEGATIVE_STOCK_BALANCE')
 expect(finalize).toHaveBeenCalledTimes(1)
})

it('saves eleven changed seller rows in sequence with one final workspace read, exact totals and no duplicate', async () => {
 const owner='11111111-1111-7111-8111-111111111111'
 const day='2026-12-24'
 let state:unknown={}
 async function execute(method:string,payload:Record<string,unknown>={}) {
  const result=await runLottery(state,{method,payload,operationId:crypto.randomUUID()},owner,()=>new Date('2026-12-24T10:00:00Z'))
  state=structuredClone(result.state)
  return result.result
 }
 const {id:organizationId}=await execute('createOrganization',{name:'Eleven seller timing fixture'})
 for(let i=0;i<12;i++) await execute('createParty',{organizationId,name:'Agent '+String(i).padStart(2,'0'),partyType:'SELLER',ticketRatePaise:'1000'})
 const finalize=vi.fn(async(payload:Record<string,unknown>) => (await execute('finalizeDailySellerEntry',payload)).sale)
 const loadWorkspace=vi.fn(async(id:string)=>{
  // Fixed synthetic transport delay isolates the cost of unnecessary full reads.
  await new Promise(resolve=>setTimeout(resolve,100))
  return execute('getWorkspace',{organizationId:id})
 })
 const api={listOrganizations:()=>execute('listOrganizations'),loadWorkspace,finalizeDailySellerEntry:finalize} as unknown as LotteryAccountingClient
 render(<LotteryAccountingWorkspace api={api} localStore={null} localScope={{ownerKind:'PUBLIC_USER',ownerId:owner}}/>)
 fireEvent.click(await screen.findByRole('button',{name:'Daily entry'}))
 fireEvent.change(screen.getByLabelText('Entry date for all sellers'),{target:{value:day}})
 fireEvent.click(screen.getByRole('button',{name:'Table view'}))
 for(let i=0;i<11;i++) fireEvent.change(screen.getByLabelText('Agent '+String(i).padStart(2,'0')+' dispatch'),{target:{value:'10'}})
 loadWorkspace.mockClear()
 const start=performance.now()
 fireEvent.click(screen.getByRole('button',{name:'Save table'}))
 await screen.findByText('Saved 11 seller entries.',{}, {timeout:10000})
 const elapsed=performance.now()-start
 console.info('SELLER_TABLE_TIMING',JSON.stringify({rows:11,reads:loadWorkspace.mock.calls.length,elapsedMs:Math.round(elapsed)}))
 const workspace=await execute('getWorkspace',{organizationId})
 expect(finalize).toHaveBeenCalledTimes(11)
 expect(workspace.sales).toHaveLength(11)
 expect(workspace.summary.netPayablePaise).toBe('110000')
 expect(workspace.summary.stock.closing).toBe('-110')
 expect(loadWorkspace).toHaveBeenCalledTimes(1)
 fireEvent.click(screen.getByRole('button',{name:'Save table'}))
 await screen.findByText('No changed seller entries.')
 expect(finalize).toHaveBeenCalledTimes(11)
 expect(loadWorkspace).toHaveBeenCalledTimes(1)
},20000)

it('refreshes once after a mixed partial table save and does not replay successful receipts', async () => {
 const owner='11111111-1111-7111-8111-111111111111'
 const day='2026-12-24'
 let state:unknown={}
 async function execute(method:string,payload:Record<string,unknown>={}) {
  const result=await runLottery(state,{method,payload,operationId:crypto.randomUUID()},owner,()=>new Date('2026-12-24T10:00:00Z'))
  state=structuredClone(result.state)
  return result.result
 }
 const {id:organizationId}=await execute('createOrganization',{name:'Mixed seller fixture'})
 const ids:string[]=[]
 for(const name of ['A combined','B receipt only','C retry']) ids.push((await execute('createParty',{organizationId,name,partyType:'SELLER',ticketRatePaise:'1000'})).id)
 const finalize=vi.fn(async(payload:Record<string,unknown>)=>{
  if(payload.partyId===ids[2] && finalize.mock.calls.length===1) throw new Error('INJECTED_NOT_SAVED')
  return (await execute('finalizeDailySellerEntry',payload)).sale
 })
 const combined=vi.fn(async(payload:Record<string,unknown>)=>(await execute('saveDailySellerWithReceipt',payload)).sale)
 const payment=vi.fn(async(payload:Record<string,unknown>)=>execute('recordPayment',payload))
 const loadWorkspace=vi.fn((id:string)=>execute('getWorkspace',{organizationId:id}))
 const api={listOrganizations:()=>execute('listOrganizations'),loadWorkspace,finalizeDailySellerEntry:finalize,
  saveDailySellerWithReceipt:combined,recordPayment:payment} as unknown as LotteryAccountingClient
 render(<LotteryAccountingWorkspace api={api} localStore={null} localScope={{ownerKind:'PUBLIC_USER',ownerId:owner}}/>)
 fireEvent.click(await screen.findByRole('button',{name:'Daily entry'}))
 fireEvent.change(screen.getByLabelText('Entry date for all sellers'),{target:{value:day}})
 fireEvent.click(screen.getByRole('button',{name:'Table view'}))
 fireEvent.change(screen.getByLabelText('A combined dispatch'),{target:{value:'10'}})
 fireEvent.change(screen.getByLabelText('C retry dispatch'),{target:{value:'20'}})
 fireEvent.change(screen.getByLabelText('Receipt party'),{target:{value:ids[0]}})
 fireEvent.change(screen.getByLabelText('Receipt Cash'),{target:{value:'5'}})
 fireEvent.change(screen.getByLabelText('Receipt party'),{target:{value:ids[1]}})
 fireEvent.change(screen.getByLabelText('Receipt Cash'),{target:{value:'3'}})
 loadWorkspace.mockClear()
 fireEvent.click(screen.getByRole('button',{name:'Save table'}))
 await screen.findByText(/Saved 2 of 3.*C retry/)
 expect(loadWorkspace).toHaveBeenCalledTimes(1)
 expect(combined).toHaveBeenCalledTimes(1)
 expect(payment).toHaveBeenCalledTimes(1)
 let w=await execute('getWorkspace',{organizationId})
 expect(w.sales).toHaveLength(1)
 expect(w.payments).toHaveLength(2)
 expect(w.summary.stock.closing).toBe('-10')
 expect(w.summary.methodBalances.cashPaise).toBe('800')
 fireEvent.click(screen.getByRole('button',{name:'Save table'}))
 await screen.findByText('Saved 1 seller entries.')
 expect(loadWorkspace).toHaveBeenCalledTimes(2)
 expect(combined).toHaveBeenCalledTimes(1)
 expect(payment).toHaveBeenCalledTimes(1)
 expect(finalize).toHaveBeenCalledTimes(2)
 w=await execute('getWorkspace',{organizationId})
 expect(w.sales).toHaveLength(2)
 expect(w.payments).toHaveLength(2)
 expect(w.summary.stock.closing).toBe('-30')
 expect(w.summary.netPayablePaise).toBe('30000')
 expect(w.summary.methodBalances.cashPaise).toBe('800')
})
