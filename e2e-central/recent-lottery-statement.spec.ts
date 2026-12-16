import { readFile } from 'node:fs/promises'
import { test, expect } from '@playwright/test'
import { emptyStatementRelay } from './statement-relay-fixture'

test('Lottery Customer view opens a 20-activity detail statement and exports landscape PDF', async ({ page }) => {
  const customer = { orbisIdentityId: '11111111-1111-7111-8111-111111111111', displayId: 'ORB-U-23456789' }
  const link = { id: 'share-fixture', recentStatement: true, organizationId: 'org-1', partyId: 'seller-1', organization: 'নমুনা মহাজন', party: 'নমুনা সেলার', partyType: 'SELLER', recipient: customer.displayId, status: 'accepted', outgoing: false }
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS', 'access-control-allow-headers': 'content-type,authorization' }
  const payment = { id: 'payment-19', kind: 'payment', date: '2026-12-15', reference: 'P1',
    business: '0', money: '4000', balance: '167380',
    split: { cashPaise: '1000', bankPaise: '1000', pwtPaise: '1000', upiPaise: '1000', chequePaise: '0' },
  }
  const sales = Array.from({ length: 19 }, (_, i) => ({
    id: `sale-${i}`, kind: 'POSTED', date: i < 10 ? '2026-09-09' : '2026-11-07',
    reference: 'Bill', quantity: '100', returned: '40', netQuantity: '60',
    gross: '10000', commission: '1000', tds: '20', business: '9020', money: '0', balance: String(9020 * (i + 1)),
  }))
  const rows = [...sales, payment]
  await page.addInitScript(actor => {
    localStorage.setItem('orbis.central.customer.v1', JSON.stringify({ version: 1, customer: actor, accessToken: 'test.access', refreshToken: 'test.refresh', expiresAt: Date.now() + 3600000 }))
    localStorage.setItem('orbis-khata-ui-language-v1', 'bn')
    window.open = () => null // Exercise the actual browser download fallback.
  }, customer)
  await page.route('https://admin.example.test/**', route => route.fulfill({ headers, json: { version: 'orbis.customer.v1', customer } }))
  await page.route('https://data.example.test/**', async route => {
    if (await emptyStatementRelay(route)) return
    if (route.request().method() === 'OPTIONS') return route.fulfill({ headers, status: 204 })
    const { operation, input } = route.request().postDataJSON()
    expect(operation).toBe('party-sharing')
    if (input.action === 'list') return route.fulfill({ headers, json: { data: [link] } })
    expect(input).toEqual({ action: 'recent-statement', id: link.id })
    return route.fulfill({ headers, json: { data: {
      party: link.party, source: link.organization, sourceRole: 'Stockist', direction: 'pay',
      from: rows[0].date, to: '2026-12-16', opening: '0', balance: '167380', rows, total: 20, next: null,
    } } })
  })
  await page.goto('/')
  await page.getByRole('button', { name: /গ্রাহক ভিউ/ }).click()
  const card = page.getByRole('button', { name: /নমুনা মহাজন/ })
  await expect(card).toBeVisible()
  await expect(page.locator('.lottery-customer-management').getByText(customer.displayId, { exact: false })).not.toBeVisible()
  await expect(page.getByRole('button', { name: 'লিঙ্ক বন্ধ করুন' })).toHaveCount(0)
  const management = page.getByText('লিঙ্ক ও অন্যান্য অপশন', { exact: true })
  await management.click()
  await expect(page.getByRole('button', { name: 'লিঙ্ক বন্ধ করুন' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'ফিরুন', exact: true })).toBeVisible()
  await management.click()
  await expect(page.getByRole('button', { name: 'লিঙ্ক বন্ধ করুন' })).toHaveCount(0)
  await page.getByRole('button', { name: 'আমি পাঠিয়েছি' }).click()
  await expect(page.getByText(/যাচাইযোগ্য কপি/)).toBeVisible()
  await page.getByRole('button', { name: 'আমাকে পাঠানো' }).click()
  await page.screenshot({ path: test.info().outputPath('customer-home.png'), fullPage: true })
  await card.click()
  const table = page.getByRole('table', { name: 'লটারি স্টেটমেন্ট' })
  await expect(table.locator('tbody tr')).toHaveCount(20)
  expect(await page.evaluate(async () => (await document.fonts.load('700 14px "Noto Sans Bengali"', 'লটারি')).length)).toBeGreaterThan(0)
  await expect(page.locator('input[type=date]')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await expect(table.getByRole('columnheader').last()).toHaveText('ব্যালেন্স')
  const wide = (page.viewportSize()?.width ?? 0) >= 760
  await expect(table.getByRole('columnheader')).toHaveCount(wide ? 15 : 5)
  if (!wide) await expect(table.getByRole('columnheader').nth(1)).toHaveText('নেট বিল')
  await expect(table.getByRole('button', { name: '০৯/০৯/২৬' }).first()).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('customer-statement.png'), fullPage: true })
  const amountCell = table.locator('tbody tr').first().locator('td').last()
  await amountCell.scrollIntoViewIfNeeded()
  const box = await amountCell.boundingBox()
  if (!box) throw new Error('Visible amount cell required')
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  const dialog = page.getByRole('dialog', { name: 'লটারি স্টেটমেন্ট' })
  await expect(dialog.getByText('টিডিএস')).toBeVisible()
  await expect(dialog.getByText('₹০.২')).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('customer-details.png'), fullPage: true })
  await dialog.getByRole('button', { name: 'বন্ধ করুন' }).click()
  await expect(dialog).not.toBeVisible()
  await table.getByRole('button', { name: '১৫/১২/২৬' }).click()
  for (const method of ['Cash', 'Bank', 'PWD', 'UPI']) await expect(dialog.getByText(method, { exact: true })).toBeVisible()
  await expect(dialog.getByText('Cheque', { exact: true })).toHaveCount(0)
  await page.screenshot({ path: test.info().outputPath('customer-payment.png'), fullPage: true })
  await dialog.getByRole('button', { name: 'বন্ধ করুন' }).click()
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: 'PDF সংরক্ষণ করুন' }).click()
  const download = await pending
  const pdfPath = test.info().outputPath('customer-statement.pdf')
  await download.saveAs(pdfPath)
  const rawPdf = await readFile(pdfPath, 'latin1')
  expect(rawPdf).toMatch(/\/Type \/Pages[\s\S]+?\/Count 1\b/u)
  expect(rawPdf).toMatch(/\/MediaBox \[0 0 841\.\d+ 595\.\d+\]/u)
  expect(download.suggestedFilename()).toMatch(/\.pdf$/)
  await page.getByRole('button', { name: '‹ স্টেটমেন্ট তালিকা' }).click()
  await expect(card).toBeVisible()
})
