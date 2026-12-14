import { expect, it } from 'vitest'
import { monthlyReport } from './monthly-report'
import { post } from './journal'

const header = (date: string) => ({ version: 1 as const, id: crypto.randomUUID(), date, note: '' })
const csv = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(String(reader.result))
  reader.onerror = () => reject(reader.error)
  reader.readAsText(file)
})

it('exports sorted daily income, spending and wallet changes in exact paise without private notes or IDs', async () => {
  const income = post({ ...header('2026-12-03'), kind: 'income', wallet: 'bank', amountMinor: '1050' })
  const cash = post({ ...header('2026-12-01'), kind: 'opening', wallet: 'cash', amountMinor: '5000' })
  const expense = post({ ...header('2026-12-03'), kind: 'expense', wallet: 'bank', amountMinor: '250' })
  const transfer = post({ ...header('2026-12-02'), kind: 'transfer', from: 'cash', to: 'bank', amountMinor: '1200' })
  const file = monthlyReport([income, expense, transfer, cash], '2026-12-03')
  expect(file.name).toBe('daily-ledger-2026-12.csv')
  expect(file.type).toBe('text/csv')
  const content = await csv(file)
  expect(content).toBe([
    'date,cash_change_paise,bank_change_paise,income_paise,expense_paise',
    '2026-12-01,5000,0,0,0',
    '2026-12-02,-1200,1200,0,0',
    '2026-12-03,0,800,1050,250',
    '',
  ].join('\r\n'))
  for (const entry of [income, expense, transfer, cash]) expect(content).not.toContain(entry.command.id)
})

it('honors the selected as-of date and excludes earlier months, future rows and zero-posting commands', async () => {
  const previous = post({ ...header('2026-11-30'), kind: 'income', wallet: 'cash', amountMinor: '700' })
  const visible = post({ ...header('2026-12-04'), kind: 'expense', wallet: 'cash', amountMinor: '80' })
  const future = post({ ...header('2026-12-06'), kind: 'income', wallet: 'bank', amountMinor: '900' })
  const metadata = post({ ...header('2026-12-04'), kind: 'budget', category: 'food', amountMinor: '1000' })
  expect(await csv(monthlyReport([previous, visible, future, metadata], '2026-12-04')))
    .toBe('date,cash_change_paise,bank_change_paise,income_paise,expense_paise\r\n2026-12-04,-80,0,0,80\r\n')
  expect(await csv(monthlyReport([previous, visible, future], '2026-12-03')))
    .toBe('date,cash_change_paise,bank_change_paise,income_paise,expense_paise\r\n')
})


it('exports shared cash but not business receipts or reversals as Income', async()=>{
  const date='2026-12-04'
  const receipt=post({...header(date),kind:'businessCash',direction:'receive',amountMinor:'5500',
    partyId:crypto.randomUUID(),categoryId:crypto.randomUUID()})
  const undo=post({...header('2026-12-05'),kind:'reversal',originalId:receipt.command.id},receipt)
  const income=post({...header(date),kind:'income',wallet:'bank',amountMinor:'100'})
  expect(await csv(monthlyReport([receipt,undo,income],'2026-12-05')))
    .toBe('date,cash_change_paise,bank_change_paise,income_paise,expense_paise\r\n2026-12-04,5500,100,100,0\r\n2026-12-05,-5500,0,0,0\r\n')
})
