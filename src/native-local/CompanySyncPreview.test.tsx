import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CompanySyncConflict } from '../sync/company-transfer'
import { CompanySyncPreview } from './CompanySyncPreview'

const { cloud, local, owner, readExport, importCompany, syncCompany, lottery } = vi.hoisted(() => ({ cloud: vi.fn(), local: vi.fn(), owner: vi.fn(), readExport: vi.fn(), importCompany: vi.fn(), syncCompany: vi.fn(), lottery: vi.fn() }))
vi.mock('./lottery-sync', () => ({ syncWebLottery: lottery }))
vi.mock('../accounting/api', () => ({ readOnlineCompanies: cloud, readOnlineCompanyExport: readExport }))
vi.mock('./runtime', () => ({ readNativeCompaniesForComparison: local, nativeLocalActor: owner, importNativeCompany: importCompany, syncNativeCompany: syncCompany }))

beforeEach(() => {
  vi.resetAllMocks()
  cloud.mockResolvedValue([{ id: 'web-1', name: 'Web store' }])
  local.mockResolvedValue([{ id: 'local-1', name: 'Phone store' }])
  owner.mockReturnValue('actor')
})
afterEach(cleanup)

function compare() {
  render(<CompanySyncPreview actor="actor" language="en" />)
  fireEvent.click(screen.getByRole('button', { name: 'View company lists' }))
}

it('shows both lists separately for the same ORBIS account', async () => {
  compare()
  expect(await screen.findByText('Web companies (1)')).toBeVisible()
  expect(screen.getByText('Companies on this phone (1)')).toBeVisible()
  expect(screen.getByText('Web store')).toBeVisible()
  expect(screen.getByText('Phone store')).toBeVisible()
  expect(cloud).toHaveBeenCalledWith('actor')
  expect(local).toHaveBeenCalledWith('actor')
})

it('never shows a partial or stale list when the account changes', async () => {
  owner.mockReturnValue('new-account')
  compare()
  expect(await screen.findByText(/Could not load both lists/u)).toBeVisible()
  expect(screen.queryByText('Web store')).toBeNull()
  expect(screen.queryByText('Phone store')).toBeNull()
})


function companyExport() {
  return {
    version: 1, actor: 'actor', company: { id: 'web-1', name: 'Web store' },
    unsupported: false, balances: { cash: '1000' }, settings: null, expenseProfiles: null,
    parties: [], entries: [], expenses: [], items: [], warehouses: [], documents: [],
    reversals: [], paymentLinks: {}, expenseBillLines: {}, fiscalCounters: {}, productionRoutes: {},
  }
}

it('previews before importing and keeps the existing phone company visible', async () => {
  const payload = companyExport()
  readExport.mockResolvedValue(payload)
  compare()
  fireEvent.click(await screen.findByRole('button', { name: 'Preview import' }))
  expect(await screen.findByText('₹10.00')).toBeVisible()
  expect(importCompany).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Import to this phone' }))
  expect(await screen.findByText('Company imported to this phone.')).toBeVisible()
  expect(importCompany).toHaveBeenCalledWith('actor', 'web-1', payload)
  expect(screen.getByText('Phone store')).toBeVisible()
  expect(screen.getByText('Companies on this phone (2)')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Preview import' })).toBeNull()
})


it.each([
  [undefined, /Last sync/u],
  ['KHATA_COMPANY_SYNC_CONFLICT', /No changes were saved/u],
  ['OFFLINE', /Check your connection/u],
])('reports the outcome when updating an existing company (%s)', async (reason, message) => {
  local.mockResolvedValue([{ id: 'web-1', name: 'Web store' }])
  readExport.mockResolvedValue({ source: 'web' })
  if (reason) syncCompany.mockRejectedValue(new Error(reason))
  else syncCompany.mockResolvedValue({ changed: true, syncedAt: '2026-11-16T06:00:00Z' })
  compare()
  fireEvent.click(await screen.findByRole('button', { name: 'Sync now' }))
  expect(await screen.findByText(message)).toBeVisible()
  expect(syncCompany).toHaveBeenCalledWith('actor', 'web-1', { source: 'web' })
})

it('shows a safe reason for a blocked sync', async () => {
  local.mockResolvedValue([{ id: 'web-1', name: 'Web store' }])
  readExport.mockResolvedValue({ source: 'web' })
  syncCompany.mockRejectedValue(new CompanySyncConflict('PENDING_LOCAL_OUTBOX'))
  compare()
  fireEvent.click(await screen.findByRole('button', { name: 'Sync now' }))
  expect(await screen.findByText(/PENDING_LOCAL_OUTBOX/u)).toBeVisible()
  expect(screen.getByText(/No changes were saved/u)).toBeVisible()
})

it('keeps both actions disabled during Lottery import and distinguishes a connection failure from a later no-op', async () => {
  let reject!: (error: Error) => void
  lottery.mockReturnValueOnce(new Promise((_resolve, fail) => { reject = fail }))
    .mockResolvedValueOnce({ changed: false })
  render(<CompanySyncPreview actor="actor" language="en" />)
  const pull = screen.getByRole('button', { name: 'Sync Lottery from web' })
  fireEvent.click(pull)
  expect(pull).toBeDisabled()
  expect(screen.getByRole('button', { name: 'View company lists' })).toBeDisabled()
  expect(lottery).toHaveBeenCalledExactlyOnceWith('actor')
  await act(async () => reject(new Error('Fixture offline')))
  expect(screen.getByText(/Lottery sync stopped/u)).toBeVisible()
  expect(pull).toBeEnabled()
  fireEvent.click(pull)
  expect(await screen.findByText('Lottery accounts match.')).toBeVisible()
  expect(screen.queryByText(/Lottery sync stopped/u)).toBeNull()
  expect(importCompany).not.toHaveBeenCalled()
})

it('cancels a reviewed company before any native import and retains the existing phone list', async () => {
  readExport.mockResolvedValue(companyExport())
  compare()
  fireEvent.click(await screen.findByRole('button', { name: 'Preview import' }))
  expect(await screen.findByText('₹10.00')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('button', { name: 'Import to this phone' })).toBeNull()
  expect(screen.getByText('Phone store')).toBeVisible()
  expect(screen.getByText('Companies on this phone (1)')).toBeVisible()
  expect(importCompany).not.toHaveBeenCalled()
})
