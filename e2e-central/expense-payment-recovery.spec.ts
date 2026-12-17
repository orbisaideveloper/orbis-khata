import { expect, test, type Dialog } from '@playwright/test'
import { defaultSettings } from '../src/accounting/workspace-contract'
import { runProfiles, type ProfileState } from '../src/expense-profiles/model'
import { emptyStatementRelay } from './statement-relay-fixture'

test('Khata expense payments confirm advances and show the exact pending bank payment before retry', async ({ page }) => {
  const owner = { orbisIdentityId: '11111111-1111-7111-8111-111111111111', displayId: 'ORB-U-23456789' }
  const company = '22222222-2222-4222-8222-222222222222'
  const profileId = '33333333-3333-4333-8333-333333333333'
  const categoryId = '44444444-4444-4444-8444-444444444444'
  const key = 'khata-expense-pending-v1:' + owner.orbisIdentityId + ':' + company
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS', 'access-control-allow-headers': 'content-type,authorization' }
  const ordinary: Record<string, unknown>[] = []
  const payments: Record<string, unknown>[] = []
  const profilePostings: Record<string, unknown>[] = []
  let failFirstRead = true
  let state: ProfileState = { categories: [{ id: categoryId, name: 'Salary' }], profiles: [{
    id: profileId, name: 'Fixture helper', categoryId, opening: '0', openingDate: '2026-11-01',
    schedule: { kind: 'SALARY', mode: 'CALENDAR', start: '2026-11-01', amount: '10000', changes: [] },
  }], payments: [] }
  await page.clock.setFixedTime(new Date('2026-11-30T10:00:00Z'))
  await page.addInitScript(customer => {
    localStorage.setItem('orbis.central.customer.v1', JSON.stringify({ version: 1, customer, accessToken: 'test.access', refreshToken: 'test.refresh', expiresAt: Date.now() + 3600000 }))
    localStorage.setItem('orbis-khata-ui-language-v1', 'en')
  }, owner)
  await page.route('https://admin.example.test/**', route => route.fulfill({ headers, json: { version: 'orbis.customer.v1', customer: owner } }))
  await page.route('https://data.example.test/**', async route => {
    if (await emptyStatementRelay(route)) return
    if (route.request().method() === 'OPTIONS') return route.fulfill({ headers, status: 204 })
    const { operation, input } = route.request().postDataJSON()
    if (operation === 'expense-post') {
      ordinary.push(input)
      if (ordinary.length === 1) return route.abort('failed')
      return route.fulfill({ headers, json: { data: { id: input.id } } })
    }
    if (operation === 'expense-profiles' && input.action === 'list' && failFirstRead) {
      failFirstRead = false
      return route.abort('failed')
    }
    if (operation === 'expense-profiles' && input.action === 'pay') {
      payments.push(input)
      state = await runProfiles(state, input, async row => { profilePostings.push(row); return {} })
    }
    const readData: Record<string, unknown> = {
      companies: [{ id: company, name: 'Expense payment fixture' }], masters: { parties: [], items: [] },
      report: { balances: {}, ledger_balances: {}, parties: [], entries: [], count: 0, as_of: '2026-11-30' },
      'expense-report': { balances: {}, categories: [], bills: [], entries: [], count: 0 },
      'inventory-report': { items: [], warehouses: [], stocks: [], documents: [], count: 0 },
      'retired-companies': [], 'expense-profiles': state,
    }
    const data = operation === 'workspace' && input.action === 'settings' ? defaultSettings() : readData[operation]
    expect(data, 'Unexpected fixture operation: ' + operation).toBeDefined()
    return route.fulfill({ headers, json: { data } })
  })
  const account = page.locator('.workspace-settings').filter({ has: page.getByRole('heading', { name: 'Receive / pay', exact: true }) })
  const expense = account.locator('.expense-payment')
  const openForm = async () => {
    if (!await account.isVisible()) {
      await page.getByLabel('More options').click()
      await page.locator('.workspace-menu-panel').getByRole('button', { name: 'Accounts', exact: true }).click()
    }
    await account.getByLabel('Type').selectOption('expense')
    await expect(expense).toBeVisible()
  }
  let choices: boolean[] = []
  const confirmations: string[] = []
  const onConfirm = async (dialog: Dialog) => {
    confirmations.push(dialog.message())
    await (choices.shift() ? dialog.accept() : dialog.dismiss())
  }
  page.on('dialog', onConfirm)
  const saved = () => page.evaluate(k => sessionStorage.getItem(k), key)
  await page.goto('http://127.0.0.1:4188/')
  await page.getByRole('button', { name: /Khata Boi.*Open/ }).click()
  await openForm()
  const unavailable = expense.getByRole('alert').filter({ hasText: 'Accounts unavailable.' })
  await expect(unavailable).toBeVisible()
  await unavailable.getByRole('button', { name: 'Retry', exact: true }).click()
  const submit = expense.getByRole('button', { name: 'Review & save', exact: true })
  await expect(submit).toBeEnabled()
  await expense.getByLabel('Name', { exact: true }).fill('Fixture driver')
  await expense.getByLabel('Category', { exact: true }).fill('Fuel')
  await expense.getByLabel('Date', { exact: true }).fill('2026-11-28')
  await expense.getByRole('combobox', { name: 'Settlement', exact: true }).selectOption('bank')
  await expense.getByLabel('Amount', { exact: true }).fill('25.50')
  choices = [false]
  await submit.click()
  expect(confirmations.at(-1)).toContain('₹25.50')
  expect(ordinary).toHaveLength(0)
  expect(await saved()).toBeNull()
  choices = [true]
  await submit.click()
  await expect(expense.getByText('Save not confirmed. Retry the same payment.', { exact: true })).toBeVisible()
  expect(ordinary).toHaveLength(1)
  expect(ordinary[0]).toMatchObject({ company, kind: 'charge', date: '2026-11-28', amount: '2550', payee: 'Fixture driver', category: 'Fuel', method: 'bank', parent: null })
  const draft = await saved()
  expect(draft).not.toBeNull()
  await page.reload()
  await expect(page.locator('main')).toHaveAttribute('data-view', 'khata')
  await openForm()
  const retry = expense.getByRole('button', { name: 'Retry same payment', exact: true })
  await expect(retry).toBeEnabled()
  const pending = expense.getByRole('status').filter({ hasText: 'Unconfirmed expense payment' })
  for (const detail of ['Fixture driver', 'Fuel', 'Bank', '2026-11-28', '₹25.50']) await expect(pending).toContainText(detail, { timeout: 2200 })
  expect(await saved()).toBe(draft)
  await retry.click()
  await expect(expense.getByText('Payment saved.', { exact: true })).toBeVisible()
  expect(ordinary).toHaveLength(2)
  expect(ordinary[0]).toEqual(ordinary[1])
  expect(await saved()).toBeNull()
  await expect(pending).toHaveCount(0)
  await expense.getByRole('combobox', { name: 'Paid to', exact: true }).selectOption(profileId)
  await expect(expense.getByText('Due: ₹100.00', { exact: true })).toBeVisible()
  await expense.getByRole('combobox', { name: 'Settlement', exact: true }).selectOption('cash')
  await expense.getByLabel('Amount', { exact: true }).fill('125')
  choices = [true, false]
  await submit.click()
  expect(confirmations.at(-2)).toContain('Save as advance?')
  expect(confirmations.at(-1)).toContain('₹125.00')
  expect(payments).toHaveLength(0)
  choices = [true, true]
  await submit.click()
  await expect(expense.getByText('Advance: ₹25.00', { exact: true })).toBeVisible()
  expect(payments).toHaveLength(1)
  expect(payments[0]).toMatchObject({ company, action: 'pay', payment: { profileId, amount: '12500', method: 'cash', date: '2026-11-30', allowAdvance: true } })
  expect(profilePostings).toHaveLength(1)
  expect(profilePostings[0]).toMatchObject({ amount: '12500', method: 'cash', payee: 'Fixture helper' })
  const profileDraftKey = 'orbis.expense-profiles.pending.v1:' + owner.orbisIdentityId + ':' + company
  const unrelated = JSON.stringify({ company, action: 'bill', operationId: '55555555-5555-4555-8555-555555555555',
    bill: { id: '66666666-6666-4666-8666-666666666666', profileId, date: '2026-11-30', amount: '9500' } })
  await page.evaluate(({ key, value }) => sessionStorage.setItem(key, value), { key: profileDraftKey, value: unrelated })
  await account.getByLabel('Type').selectOption('receipt')
  await openForm()
  await expect(expense.getByRole('alert')).toContainText('Open Salary and bills to finish it.')
  await expect(expense.getByRole('button', { name: /Retry same payment|Review & save/ })).toHaveCount(0)
  expect(await page.evaluate(key => sessionStorage.getItem(key), profileDraftKey)).toBe(unrelated)
  expect(payments).toHaveLength(1)
  expect(ordinary).toHaveLength(2)
})
