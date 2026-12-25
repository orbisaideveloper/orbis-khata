import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { DailySellerEntry } from '../../vendor/foundation-lottery/src/admin/dashboard/sections/DailySellerEntry'
import type { LotteryWorkspace } from '../../vendor/foundation-lottery/src/admin/models/lotteryAccountingTypes'

afterEach(() => { cleanup(); localStorage.clear(); vi.useRealTimers() })

const day = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
const parties = [
  { id: 'party-1', name: 'First agent', partyType: 'SELLER', ticketRatePaise: '100' },
  { id: 'party-2', name: 'Second agent', partyType: 'SELLER', ticketRatePaise: '150' },
  { id: 'party-3', name: 'Untouched agent', partyType: 'SELLER', ticketRatePaise: '100' },
]
const acknowledgement = (payload: Record<string, unknown>) =>
  ({ id: 'sale-' + String(payload.partyId), status: 'POSTED' as const, reference: 'Bill ' + String(payload.partyId), syncVersion: 1 })
function fixture() {
  const workspace = { organization: { id: 'org', tdsRateBps: 0, userLedgerStorage: 'CLOUD' },
    parties, draftSales: [], sales: [], payments: [], stockistEntries: [], periods: [] } as unknown as LotteryWorkspace
  const finalize = vi.fn(async (payload: Record<string, unknown>) => acknowledgement(payload))
  const stage = vi.fn()
  const payment = vi.fn()
  const voidBill = vi.fn()
  const props = { organizationId: 'org', workspace, localStore: null,
    onFinalize: finalize, onSaveDraft: stage, onUpdateDraft: stage, onDeleteDraft: stage,
    onCorrectPosted: stage, onVoidSeller: voidBill, onUpdateTdsRate: vi.fn(), onSavePayment: payment }
  return { props, finalize, stage, payment, voidBill }
}
const dispatch = (name: string, value: string) =>
  fireEvent.change(screen.getByLabelText(name + ' dispatch'), { target: { value } })

it('grid presents one seller bill save and never posts or creates a cloud draft while typing', async () => {
  const env = fixture()
  render(<DailySellerEntry {...env.props}/>)
  const save = screen.getByRole('button', { name: 'Save row' })
  expect(screen.queryByRole('button', { name: 'Save table' })).not.toBeInTheDocument()
  vi.useFakeTimers()
  dispatch('First agent', '10')
  await act(async () => { await vi.advanceTimersByTimeAsync(850) })
  vi.useRealTimers()
  expect(env.stage).not.toHaveBeenCalled()
  expect(env.finalize).not.toHaveBeenCalled()
  fireEvent.click(save)
  await screen.findByText('Bill party-1')
  expect(env.finalize).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    organizationId: 'org', partyId: 'party-1', occurredAt: day, dispatchQuantity: '10',
    expectedStatus: 'NEW', expectedVersion: 0,
  }))
  expect(env.stage).not.toHaveBeenCalled()
  expect(env.payment).not.toHaveBeenCalled()
})

it('one table save invokes both changed sellers exactly once and skips untouched parties', async () => {
  const env = fixture()
  render(<DailySellerEntry {...env.props}/>)
  fireEvent.click(screen.getByRole('button', { name: 'Table view' }))
  expect(screen.queryByRole('button', { name: 'Save row' })).not.toBeInTheDocument()
  dispatch('First agent', '10')
  dispatch('Second agent', '12')
  const save = screen.getByRole('button', { name: 'Save table' })
  fireEvent.click(save)
  fireEvent.click(save)
  await screen.findByText('Saved 2 seller entries.')
  expect(env.finalize.mock.calls.map(([p]) => [p.partyId, p.dispatchQuantity, p.occurredAt]))
    .toEqual([['party-1', '10', day], ['party-2', '12', day]])
  expect(env.stage).not.toHaveBeenCalled()
  expect(env.payment).not.toHaveBeenCalled()
  fireEvent.click(save)
  await screen.findByText('No changed seller entries.')
  expect(env.finalize).toHaveBeenCalledTimes(2)
})

it('reports partial table success and never automatically voids a zeroed existing bill', async () => {
  const env = fixture()
  const posted = { id: 'existing', partyId: 'party-2', status: 'POSTED', occurredAt: day, reference: 'Existing bill',
    syncVersion: 4, dispatchQuantity: 6, morningReturnQuantity: 0, dayReturnQuantity: 0, eveningReturnQuantity: 0,
    commissionPaise: '0', netPayablePaise: '900' }
  render(<DailySellerEntry {...env.props} workspace={{ ...env.props.workspace, sales: [posted] } as LotteryWorkspace}/>)
  fireEvent.click(screen.getByRole('button', { name: 'Table view' }))
  dispatch('First agent', '10')
  dispatch('Second agent', '0')
  fireEvent.click(screen.getByRole('button', { name: 'Save table' }))
  await screen.findByText(/Saved 1 of 2.*Second agent/)
  expect(env.voidBill).not.toHaveBeenCalled()
  expect(env.stage).not.toHaveBeenCalled()
  expect(env.payment).not.toHaveBeenCalled()
  expect(env.finalize).toHaveBeenCalledTimes(1)
  dispatch('Second agent', '12')
  fireEvent.click(screen.getByRole('button', { name: 'Save table' }))
  await screen.findByText('Saved 1 seller entries.')
  expect(env.finalize).toHaveBeenNthCalledWith(2, expect.objectContaining({
    saleId: 'existing', expectedStatus: 'POSTED', expectedVersion: 4, dispatchQuantity: '12',
  }))
})

