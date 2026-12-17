import { expect, test } from '@playwright/test'
import { defaultSettings } from '../src/accounting/workspace-contract'
import { emptyStatementRelay } from './statement-relay-fixture'

test('Khata payment cancellation and unconfirmed retry preserve the exact settlement', async ({ page }) => {
  const issuer = { orbisIdentityId: '11111111-1111-7111-8111-111111111111', displayId: 'ORB-U-23456789' }
  const company = '22222222-2222-4222-8222-222222222222'
  const party = '55555555-5555-4555-8555-555555555555'
  const parties = [{ id: party, name: 'Fixture supplier', kind: 'both', receivable: '10000', payable: '5000' }]
  const key = 'khata-workspace-pending:' + issuer.orbisIdentityId + ':' + company
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS', 'access-control-allow-headers': 'content-type,authorization' }
  const attempts: Record<string, unknown>[] = []
  await page.clock.setFixedTime(new Date('2026-11-30T10:00:00Z'))
  await page.addInitScript(customer => {
    localStorage.setItem('orbis.central.customer.v1', JSON.stringify({ version: 1, customer, accessToken: 'test.access', refreshToken: 'test.refresh', expiresAt: Date.now() + 3600000 }))
    localStorage.setItem('orbis-khata-ui-language-v1', 'en')
  }, issuer)
  await page.route('https://admin.example.test/**', route => route.fulfill({ headers, json: { version: 'orbis.customer.v1', customer: issuer } }))
  await page.route('https://data.example.test/**', async route => {
    if (await emptyStatementRelay(route)) return
    if (route.request().method() === 'OPTIONS') return route.fulfill({ headers, status: 204 })
    const { operation, input } = route.request().postDataJSON()
    if (operation === 'workspace' && input.action === 'payment') {
      attempts.push(input)
      if (attempts.length === 1) return route.abort('failed')
      return route.fulfill({ headers, json: { data: { id: input.id } } })
    }
    const readData: Record<string, unknown> = {
      companies: [{ id: company, name: 'Payment fixture' }],
      masters: { parties, items: [] },
      report: { balances: {}, ledger_balances: {}, parties, entries: [], count: 0, as_of: '2026-11-30' },
      'party-balance': input.kind === 'sale' ? '10000' : '5000',
      'expense-report': { balances: {}, categories: [], bills: [], entries: [], count: 0 },
      'inventory-report': { items: [], warehouses: [], stocks: [], documents: [], count: 0 },
      'retired-companies': [],
    }
    const data = operation === 'workspace' && input.action === 'settings' ? defaultSettings() : readData[operation]
    expect(data, 'Unexpected fixture operation: ' + operation).toBeDefined()
    await route.fulfill({ headers, json: { data } })
  })
  const payment = page.locator('.workspace-settings').filter({ has: page.getByRole('heading', { name: 'Receive / pay', exact: true }) })
  const openPayment = async () => {
    await page.getByLabel('More options').click()
    await page.locator('.workspace-menu-panel').getByRole('button', { name: 'Accounts', exact: true }).click()
    await expect(payment).toBeVisible()
  }
  const stored = () => page.evaluate(k => sessionStorage.getItem(k), key)
  await page.goto('http://127.0.0.1:4188/')
  await page.getByRole('button', { name: /Khata Boi.*Open/ }).click()
  await openPayment()
  await payment.getByLabel('Type').selectOption('payment')
  await payment.getByRole('combobox', { name: 'Party', exact: true }).selectOption(party)
  await payment.getByLabel('Date', { exact: true }).fill('2026-11-28')
  await payment.getByLabel('Amount', { exact: true }).fill('25.50')
  await payment.getByRole('combobox', { name: 'Account', exact: true }).selectOption('bank')
  await payment.getByLabel('Reference (optional)', { exact: true }).fill('PAY-1358')
  await payment.getByLabel('Description', { exact: true }).fill('November settlement')
  await expect(payment.locator('.outstanding-preview')).toContainText('₹24.50')
  const submit = payment.getByRole('button', { name: 'Review & save', exact: true })
  page.once('dialog', async dialog => {
    expect(dialog.message()).toContain('₹25.50')
    await dialog.dismiss()
  })
  await submit.click()
  expect(attempts).toHaveLength(0)
  expect(await stored()).toBeNull()
  page.once('dialog', dialog => dialog.accept())
  await submit.click()
  await expect(payment.getByText('Save not confirmed. Retry the same entry.', { exact: true })).toBeVisible()
  expect(attempts).toHaveLength(1)
  expect(attempts[0]).toMatchObject({ company, party, action: 'payment', kind: 'payment', account: 'bank', date: '2026-11-28', amount: '2550', reference: 'PAY-1358', note: 'November settlement' })
  const retained = await stored()
  expect(retained).not.toBeNull()
  await page.reload()
  await expect(page.locator('main')).toHaveAttribute('data-view', 'khata')
  if (!await payment.isVisible()) await openPayment()
  const retry = payment.getByRole('button', { name: 'Retry same payment', exact: true })
  await expect(retry).toBeVisible()
  const pending = payment.getByRole('status').filter({ hasText: 'Unconfirmed payment' })
  await expect(pending).toContainText('Pay money')
  for (const detail of ['Fixture supplier', 'Bank', '2026-11-28', '₹25.50', 'PAY-1358']) await expect(pending).toContainText(detail)
  expect(await stored()).toBe(retained)
  await expect(payment.getByLabel('Type')).toHaveCount(0)
  await expect(payment.getByLabel('Amount', { exact: true })).toHaveCount(0)
  await retry.click()
  await expect(payment.getByText('Payment saved.', { exact: true })).toBeVisible()
  expect(attempts).toHaveLength(2)
  expect(attempts[1]).toEqual(attempts[0])
  expect(await stored()).toBeNull()
  await expect(pending).toHaveCount(0)
})
