import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import DailyLedger from './DailyLedger'
import { today } from '../accounting/model'
import { post, type Command } from './journal'
import { centralDailyLedgerGrant } from './central-grant'
import { dailyWebInput, validRevision, type Receipt } from './web-contract'
import { webLedgerStore } from './web-store'

afterEach(cleanup)

const owner = '018d0000-0000-7000-8000-000000000101'
const grant = { version: 'orbis.daily-ledger.web.v1', ownerId: owner, active: true,
  certified: true, tier: 'Plus', capability: 'webLedger' }

describe('Daily Ledger Web contract', () => {
  it('rejects unissued, mismatched and uncertified grants', () => {
    for (const input of [null, {}, { ...grant, ownerId: 'another' }, { ...grant, tier: 'Free' },
      { ...grant, active: false }, { ...grant, certified: false }, { ...grant, capability: 'cloudLedger' }]) {
      expect(centralDailyLedgerGrant(input, owner)).toBeUndefined()
    }
    expect(centralDailyLedgerGrant(grant, owner)?.scope.scopeId).toBe(owner)
    expect(centralDailyLedgerGrant({ ...grant, tier: 'Premium' }, owner)?.tier).toBe('Premium')
  })

  it('validates revisions and disallows a later page without a snapshot', () => {
    expect(validRevision('9223372036854775807')).toBe(true)
    for (const revision of [undefined, 2, '01', '-1', '9223372036854775808']) {
      expect(validRevision(revision)).toBe(false)
    }
    expect(dailyWebInput({ action: 'list', after: '0' })).toBe(true)
    expect(dailyWebInput({ action: 'list', after: '1' })).toBe(false)
    expect(dailyWebInput({ action: 'list', after: '3', through: '2' })).toBe(false)
    expect(dailyWebInput({ action: 'save', command: [] })).toBe(false)
    expect(dailyWebInput({ action: 'save', command: {}, owner })).toBe(false)
    expect(dailyWebInput({ action: 'delete' })).toBe(false)
  })

  it('reports a save only after the server responds and reloads the stored entry', async () => {
    const rows: Receipt[] = []
    const request = async <T,>(input: unknown): Promise<T> => {
      const { action, command } = input as { action: string; command?: Command }
      if (action === 'list') {
        return { records: rows, nextCursor: null, through: String(rows.length) } as T
      }
      if (!command) throw Error('expected command')
      const entry = post(command)
      const response = { revision: String(rows.length + 1), digest: 'a'.repeat(64), entry }
      rows.push(response)
      return response as T
    }
    const view = render(<DailyLedger store={webLedgerStore(request)} language="en" web />)
    fireEvent.click(await screen.findByRole('button', { name: 'Money received' }))
    fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '20' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add category' }))
    fireEvent.change(screen.getByLabelText('Custom category'), { target: { value: ' Consultation ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(screen.getByText('Saved to the server')).toBeInTheDocument())
    expect(rows[0].entry.command).toMatchObject({ categoryLabel: 'Consultation' })
    expect(rows[0].entry.postings[0].delta).toBe('2000')
    view.unmount()
    render(<DailyLedger store={webLedgerStore(request)} language="en" web />)
    await screen.findByRole('heading', { name: 'Daily Ledger' })
    expect(rows).toHaveLength(1)
    expect(screen.getAllByText(/₹20\.00/).length).toBeGreaterThan(0)
    expect(screen.queryByText('Saved on this phone')).toBeNull()
    expect(screen.getByText('Consultation')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Money paid' }))
    expect(screen.getByRole('option', { name: 'Consultation' })).toBeInTheDocument()

  })

  it('rejects a wrong receipt, a broken cursor and a missing revision', async () => {
    const command: Command = { version: 1, id: owner, date: today(), kind: 'income',
      wallet: 'cash', amountMinor: '900', note: '' }
    const request = vi.fn().mockResolvedValueOnce({ revision: '0', entry: post(command) })
      .mockResolvedValueOnce({ through: '1', nextCursor: '0', records: [] })
      .mockResolvedValueOnce({ through: '2', nextCursor: null, records: [{ revision: '2', entry: post(command) }] })
      .mockResolvedValueOnce({ through: '1', nextCursor: '1', records: [{ revision: '1', entry: post(command) }] })
      .mockResolvedValueOnce({ through: 'x', nextCursor: null, records: [] })
    const store = webLedgerStore(request)
    await expect(store.save(command)).rejects.toThrow('DAILY_WEB_RESPONSE_INVALID')
    for (let i = 0; i < 4; i++) await expect(store.list()).rejects.toThrow('DAILY_WEB_RESPONSE_INVALID')
  })
})

it('keeps opening balance actions unavailable on the older web gateway', async () => {
  const request = vi.fn().mockRejectedValueOnce(new Error('DAILY_WEB_INPUT_INVALID'))
    .mockResolvedValueOnce({ through: '0', nextCursor: null, records: [] })
  const store = webLedgerStore(request)
  render(<DailyLedger store={store} language="en" web/>)
  await screen.findByRole('heading', { name: 'Daily Ledger' })
  expect(request).toHaveBeenNthCalledWith(1, expect.objectContaining({ action: 'list', openingBalances: true }))
  expect(request).toHaveBeenNthCalledWith(2, { action: 'list', after: '0', through: undefined })
  expect(screen.queryByRole('button', { name: 'Set savings amount' })).toBeNull()
  expect(store.openingBalances).toBe(false)
})

it('keeps the confirmed saved entry visible when a Web refresh fails', async () => {
  const save = vi.fn(async (command: Command) => post(command))
  const list = vi.fn().mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('offline'))
  render(<DailyLedger store={{ list, save }} language="en" web/>)
  fireEvent.click(await screen.findByRole('button', { name: 'Money received' }))
  fireEvent.change(screen.getByLabelText('Amount'), { target: { value: '25' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByText('Saved to the server')).toBeVisible()
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not refresh')
  expect(screen.getAllByText('₹25.00').length).toBeGreaterThan(0)
  expect(save).toHaveBeenCalledOnce()
})

it('negotiates the category master capability before submitting a stable-ID category change', async () => {
  const categoryId = crypto.randomUUID()
  const saved = { id: categoryId, parentId: null, name: 'Food', revision: 1, retired: false }
  const request = vi.fn(async <T,>(input: unknown): Promise<T> => {
    const payload = input as { action: string }
    if (payload.action === 'list') return { records: [], nextCursor: null, through: '0',
      linkedCashCorrections: true, categoryMaster: true, atomicPersonOpening: true } as T
    if (payload.action === 'categoryList') return { version: 1, records: [saved] } as T
    if (payload.action === 'categorySave') return saved as T
    throw Error('Unexpected operation')
  })
  const store = webLedgerStore(<T,>(input: unknown) => request(input) as Promise<T>)
  expect(store.categoryMaster).toBeUndefined()
  await store.list()
  const master = store.categoryMaster
  expect(master).toBeDefined()
  expect(await master!.list()).toEqual([saved])
  expect(await master!.save({ id: categoryId, name: 'Groceries', parentId: null,
    expectedRevision: 0, retire: false })).toEqual(saved)
  expect(request).toHaveBeenLastCalledWith({ action: 'categorySave', change: {
    id: categoryId, name: 'Groceries', parentId: null, expectedRevision: 0, retire: false,
  } })
})

it.each([
  [{ action: 'savePartyCorrection', reversal: {}, replacement: {}, categoryId: 'category' }, true],
  [{ action: 'savePartyCorrection', reversal: {}, replacement: {} }, true],
  [{ action: 'savePartyCorrection', reversal: {}, replacement: {}, categoryId: null }, false],
  [{ action: 'savePartyCorrection', reversal: {}, replacement: [] }, false],
  [{ action: 'savePartyCorrection', reversal: null, replacement: {} }, false],
  [{ action: 'savePartyCorrection', reversal: {}, replacement: {}, owner: 'other' }, false],
  [{ action: 'saveCategorized', command: {}, categoryId: 'category' }, true],
  [{ action: 'saveCategorized', command: {}, categoryId: 1 }, false],
  [{ action: 'categorySave', change: {} }, true],
  [{ action: 'categorySave', change: [] }, false],
  [{ action: 'categoryList' }, true],
  [{ action: 'categoryList', owner: 'other' }, false],
  [{ action: 'list', after: '3', through: '3', openingBalances: true }, true],
  [{ action: 'list', after: '0', openingBalances: false }, false],
  [{ action: 'audit', after: '0', through: 'invalid' }, false],
  [{ action: 'audit', after: '0', openingBalances: true }, false],
])('checks the exact allowed request shape %#', (input, accepted) => {
  expect(dailyWebInput(input)).toBe(accepted)
})

it.each([
  [{ id: 'opening', kind: 'openingReceivable', amountMinor: '100' }, true],
  [{ id: 'opening', kind: 'openingPayable', amountMinor: '100' }, true],
  [null, false],
  [[], false],
  [{ id: 'opening', kind: 'openingPayable', amountMinor: 100 }, false],
  [{ id: 'opening', kind: 'income', amountMinor: '100' }, false],
  [{ id: 1, kind: 'openingPayable', amountMinor: '100' }, false],
  [{ id: 'opening', kind: 'openingPayable', amountMinor: '100', owner: 'other' }, false],
])('validates the exact opening dues payload before accepting it %#', (due, accepted) => {
  expect(dailyWebInput({ action: 'savePersonOpening', person: {}, due })).toBe(accepted)
})

it('falls back to a legacy gateway without letting it store unknown Business Accounts commands', async () => {
  const request = vi.fn()
    .mockRejectedValueOnce(new Error('KHATA_INPUT_INVALID'))
    .mockResolvedValueOnce({ through:'0', nextCursor:null, records:[], atomicPartyCorrection:true, atomicTransactionCorrection:true })
  const store = webLedgerStore(<T,>(input:unknown)=>request(input) as Promise<T>)
  expect(await store.list()).toEqual([])
  expect(request.mock.calls.map(([input])=>input)).toEqual([
    {action:'list',after:'0',openingBalances:true,businessAccounts:true,through:undefined},
    {action:'list',after:'0',openingBalances:true,through:undefined},
  ])
  expect(store.openingBalances).toBe(true)
  expect(store.businessAccounts).toBe(false)
  await expect(store.save({version:1,id:owner,date:today(),kind:'businessParty',name:'Fixture',note:''})).rejects
    .toThrow('DAILY_WEB_UPGRADE_REQUIRED')
  expect(request).toHaveBeenCalledTimes(2)
})
