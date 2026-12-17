import { expect, test, type Page } from '@playwright/test'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'

// Local-only fallback for restricted browser hosts. CI always uses HTTP.
async function openPreview(page: Page) {
  if (process.env.KHATA_LEDGER_INLINE_FIXTURE !== '1') { await page.goto('/'); return }
  if (process.env.CI) throw Error('Inline fixture must not run in CI')
  const dir = 'dist-daily-ledger-preview/assets'
  const files = readdirSync(dir)
  const asset = (extension: string) => readFileSync(join(dir, files.find(file => file.startsWith('index-') && file.endsWith(extension))!), 'utf8')
  const css = asset('.css').replace(/url\(([^)]+)\)/g, (value, name: string) => {
    const file = name.replace(/^['"]|['"]$/g, '')
    if (!files.includes(file)) return value
    return `url(data:font/woff2;base64,${readFileSync(join(dir, file)).toString('base64')})`
  })
  await page.setContent(`<html lang="bn"><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head><body><div id="root"></div></body></html>`)
  // Synthetic about:blank is not a secure context. Provide only the missing
  // browser API for this local fixture, never for the deployed app or CI.
  await page.evaluate(() => {
    if (typeof crypto.randomUUID !== 'function') {
      Object.defineProperty(crypto, 'randomUUID', { value: () => {
        const bytes = crypto.getRandomValues(new Uint8Array(16))
        bytes[6] = (bytes[6] & 15) | 64
        bytes[8] = (bytes[8] & 63) | 128
        const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
        return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
      } })
    }
  })
  await page.addScriptTag({ content: asset('.js'), type: 'module' })
}

async function fits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true)
}
async function entry(page: Page, action: string, amount: string, note: string) {
  await page.getByRole('button', { name: action, exact: true }).click()
  const form = page.locator('.daily-form')
  await expect(form).toBeVisible()
  await fits(page)
  await form.locator('input[name=amount]').fill(amount)
  await form.locator('input[name=note]').fill(note)
  await form.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(form).toHaveCount(0)
}