it('a date change stops the rest of a pending table batch from being posted into the new date', async () => {
  const env = fixture()
  let finish = () => {}
  env.finalize.mockImplementationOnce(payload => new Promise(resolve => {
    finish = () => resolve(acknowledgement(payload))
  }))
  const refresh = vi.fn(async () => true)
  render(<DailySellerEntry {...env.props} onRefreshAfterTable={refresh}/>)
  fireEvent.click(screen.getByRole('button', { name: 'Table view' }))
  dispatch('First agent', '10')
  dispatch('Second agent', '12')
  fireEvent.click(screen.getByRole('button', { name: 'Save table' }))
  await waitFor(() => expect(env.finalize).toHaveBeenCalledOnce())
  fireEvent.change(screen.getByLabelText('Entry date for all sellers'), { target: { value: '2026-11-15' } })
  await act(async () => { finish() })
  expect(env.finalize).toHaveBeenCalledOnce()
  expect(env.finalize).toHaveBeenCalledWith(expect.objectContaining({partyId: 'party-1', occurredAt: day}), true)
  expect(refresh).toHaveBeenCalledTimes(1)
  expect(screen.queryByText('Bill party-1')).not.toBeInTheDocument()
})

it('submits bill and typed receipt as one party-scoped command with no separate receipt action', async () => {
  const env = fixture()
  const both = vi.fn(async ({ bill }: Record<string, unknown>) => acknowledgement(bill as Record<string, unknown>))
  render(<DailySellerEntry {...env.props} onSaveBillAndReceipt={both}/>)
  const grid=screen.getByRole('region',{name:'Seller grid'})
  const receipt=screen.getByRole('region',{name:'First agent receipt'})
  const save=screen.getByRole('button',{name:'Save row'})
  expect(grid).toContainElement(save)
  expect(grid).not.toContainElement(receipt)
  expect(save.compareDocumentPosition(receipt) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(screen.getAllByRole('button',{name:/^Save (row|table|receipt)$/})).toHaveLength(1)
  expect(screen.queryByRole('button', { name: 'Save receipt' })).not.toBeInTheDocument()
  dispatch('First agent','10')
  fireEvent.change(screen.getByLabelText('Receipt Cash'), { target: { value:'2.50' } })
  fireEvent.click(screen.getByRole('button', { name:'Save row' }))
  await screen.findByText('Bill party-1')
  expect(both).toHaveBeenCalledExactlyOnceWith({
    bill: expect.objectContaining({ partyId:'party-1', occurredAt:day, dispatchQuantity:'10' }),
    receipt: expect.objectContaining({ totalAmountPaise:'250', methodSplit: expect.objectContaining({ cashPaise:'250' }) }),
  })
  expect(screen.getByLabelText('Receipt Cash')).toHaveValue('')
  expect(env.finalize).not.toHaveBeenCalled()
  expect(env.payment).not.toHaveBeenCalled()
})

it('table saves a receipt for the chosen party without posting any bill', async () => {
  const env = fixture()
  const both = vi.fn()
  render(<DailySellerEntry {...env.props} onSaveBillAndReceipt={both}/>)
  fireEvent.click(screen.getByRole('button', { name:'Table view' }))
  const table=screen.getByRole('table')
  const save=screen.getByRole('button',{name:'Save table'})
  const receiptParty=screen.getByLabelText('Receipt party')
  expect(table.compareDocumentPosition(save) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(save.compareDocumentPosition(receiptParty) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(screen.getAllByRole('button',{name:/^Save (row|table|receipt)$/})).toHaveLength(1)
  fireEvent.change(screen.getByLabelText('Receipt party'), { target: { value:'party-2' } })
  fireEvent.change(screen.getByLabelText('Receipt Cash'), { target: { value:'2' } })
  expect(screen.queryByRole('button', { name:'Save receipt' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name:'Save table' }))
  await screen.findByText('Saved 1 seller entries.')
  expect(env.payment).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    partyId:'party-2', occurredAt:day, direction:'RECEIPT', totalAmountPaise:'200',
  }))
  expect(env.finalize).not.toHaveBeenCalled()
  expect(both).not.toHaveBeenCalled()
})
