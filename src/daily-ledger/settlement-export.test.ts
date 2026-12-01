// @vitest-environment node
import { expect, it, vi } from 'vitest'
import { post } from './journal'
import { downloadDailyLedgerCsv, personHistoryExport, settlementExport } from './settlement-export'

it('exports exact paise and reversal references and escapes untrusted spreadsheet text', async () => {
  const header = { version: 1, date: '2026-11-02', note: '' } as const
  const bill = post({ ...header, id: crypto.randomUUID(), kind: 'bill', billType: 'water',
    category: 'monthlyBillBudget', dueDate: header.date, amountMinor: '50000' })
  const payment = post({ ...header, id: crypto.randomUUID(), kind: 'billPay', obligationId: bill.command.id,
    wallet: 'bank', amountMinor: '30001', note: '=1+1,"test"' }, bill)
  const reversal = post({ ...header, id: crypto.randomUUID(), kind: 'reversal', originalId: payment.command.id }, payment)
  const csv = await settlementExport([payment.command, reversal.command], bill.command.id).text()
  expect(csv).toContain('"billPay","30001","bank"')
  expect(csv).toContain('"reversal","",""')
  expect(csv).toContain('"' + reversal.command.id + '","' + bill.command.id + '","' + payment.command.id + '"')
  expect(csv).toContain('"\'=1+1,""test"""')
})

it('exports all obligations, payments and reversals for only the selected person', async () => {
  const header = { version: 1, date: '2026-11-02', note: '' } as const
  const personId = crypto.randomUUID()
  const loan = post({ ...header, id: crypto.randomUUID(), kind: 'lend', personId, wallet: 'bank', amountMinor: '20000' })
  const opening = post({ ...header, id: crypto.randomUUID(), kind: 'openingPayable', personId, amountMinor: '5000' })
  const payment = post({ ...header, id: crypto.randomUUID(), kind: 'loanRepay', obligationId: loan.command.id,
    wallet: 'cash', amountMinor: '6000' }, loan)
  const reversal = post({ ...header, id: crypto.randomUUID(), kind: 'reversal', originalId: payment.command.id }, payment)
  const other = post({ ...header, id: crypto.randomUUID(), kind: 'lend', personId: crypto.randomUUID(),
    wallet: 'cash', amountMinor: '8000' })
  const csv = await personHistoryExport([other, reversal, payment, opening, loan].map(entry => entry.command), personId).text()
  expect(csv).toContain('"openingPayable","5000",""')
  expect(csv).toContain('"lend","20000","bank"')
  expect(csv).toContain('"' + reversal.command.id + '","' + loan.command.id + '","' + payment.command.id + '"')
  expect(csv).not.toContain(other.command.id)
})


it('downloads a CSV without changing its bytes and revokes the temporary URL after use', () => {
  const file = new File(['date,amount\r\n2026-12-01,1234\r\n'], 'daily-ledger-2026-12.csv', { type: 'text/csv' })
  const click = vi.fn()
  const element = { href: '', download: '', click }
  const createElement = vi.fn(() => element)
  const createObjectURL = vi.fn(() => 'blob:khata-test-report')
  const revokeObjectURL = vi.fn()
  vi.stubGlobal('document', { createElement })
  vi.stubGlobal('URL', { createObjectURL, revokeObjectURL })
  vi.useFakeTimers()
  try {
    downloadDailyLedgerCsv(file)
    expect(createObjectURL).toHaveBeenCalledExactlyOnceWith(file)
    expect(createElement).toHaveBeenCalledExactlyOnceWith('a')
    expect(element.href).toBe('blob:khata-test-report')
    expect(element.download).toBe(file.name)
    expect(click).toHaveBeenCalledTimes(1)
    expect(revokeObjectURL).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1000)
    expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:khata-test-report')
  } finally {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  }
})