test('synthetic ledger: exact balance and responsive navigation', async ({ page }, info) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await openPreview(page)
  await page.locator('.ledger-preview-preferences select').first().selectOption('en')
  const balance = page.locator('.daily-balance')
  await expect(balance).toHaveText('₹2,050.00')
  await expect(page.locator('.daily-home-budget')).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Add category', exact: true })).toHaveCount(0)
  await expect(page.locator('.daily-home-category-grid')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Simple Business Accounts', exact: true })).toHaveCount(0)
  await expect(page.locator('.dl-business-entry')).toHaveCount(0)
  if (process.env.KHATA_LEDGER_INLINE_FIXTURE !== '1') {
    const policy = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content')
    expect(policy).toContain("connect-src 'none'")
    const result = await page.evaluate(async () => {
      try { await fetch('./network-boundary-test'); return 'allowed' }
      catch { return 'blocked' }
    })
    expect(result).toBe('blocked')
  }
  await fits(page)
  await page.screenshot({ path: info.outputPath('home.png'), fullPage: true })
  await entry(page, 'Money received', '500', 'E2E income')
  await expect(balance).toHaveText('₹2,550.00')
  await entry(page, 'Money paid', '300', 'E2E expense')
  await expect(balance).toHaveText('₹2,250.00')
  await page.getByRole('button', { name: /All transactions/ }).click()
  await expect(page.getByText('E2E expense', { exact: true })).toBeVisible()
  const totals = page.locator('.daily-ledger-totals')
  await expect(totals.locator('div').filter({ has: page.getByText('Closing balance', { exact: true }) }).locator('dd')).toHaveText('₹2,250.00')
  await expect(totals.locator('div').filter({ has: page.getByText('Total expense', { exact: true }) }).locator('dd')).toHaveText('₹650.00')
  await fits(page)
  await page.screenshot({ path: info.outputPath('history.png'), fullPage: true })
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download transaction history' }).click(),
  ])
  expect(download.suggestedFilename()).toMatch(/\.xlsx$/)
  const file = await download.path()
  const contents = unzipSync(readFileSync(file))
  const cells = strFromU8(contents['xl/worksheets/sheet1.xml'])
  for (const expected of ['E2E income', 'E2E expense', '₹500.00', '₹300.00', 'Closing balance: ₹2,250.00']) {
    expect(cells).toContain(expected)
  }
  const search = page.getByRole('searchbox')
  await search.fill('E2E expense')
  const [filtered] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download transaction history' }).click(),
  ])
  const filteredCells = strFromU8(unzipSync(readFileSync(await filtered.path()))['xl/worksheets/sheet1.xml'])
  expect(filteredCells).toContain('Filtered row totals')
  expect(filteredCells).toContain('Debit: ₹300.00')
  expect(filteredCells).not.toContain('E2E income')
  await search.clear()
  const nav = page.locator('.daily-tab-bar')
  await expect(nav).toHaveCSS('position', 'sticky')
  // Exercise the long history at the bottom of the mobile viewport, not just its initial scroll position.
  if (info.project.name === 'mobile') await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await expect(nav.getByRole('button', { name: 'Budget', exact: true })).toBeInViewport()
  for (const name of ['Budget', 'Bills', 'People', 'Reports', 'Home']) {
    const tab = nav.getByRole('button', { name, exact: true })
    await tab.click({ trial: true })
    await tab.click()
    if (name === 'Budget') {
      await expect(page.locator('.daily-budget-dashboard')).toHaveCount(1)
      await expect(page.getByRole('button', { name: 'Add category', exact: true })).toHaveCount(1)
      const food = page.locator('.daily-budget-list').getByRole('button', { name: 'Food', exact: true })
      // Updating a plan twice must replace its displayed limit, not sum the revisions.
      for (const plan of ['500', '750']) {
        await expect(food).toHaveCount(1)
        await food.click()
        await page.getByRole('button', { name: 'Set budget · Food' }).click()
        const form = page.locator('.daily-form')
        await form.locator('input[name=amount]').fill(plan)
        await form.getByRole('button', { name: 'Save', exact: true }).click()
        await expect(form).toHaveCount(0)
        await expect(food).toContainText(`₹350.00 / ₹${plan}.00`)
        const details = page.getByRole('dialog', { name: 'Food' })
        // Saving returns to the category list. Verify that the saved limit survives reopening.
        await expect(details).not.toBeVisible()
        await food.click()
        await expect(details).toBeVisible()
        await details.getByRole('button', { name: 'Cancel', exact: true }).click()
        await expect(details).not.toBeVisible()
      }
    }
    if (name === 'Reports') {
      const overview = page.getByRole('region', { name: 'All accounts overview' })
      await expect(overview.getByRole('heading', { name: 'Budget', exact: true })).toBeVisible()
      await expect(overview.getByRole('heading', { name: 'Debts & Dues', exact: true })).toBeVisible()
      await expect(overview.getByRole('heading', { name: 'Simple Business Accounts', exact: true })).toBeVisible()
    }
    await expect(nav.getByRole('button', { name, exact: true })).toHaveAttribute('aria-current', 'page')
    await fits(page)
    await page.screenshot({ path: info.outputPath(`${name.toLowerCase()}-screen.png`), fullPage: true })
  }
  await expect(balance).toHaveText('₹2,250.00')
  await entry(page, 'Transfer between my accounts', '200', 'E2E transfer')
  await expect(balance).toHaveText('₹2,250.00')
  await page.getByRole('button', { name: /All transactions/ }).click()
  const expense = page.getByRole('row', { name: /E2E expense/ })
  await expense.getByRole('button', { name: 'Reverse entry' }).click()
  const confirmation = page.getByRole('dialog', { name: 'Cancel this transaction?' })
  await expect(confirmation).toContainText('E2E expense')
  await confirmation.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(expense).toBeVisible()
  await expense.getByRole('button', { name: 'Reverse entry' }).click()
  await confirmation.getByRole('button', { name: 'Confirm Delete', exact: true }).click()
  await expect(confirmation).toHaveCount(0)
  await expect(expense).toHaveCount(0)
  await expect(totals.locator('div').filter({ has: page.getByText('Closing balance', { exact: true }) }).locator('dd')).toHaveText('₹2,550.00')
  await expect(totals.locator('div').filter({ has: page.getByText('Total expense', { exact: true }) }).locator('dd')).toHaveText('₹350.00')
  await page.getByRole('checkbox', { name: 'Only cancellations and corrections' }).check()
  await expect(expense).toBeVisible()
  await page.screenshot({ path: info.outputPath('cancellation-audit.png'), fullPage: true })
  await nav.getByRole('button', { name: 'Home', exact: true }).click()
  await expect(balance).toHaveText('₹2,550.00')
  await fits(page)
  expect(errors).toEqual([])
})

