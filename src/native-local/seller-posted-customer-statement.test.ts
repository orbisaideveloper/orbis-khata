import { expect, it } from 'vitest'
import { deviceLottery, emptyDeviceLocalSnapshot, readDeviceLocalSnapshot, restoreDeviceLocalSnapshot } from '../demo/store'
import { lotteryProjection } from '../customer-view/relay/source'
import type { LotteryWorkspace } from '../../vendor/foundation-lottery/src/admin/models/lotteryAccountingTypes'

it('shares only the final phone bill and preserves two equal, separate receipts after correction and reopen', async () => {
  const owner = '11111111-1111-4111-8111-111111111111'
  const date = '2026-12-19'
  restoreDeviceLocalSnapshot(emptyDeviceLocalSnapshot())
  const command = (method: string, payload: Record<string, unknown>) => ({ method, payload, operationId: crypto.randomUUID() })
  const write = async <T,>(method: string, payload: Record<string, unknown>) => (await deviceLottery(command(method,payload),owner)).result as T
  const org = await write<{id:string}>('createOrganization',{name:'Test Lottery Account'})
  const organizationId = org.id
  const seller = await write<{id:string}>('createParty',{organizationId,name:'Test Seller',partyType:'SELLER',ticketRatePaise:'650'})
  const stockist = await write<{id:string}>('createParty',{organizationId,name:'Test Stockist',partyType:'STOCKIST',ticketRatePaise:'650'})
  const scope = {module:'lottery' as const,company:organizationId,party:seller.id,companyName:'Test Lottery Account',partyName:'Test Seller'}
  const selection = {organizationId,partyId:seller.id}
  const fields = {...selection,occurredAt:date,dispatchQuantity:'500',morningReturnQuantity:'30',dayReturnQuantity:'20',eveningReturnQuantity:'50',commissionPaise:'5000'}
  const workspace = async () => (await deviceLottery({method:'getWorkspace',payload:{organizationId}},owner)).result as LotteryWorkspace
  const rows = async () => lotteryProjection(await workspace(),scope,true).rows.filter(row=>row.kind!=='opening')
  const draft = await write<{sale:{id:string;syncVersion:number}}>('createDailySellerDraft',fields)
  const final = command('finalizeDailySellerEntry',{...fields,saleId:draft.sale.id,expectedStatus:'DRAFT',expectedVersion:draft.sale.syncVersion})
  await expect(deviceLottery(final,owner)).rejects.toThrow('NEGATIVE_STOCK')
  expect(await rows()).toEqual([])
  await write('saveDailyStockistEntry',{organizationId,partyId:stockist.id,occurredAt:date,
    purchaseQuantity:'600',morningReturnQuantity:'0',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionPaise:'0'})
  expect(await rows()).toEqual([])
  expect((await deviceLottery(final,owner)).result).toMatchObject({sale:{status:'POSTED',netPayablePaise:'255100'}})
  const original = (await workspace()).sales[0]
  const correction = command('finalizeDailySellerEntry',{...fields,dispatchQuantity:'520',saleId:original.id,
    expectedStatus:'POSTED',expectedVersion:original.syncVersion})
  const corrected = await deviceLottery(correction,owner)
  expect(corrected.result).toMatchObject({sale:{status:'POSTED',netPayablePaise:'268100'}})
  for (const time of ['T05:00:00Z','T05:01:00Z']) {
    await write('recordPayment',{...selection,direction:'RECEIPT',occurredAt:date+time,totalAmountPaise:'20000',methodSplit:{cashPaise:'20000'}})
  }
  const snapshot = JSON.parse(JSON.stringify(readDeviceLocalSnapshot()))
  restoreDeviceLocalSnapshot(emptyDeviceLocalSnapshot())
  restoreDeviceLocalSnapshot(snapshot)
  expect(await deviceLottery(correction,owner)).toEqual({result:corrected.result,changed:false})
  const posted = await rows()
  expect(posted.filter(row=>row.kind==='POSTED')).toHaveLength(1)
  const receipts = posted.filter(row=>row.kind==='payment')
  expect(new Set(receipts.map(row=>row.id)).size).toBe(2)
  expect(receipts.map(row=>row.amount)).toEqual(['-20000','-20000'])
  expect(posted.reduce((total,row)=>total+BigInt(row.amount),0n)).toBe(228100n)
})

