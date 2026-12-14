import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LedgerDocumentActions } from './LedgerDocumentActions'

const exported = vi.hoisted(() => vi.fn())
vi.mock('../accounting/ledger-export', () => ({ exportLedger: exported }))
const selected = { name: 'Selected statement', from: '2026-10-01', to: '2026-10-31', headings: ['Item', 'Amount'], rows: [['Selected payment', '₹25.00']], totals: ['₹25.00'] }
const numbered = { ...selected, numberedA4: true }
beforeEach(() => { exported.mockReset(); exported.mockResolvedValue(undefined) })
afterEach(cleanup)

it('disables all outputs when no rows are available', () => {
  const build = vi.fn(() => selected)
  render(<LedgerDocumentActions language="en" document={build} empty/>)
  for (const button of screen.getAllByRole('button')) {
    expect(button).toBeDisabled()
    fireEvent.click(button)
  }
  expect(build).not.toHaveBeenCalled()
  expect(exported).not.toHaveBeenCalled()
})

it('serializes output requests and retries the exact selected document after failure', async () => {
  const build = vi.fn(() => selected)
  let fail!: (error: Error) => void
  exported.mockReturnValueOnce(new Promise<void>((_, reject) => { fail = reject }))
  render(<LedgerDocumentActions language="en" document={build}/>)
  const print = screen.getByRole('button', { name: 'Print' })
  fireEvent.click(print)
  await waitFor(() => expect(exported).toHaveBeenCalledExactlyOnceWith(numbered, 'print'))
  for (const button of screen.getAllByRole('button')) {
    expect(button).toBeDisabled()
    fireEvent.click(button)
  }
  expect(build).toHaveBeenCalledOnce()
  await act(async () => fail(new Error('Printer unavailable')))
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not export the statement')
  expect(print).toBeEnabled()
  fireEvent.click(print)
  await waitFor(() => expect(exported).toHaveBeenCalledTimes(2))
  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
  const share = screen.getByRole('button', { name: 'Share statement' })
  fireEvent.click(share)
  await waitFor(() => expect(exported).toHaveBeenLastCalledWith(numbered, 'share'))
  await waitFor(() => expect(share).toBeEnabled())
  const download = screen.getByRole('button', { name: 'Download statement' })
  fireEvent.click(download)
  await waitFor(() => expect(exported).toHaveBeenLastCalledWith(numbered, 'xlsx'))
})