test('party statement: linked edit, large amount and confirmed deletion', async ({ page }) => {
  await openPreview(page)
  await page.locator('.ledger-preview-preferences select').first().selectOption('en')
  await page.getByRole('button', { name: /All transactions/ }).click()
  await page.getByRole('button', { name: 'Sample A', exact: true }).first().click()
  const lent = page.getByRole('row', { name: /Lent/ })
  await lent.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(lent).toContainText('₹150.00')
  await lent.getByRole('button', { name: 'Edit', exact: true }).click()
  await page.getByLabel('Amount', { exact: true }).fill('259140')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(lent).toContainText('₹2,59,140.00')
  await page.getByRole('navigation').getByRole('button', { name: 'People', exact: true }).click()
  const summary = page.locator('.daily-people-summary strong').filter({ hasText: '₹2,59,140.00' })
  await expect(summary).toBeVisible()
  expect(await summary.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true)
  await fits(page)
  await page.getByRole('button', { name: /Sample A/ }).click()
  await lent.getByRole('button', { name: 'Delete', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Cancel this transaction?' })
  await expect(dialog.getByText(/Sample A.*₹2,59,140.00/)).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(lent).toBeVisible()
  await lent.getByRole('button', { name: 'Delete', exact: true }).click()
  await dialog.getByRole('button', { name: 'Confirm Delete', exact: true }).click()
  await expect(lent).toHaveCount(0)
  await fits(page)
})

test('persistent navigation remains usable when the mobile viewport resizes', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobile', 'mobile keyboard and landscape viewport simulation')
  await openPreview(page)
  await page.locator('.ledger-preview-preferences select').first().selectOption('en')
  await page.getByRole('button', { name: /All transactions/ }).click()
  const search = page.getByRole('searchbox')
  await search.fill('no such transaction')
  await page.setViewportSize({ width: 393, height: 520 })
  await fits(page)
  const nav = page.getByRole('navigation')
  await expect(nav.getByRole('button', { name: 'People' })).toBeInViewport()
  await nav.getByRole('button', { name: 'People' }).click()
  await page.setViewportSize({ width: 760, height: 393 })
  await fits(page)
  await nav.getByRole('button', { name: 'Bills' }).click()
  await expect(nav.getByRole('button', { name: 'Bills' })).toHaveAttribute('aria-current', 'page')
})

test('History opens simple Edit without a write and budget exports the calculated month', async ({ page }) => {
  await openPreview(page)
  await page.locator('.ledger-preview-preferences select').first().selectOption('en')
  await entry(page, 'Money paid', '125', 'Atomic receipt fixture')
  await page.getByRole('button', { name: /All transactions/ }).click()
  const transaction = page.getByRole('row').filter({ hasText: 'Atomic receipt fixture' })
  await transaction.getByRole('button', { name: 'Edit', exact: true }).click()
  const form = page.locator('.daily-form')
  await expect(form.locator('input[name=amount]')).toHaveValue('125.00')
  await form.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(transaction).toContainText('₹125.00')
  await transaction.getByRole('button', { name: 'Edit', exact: true }).click()
  await form.locator('input[name=amount]').fill('225')
  await form.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(transaction).toContainText('₹225.00')
  await expect(transaction).toHaveCount(1)

  await page.getByRole('navigation').getByRole('button', { name: 'Budget' }).click()
  const budget = page.locator('.daily-budget-dashboard')
  const downloadEvent = page.waitForEvent('download')
  await budget.getByRole('button', { name: 'Download statement' }).click()
  const download = await downloadEvent
  const cells = strFromU8(unzipSync(readFileSync(await download.path()))['xl/worksheets/sheet1.xml'])
  expect(cells).toContain('₹575.00')
  expect(cells).not.toContain('Atomic receipt fixture')
  await page.evaluate(() => Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => false }))
  const pdfEvent = page.waitForEvent('download')
  await budget.getByRole('button', { name: 'Share statement' }).click()
  const pdf = await pdfEvent
  expect(pdf.suggestedFilename()).toMatch(/\.pdf$/i)
  const bytes = readFileSync(await pdf.path())
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-')
  expect(bytes.length).toBeGreaterThan(1024)
  await fits(page)
})