it('keeps a backdated stock rejection out of the ledger, then posts exactly once after stock exists', async () => {
  const owner='22222222-2222-4222-8222-222222222222'
  const date='2026-12-18'
  restoreDeviceLocalSnapshot(emptyDeviceLocalSnapshot())
  const command=(method:string,payload:Record<string,unknown>)=>({method,payload,operationId:crypto.randomUUID()})
  const write=async <T,>(method:string,payload:Record<string,unknown>)=>(await deviceLottery(command(method,payload),owner)).result as T
  const {id:organizationId}=await write<{id:string}>('createOrganization',{name:'Backdate fixture'})
  const {id:partyId}=await write<{id:string}>('createParty',{organizationId,name:'Test Seller',partyType:'SELLER',ticketRatePaise:'650'})
  const {id:stockistId}=await write<{id:string}>('createParty',{organizationId,name:'Test Stockist',partyType:'STOCKIST',ticketRatePaise:'650'})
  const purchase=(occurredAt:string)=>write('saveDailyStockistEntry',{organizationId,partyId:stockistId,occurredAt,
    purchaseQuantity:'600',morningReturnQuantity:'0',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionPaise:'0'})
  const workspace=()=>write<LotteryWorkspace>('getWorkspace',{organizationId})
  const bill=command('finalizeDailySellerEntry',{organizationId,partyId,occurredAt:date,expectedStatus:'NEW',expectedVersion:0,
    dispatchQuantity:'500',morningReturnQuantity:'30',dayReturnQuantity:'20',eveningReturnQuantity:'50',commissionPaise:'5000'})
  await expect(deviceLottery(bill,owner)).rejects.toThrow('NEGATIVE_STOCK')
  expect((await workspace()).sales).toHaveLength(0)
  await purchase(date)
  const posted=await deviceLottery(bill,owner)
  expect(posted.result).toMatchObject({sale:{status:'POSTED',netPayablePaise:'255100'}})
  expect(await deviceLottery(bill,owner)).toEqual({result:posted.result,changed:false})
  expect((await workspace()).sales).toHaveLength(1)
})

it('in isolated Android policy posts a valid backdated bill with visible negative stock and reconciles it once purchase arrives', async () => {
  const owner='33333333-3333-4333-8333-333333333333'
  restoreDeviceLocalSnapshot(emptyDeviceLocalSnapshot())
  const command=(method:string,payload:Record<string,unknown>)=>({method,payload,operationId:crypto.randomUUID()})
  const write=async <T,>(method:string,payload:Record<string,unknown>)=>(await deviceLottery(command(method,payload),owner)).result as T
  const {id:organizationId}=await write<{id:string}>('createOrganization',{name:'Synthetic deficit'})
  const {id:partyId}=await write<{id:string}>('createParty',{organizationId,name:'Seller',partyType:'SELLER',ticketRatePaise:'650'})
  const {id:stockistId}=await write<{id:string}>('createParty',{organizationId,name:'Stockist',partyType:'STOCKIST',ticketRatePaise:'650'})
  const date='2026-12-18'
  const bill=command('finalizeDailySellerEntry',{organizationId,partyId,occurredAt:date,expectedStatus:'NEW',expectedVersion:0,
    dispatchQuantity:'30',morningReturnQuantity:'20',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionPaise:'0'})
  // Normal callers retain the protection. Only a trusted isolated app may use the test policy.
  await expect(deviceLottery(bill,owner)).rejects.toThrow('NEGATIVE_STOCK')
  const posted=await deviceLottery(bill,owner,true)
  expect(posted.result).toMatchObject({sale:{status:'POSTED',netPayablePaise:'6500'}})
  expect(await deviceLottery(bill,owner,true)).toEqual({result:posted.result,changed:false})
  const workspace=()=>write<LotteryWorkspace>('getWorkspace',{organizationId})
  expect((await workspace()).summary.stock.closing).toBe('-10')
  const asOf=()=>write<LotteryWorkspace["summary"]>('getVerifiedSummary',{organizationId,to:date})
  await write('saveDailyStockistEntry',{organizationId,partyId:stockistId,occurredAt:'2026-12-19',
    purchaseQuantity:'1',morningReturnQuantity:'0',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionPaise:'0'})
  expect((await asOf()).stock.closing).toBe('-10')
  await write('saveDailyStockistEntry',{organizationId,partyId:stockistId,occurredAt:date,
    purchaseQuantity:'10',morningReturnQuantity:'0',dayReturnQuantity:'0',eveningReturnQuantity:'0',commissionPaise:'0'})
  const reconciled=await workspace()
  expect((await asOf()).stock.closing).toBe('0')
  expect(reconciled.summary.stock.closing).toBe('1')
  expect(reconciled.sales).toHaveLength(1)
  expect(reconciled.payments).toEqual([])
})
