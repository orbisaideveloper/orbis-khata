import { expect, test, type Dialog } from '@playwright/test'
import { defaultSettings } from '../src/accounting/workspace-contract'
import type { ExpenseEntry } from '../src/accounting/expense-model'
import { emptyStatementRelay } from './statement-relay-fixture'

for (const withLines of [false, true]) {
const title = withLines ? 'Khata expense detail opens the dated payee ledger and saves exact edited lines and discount'
  : 'Khata expense correction and reversal preserve details and block dismissal while saving'
test(title, async ({ page }) => {
  const customer = { orbisIdentityId: '11111111-1111-7111-8111-111111111111', displayId: 'ORB-U-23456789' }
  const company = '22222222-2222-4222-8222-222222222222'
  const editId = '44444444-4444-4444-8444-444444444444'
  const removeId = '55555555-5555-4555-8555-555555555555'
  const payee = 'Expense test supplier'
  const first: ExpenseEntry = { id: editId, category: 'Power', payee, parent_id: null, reverses_id: null,
    effective_date: '2026-11-25', kind: 'charge', method: 'bank', amount: '10000', reference: 'E-EDIT',
    reversed: false, note: 'Original expense' }
  const entries = [first, { ...first, id: removeId, reference: 'E-REMOVE', effective_date: '2026-11-27', amount: '7500' }]
  const changes: Record<string, unknown>[] = [], expenseReads: Record<string, unknown>[] = [], inventoryReads: Record<string, unknown>[] = []
  const line = { description: 'Electricity part', quantity: '2500000', unit: 'unit', rate: '4000', unit_rate: '40.00' }
  const allowResponse = Promise.withResolvers<void>()
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS',
    'access-control-allow-headers': 'content-type,authorization' }
  await page.clock.setFixedTime(new Date('2026-11-30T10:00:00Z'))
  await page.addInitScript(owner => {
    localStorage.setItem('orbis.central.customer.v1', JSON.stringify({ version: 1, customer: owner,
      accessToken: 'test.access', refreshToken: 'test.refresh', expiresAt: Date.now() + 3600000 }))
    localStorage.setItem('orbis-khata-ui-language-v1', 'en')
  }, customer)
  await page.route('https://admin.example.test/**', route => route.fulfill({ headers, json: { version: 'orbis.customer.v1', customer } }))
  await page.route('https://data.example.test/**', async route => {
    if (await emptyStatementRelay(route)) return
    if (route.request().method() === 'OPTIONS') return route.fulfill({ headers, status: 204 })
    const { operation, input } = route.request().postDataJSON()
    if (operation === 'workspace' && input.action === 'correct') {
      const original = entries.find(row => row.id === input.target && !row.reversed)
      expect(original).toBeDefined()
      expect(input).toMatchObject({ company, type: 'expense' })
      changes.push(input)
      if (input.replacement) {
        expect(input).toMatchObject({ target: editId, replacement: { company, action: 'expense', ...(withLines
          ? { discount: '2250', lines: [{ ...line, description: 'Reviewed electricity', quantity: '3000000', rate: '3500', unit_rate: '35.00' }] }
          : { lines: [] }),
          command: { company, kind: 'charge', date: '2026-11-26', amount: '8250', method: 'bank',
            category: 'Power', payee, parent: null, reference: 'E-CORRECTED', note: 'Reviewed expense' } } })
        expect(input.replacement.id).not.toBe(editId)
        expect(input.replacement.command.id).toBe(input.replacement.id)
        await allowResponse.promise
        const saved = input.replacement.command
        entries.push({ ...original!, id: saved.id, reference: saved.reference, effective_date: saved.date,
          amount: saved.amount, note: saved.note })
      } else {
        expect(input).toMatchObject({ target: removeId, reason: 'Expense deleted by owner', replacement: null })
      }
      original!.reversed = true
      return route.fulfill({ headers, json: { data: { id: input.id } } })
    }
    const expense = entries.find(row => row.id === input.id)
    if (operation === 'expense-report') expenseReads.push(input)
    if (operation === 'inventory-report') inventoryReads.push(input)
    const dated = entries.filter(row => !input.to || row.effective_date <= input.to)
    const readData: Record<string, unknown> = {
      companies: [{ id: company, name: 'Expense correction fixture' }], masters: { parties: [], items: [] },
      report: { balances: {}, ledger_balances: {}, parties: [], entries: [], count: 0, as_of: '2026-11-30' },
      'expense-report': { balances: {}, categories: [], bills: [], entries: dated, count: dated.length },
      'inventory-report': { items: [], warehouses: [], stocks: [], documents: [], count: 0 }, 'retired-companies': [],
    }
    const data = operation === 'workspace' ? (input.action === 'detail' ? { expense, lines: withLines && expense?.id === editId ? [line] : null } : defaultSettings()) : readData[operation]
    expect(data, 'Unexpected fixture operation: ' + operation).toBeDefined()
    return route.fulfill({ headers, json: { data } })
  })
  await page.goto('http://127.0.0.1:4188/')
  await page.getByRole('button', { name: /Khata Boi.*Open/ }).click()
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Ledger', exact: true }).click()
  const ledger = page.getByRole('region', { name: 'Ledger', exact: true })
  const party = ledger.getByRole('button', { name: payee + ' Expense' })
  const filter = ledger.getByRole('combobox', { name: 'Ledger', exact: true })
  await expect(party).toBeVisible()
  await filter.selectOption('party')
  await expect(party).toHaveCount(0)
  await filter.selectOption('expense')
  const search = ledger.getByRole('searchbox', { name: 'Search by name or item code' })
  await search.fill('nonmatching expense')
  await expect(party).toHaveCount(0)
  await search.fill('Expense test')
  await party.click()
  const detail = page.getByRole('dialog', { name: 'Expense details' })
  const reference = ledger.getByRole('button', { name: 'E-EDIT', exact: true })
  await reference.click()
  await expect(detail).toContainText('₹100.00')
  if (withLines) {
    const payeeLink = detail.getByRole('button', { name: payee, exact: true })
    const beforeDrill = expenseReads.length
    const inventoryBefore = inventoryReads.length
    await payeeLink.click()
    const drilled = detail.getByRole('region', { name: 'Ledger', exact: true })
    await expect(drilled.getByRole('heading', { name: payee, exact: true })).toBeVisible()
    await expect(drilled.getByRole('button', { name: 'E-EDIT', exact: true })).toBeVisible()
    await expect(drilled.getByRole('button', { name: 'E-REMOVE', exact: true })).toHaveCount(0)
    expect(expenseReads.slice(beforeDrill)).toEqual([{ company, from: '0001-01-01', to: '2026-11-25', offset: 0 }])
    expect(inventoryReads).toHaveLength(inventoryBefore)
    await drilled.getByRole('button', { name: 'Back to list', exact: true }).click()
    await expect(payeeLink).toBeVisible()
    await expect(drilled).toHaveCount(0)
    expect(changes).toHaveLength(0)
  }
  await detail.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(detail).toHaveCount(0)
  await reference.click()
  await detail.getByRole('button', { name: 'Edit', exact: true }).click()
  await detail.getByLabel('Date', { exact: true }).fill('2026-11-26')
  await detail.getByLabel('Reference (optional)', { exact: true }).fill('E-CORRECTED')
  if (withLines) {
    await detail.getByLabel('Description', { exact: true }).fill('Reviewed electricity')
    await detail.getByLabel('Quantity', { exact: true }).fill('3')
    await detail.getByLabel('Rate', { exact: true }).fill('35.00')
    await expect(detail.locator('.expense-edit-lines tbody tr')).toContainText('₹105.00')
    await detail.getByLabel('Less / discount', { exact: true }).fill('22.50')
  } else {
    await detail.getByLabel('Amount', { exact: true }).fill('82.50')
  }
  await detail.getByLabel('Note', { exact: true }).fill('Reviewed expense')
  let choices: boolean[] = []
  let seen = 0
  const confirm = async (popup: Dialog) => {
    seen++
    await (choices.shift() ? popup.accept() : popup.dismiss())
  }
  page.on('dialog', confirm)
  const save = detail.getByRole('button', { name: 'Review & save', exact: true })
  choices = [true, false]
  await save.click()
  expect(seen).toBe(2)
  expect(changes).toHaveLength(0)
  choices = [true, true]
  try {
    await save.click()
    await expect.poll(() => changes.length).toBe(1)
    await expect(save).toBeDisabled()
    await expect(detail.getByRole('button', { name: 'Close', exact: true })).toBeDisabled()
    await page.keyboard.press('Escape')
    await expect(detail).toBeVisible({ timeout: 2000 })
    await page.evaluate(() => document.dispatchEvent(new Event('khata-back', { bubbles: true, cancelable: true })))
    await expect(detail).toBeVisible({ timeout: 2000 })
    expect(changes).toHaveLength(1)
  } finally {
    allowResponse.resolve()
  }
  await expect(detail).toHaveCount(0)
  await expect(ledger.getByRole('button', { name: 'E-CORRECTED', exact: true })).toBeVisible()
  await ledger.getByRole('button', { name: 'Delete: E-REMOVE', exact: true }).click()
  const remove = detail.getByRole('button', { name: 'Delete', exact: true })
  choices = [true, false]
  await remove.click()
  expect(seen).toBe(6)
  expect(changes).toHaveLength(1)
  choices = [true, true]
  await remove.click()
  expect(seen).toBe(8)
  await expect(detail).toHaveCount(0)
  const history = ledger.getByText('Correction history', { exact: true })
  await history.click()
  await expect(history.locator('..')).toContainText('E-EDIT')
  await expect(history.locator('..')).toContainText('E-REMOVE')
  await expect(ledger.getByRole('button', { name: 'Delete: E-REMOVE', exact: true })).toHaveCount(0)
  expect(changes).toHaveLength(2)
  await ledger.getByRole('button', { name: 'Back to list', exact: true }).click()
  await expect(party).toBeVisible()
})
}