test('selected History print excludes unrelated rows and preserves totals', async ({ page }) => {
  await openPreview(page)
  await page.locator('.ledger-preview-preferences select').first().selectOption('en')
  await entry(page, 'Money received', '275', 'Print only this')
  await entry(page, 'Money paid', '25', 'Excluded from print')
  await page.getByRole('button', { name: /All transactions/ }).click()
  await page.getByRole('searchbox').fill('Print only this')
  await page.evaluate(() => {
    const original = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow')!.get!
    Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', {
      configurable: true,
      get() {
        const frame = original.call(this) as Window | null
        if (frame) frame.print = () => {
          document.body.dataset.printProof = frame.document.body.textContent ?? ''
        }
        return frame
      },
    })
  })
  const print = page.getByRole('button', { name: 'Print ledger' })
  for (let attempt = 0; attempt < 2; attempt++) {
    await page.locator('body').evaluate(body => { delete body.dataset.printProof })
    await print.click()
    await expect.poll(() => page.locator('body').getAttribute('data-print-proof')).toContain('Print only this')
    const printed = await page.locator('body').getAttribute('data-print-proof')
    expect(printed).not.toContain('Excluded from print')
    expect(printed).toContain('₹275.00')
    expect(printed).toContain('₹2,300.00')
    await expect(page.locator('iframe')).toHaveCount(0)
    await expect(print).toBeEnabled()
  }
  const downloadEvent = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download transaction history' }).click()
  const download = await downloadEvent
  const sheet = strFromU8(unzipSync(readFileSync(await download.path()))['xl/worksheets/sheet1.xml'])
  expect(sheet).toContain('Print only this')
  expect(sheet).not.toContain('Excluded from print')
  expect(sheet).toContain('₹275.00')
  expect(sheet).toContain('₹2,300.00')
})

test('Daily Ledger navigation fits all locales and both theme settings', async ({ page }) => {
  await openPreview(page)
  const preferences = page.locator('.ledger-preview-preferences select')
  const navigation = page.getByRole('navigation')
  for (const language of ['bn', 'hi', 'en']) {
    await preferences.first().selectOption(language)
    for (const theme of ['light', 'dark']) {
      await preferences.nth(1).selectOption(theme)
      for (const button of await navigation.getByRole('button').all()) {
        await button.click()
        await expect(button).toHaveAttribute('aria-current', 'page')
        await fits(page)
      }
    }
  }
})

test('History date boundaries and empty periods preserve the correct opening balance', async ({ page }) => {
  await openPreview(page)
  await page.locator('.ledger-preview-preferences select').first().selectOption('en')
  await page.getByRole('button', { name: 'Money received', exact: true }).click()
  const form = page.locator('.daily-form')
  await form.locator('input[name=amount]').fill('12.34')
  await form.locator('input[name=note]').fill('Year boundary receipt')
  await form.locator('input[name=date]').fill('2025-12-31')
  await form.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(form).toHaveCount(0)
  await page.getByRole('button', { name: /All transactions/ }).click()
  const filters = page.locator('.daily-ledger-filters input[type=date]')
  await filters.first().fill('2025-12-31')
  await filters.nth(1).fill('2025-12-31')
  const row = page.getByRole('row', { name: /Year boundary receipt/ })
  await expect(row).toContainText('₹12.34')
  await expect(page.getByRole('button', { name: 'Download transaction history' })).toBeEnabled()
  await filters.nth(1).fill('2026-01-01')
  await filters.first().fill('2026-01-01')
  await expect(row).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Download transaction history' })).toBeDisabled()
  const opening = page.locator('.daily-ledger-totals').locator('div').filter({ has: page.getByText('Opening balance', { exact: true }) }).locator('dd')
  await expect(opening).toHaveText('₹12.34')
})

test('household bill rejects excess payment and reconciles cancel, partial and exact settlement', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-12T12:00:00Z'))
  await openPreview(page)
  await page.locator('.ledger-preview-preferences select').first().selectOption('en')
  const nav = page.getByRole('navigation', { name: 'Daily Ledger navigation' })
  const form = page.locator('.daily-form')
  const outstanding = (status: string, amount: string) =>
    page.getByText(`${status} · Outstanding · ${amount}`, { exact: true })
  await nav.getByRole('button', { name: 'Bills', exact: true }).click()
  const billSummary = page.locator('.daily-bills-summary')
  await expect(billSummary.locator('summary')).toContainText('₹850.00')
  await expect(billSummary.getByText(/Outstanding/)).toBeHidden()
  await billSummary.locator('summary').click()
  await expect(billSummary.getByText('Paid · ₹0.00 · Outstanding · ₹850.00', { exact: true })).toBeVisible()
  await billSummary.locator('summary').click()
  await expect(billSummary.getByText(/Outstanding/)).toBeHidden()
  for (const name of ['Record bill', 'Set up monthly bill']) {
    await page.getByRole('button', { name, exact: true }).click()
    await expect(form.getByLabel('Amount', { exact: true })).toBeVisible()
    await form.getByLabel('Amount', { exact: true }).fill('111.11')
    await form.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(form).toHaveCount(0)
    await expect(billSummary.locator('summary')).toContainText('₹850.00')
  }
  const month = page.getByLabel('Bill month')
  await month.fill('2026-10')
  await page.getByRole('button', { name: 'Electricity', exact: true }).click()
  await expect(page.getByText('No bills for this month.', { exact: true })).toBeVisible()
  await month.fill('2026-11')
  const pay = page.getByRole('button', { name: 'Pay bill', exact: true })
  await expect(outstanding('Unpaid', '₹850.00')).toBeVisible()
  await pay.click()
  await form.getByLabel('Amount', { exact: true }).fill('850.01')
  await form.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(form.getByRole('alert')).toHaveText('Check the date and outstanding amount. Advance and excess payments are unavailable.')
  await form.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(outstanding('Unpaid', '₹850.00')).toBeVisible()
  await pay.click()
  await form.getByLabel('Amount', { exact: true }).fill('125.50')
  await form.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(form).toHaveCount(0)
  await expect(outstanding('Partially paid', '₹724.50')).toBeVisible()
  await expect(page.getByRole('progressbar', { name: 'Electricity · Paid', exact: true })).toHaveAttribute('value', '12550')
  await page.getByRole('button', { name: 'All bill categories', exact: true }).click()
  await expect(page.getByRole('button', { name: 'All bill categories', exact: true })).toHaveCount(0)
  await expect(month).toHaveValue('2026-11')
  await page.getByRole('button', { name: 'Electricity', exact: true }).click()
  await expect(outstanding('Partially paid', '₹724.50')).toBeVisible()
  await expect(page.getByRole('progressbar', { name: 'Electricity · Paid', exact: true })).toHaveAttribute('value', '12550')
  await pay.click()
  await form.getByLabel('Amount', { exact: true }).fill('724.50')
  await form.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(form).toHaveCount(0)
  await expect(outstanding('Paid', '₹0.00')).toBeVisible()
  await expect(pay).toHaveCount(0)
  const history = page.locator('.daily-household-record').filter({ has: page.getByRole('heading', { name: 'Electricity · ₹850.00', exact: true }) })
  const from = history.getByLabel('From date', { exact: true })
  const through = history.getByLabel('Through date', { exact: true })
  const exportCsv = history.getByRole('button', { name: 'Download settlement CSV', exact: true })
  const recorded = history.locator('ul.daily-history > li')
  await expect(recorded).toHaveCount(2)
  await through.fill('2026-11-11')
  await expect(recorded).toHaveCount(0)
  await expect(exportCsv).toBeDisabled()
  await through.fill('2026-11-12')
  await from.fill('2026-11-12')
  await expect(recorded).toHaveCount(2)
  await through.fill('2026-11-13')
  await from.fill('2026-11-13')
  await expect(recorded).toHaveCount(0)
  await expect(exportCsv).toBeDisabled()
  await from.fill('2026-11-12')
  await through.fill('2026-11-12')
  await expect(recorded).toHaveCount(2)
  const csvEvent = page.waitForEvent('download')
  await exportCsv.click()
  const file = await csvEvent
  expect(file.suggestedFilename()).toBe('daily-ledger-settlements.csv')
  const lines = readFileSync(await file.path(), 'utf8').trim().split(/\r?\n/)
  expect(lines).toHaveLength(3)
  expect(lines[0]).toContain('amount_paise')
  expect(lines.slice(1).map(line => line.split(',')[2]).sort()).toEqual(['"12550"', '"72450"'])
  expect(lines.slice(1).every(line => line.startsWith('"2026-11-12","billPay"') &&
    line.includes('"00000000-0000-4000-8000-000000000006"'))).toBe(true)
  await expect(outstanding('Paid', '₹0.00')).toBeVisible()

  await nav.getByRole('button', { name: 'Home', exact: true }).click()
  await expect(page.locator('.daily-balance')).toHaveText('₹1,200.00')
  await fits(page)
})
