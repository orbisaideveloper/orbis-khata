import { readFileSync } from 'node:fs'
import { strFromU8, unzipSync } from 'fflate'
import { expect, test, type Dialog, type Page } from '@playwright/test'
import { defaultSettings } from '../src/accounting/workspace-contract'
import { emptyStatementRelay } from './statement-relay-fixture'

function confirmNext(page: Page, choices: boolean[]) {
  const seen: string[] = []
  const handle = async (dialog: Dialog) => {
    const choice = choices[seen.length]
    seen.push(dialog.message())
    await (choice ? dialog.accept() : dialog.dismiss())
  }
  page.on('dialog', handle)
  return () => { page.off('dialog', handle); return seen }
}

test('posted Khata payment corrections and reversals require both confirmations and cannot close during save', async ({ page }) => {
  const customer = { orbisIdentityId: '11111111-1111-7111-8111-111111111111', displayId: 'ORB-U-23456789' }
  const company = '22222222-2222-4222-8222-222222222222'
  const party = '33333333-3333-4333-8333-333333333333'
  const editId = '44444444-4444-4444-8444-444444444444'
  const removeId = '55555555-5555-4555-8555-555555555555'
  const parties = [{ id: party, name: 'Correction fixture supplier', kind: 'both', receivable: '0', payable: '17500' }]
  const first = { id: editId, party_id: party, party_name: parties[0].name, effective_date: '2026-11-25',
    kind: 'payment', amount_minor: '10000', reference: 'P-EDIT', debit_account: 'payable', credit_account: 'cash',
    reversed: false, note: 'Original transfer' }
  const entries = [first, { ...first, id: removeId, reference: 'P-REMOVE', effective_date: '2026-11-27', amount_minor: '7500' }]
  const changes: Record<string, unknown>[] = []
  const reportReads: Record<string, unknown>[] = []
  const allowEditResponse = Promise.withResolvers<void>()
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS',
    'access-control-allow-headers': 'content-type,authorization' }
  await page.clock.setFixedTime(new Date('2026-11-30T10:00:00Z'))
  await page.addInitScript(owner => {
    localStorage.setItem('orbis.central.customer.v1', JSON.stringify({ version: 1, customer: owner, accessToken: 'test.access', refreshToken: 'test.refresh', expiresAt: Date.now() + 3600000 }))
    localStorage.setItem('orbis-khata-ui-language-v1', 'en')
    window.open = () => null
    document.addEventListener('DOMContentLoaded', () => {
      const watch = new MutationObserver(() => {
        const generated = [...document.body.querySelectorAll<HTMLDivElement>('div[style]')].find(el =>
          el.parentElement === document.body && el.style.left === '-10000px' && el.querySelector('table'))
        if (generated) Reflect.set(window, '__scopedLedgerPdfText', generated.textContent)
      })
      watch.observe(document.body, { childList: true, subtree: true })
    })
  }, customer)
  await page.route('https://admin.example.test/**', route => route.fulfill({ headers, json: { version: 'orbis.customer.v1', customer } }))
  await page.route('https://data.example.test/**', async route => {
    if (await emptyStatementRelay(route)) return
    if (route.request().method() === 'OPTIONS') return route.fulfill({ headers, status: 204 })
    const { operation, input } = route.request().postDataJSON()
    if (operation === 'workspace' && input.action === 'correct') {
      const original = entries.find(row => row.id === input.target && !row.reversed)
      expect(original).toBeDefined()
      expect(input).toMatchObject({ company, type: 'voucher' })
      changes.push(input)
      if (input.replacement) {
        expect(input).toMatchObject({ target: editId, replacement: { company, action: 'payment', party,
          kind: 'payment', date: '2026-11-26', amount: '8250', account: 'bank', reference: 'P-CORRECTED', note: 'Reviewed transfer' } })
        expect(input.replacement.id).not.toBe(editId)
        await allowEditResponse.promise
        entries.push({ ...original!, id: input.replacement.id, reference: input.replacement.reference,
          effective_date: input.replacement.date, amount_minor: input.replacement.amount,
          credit_account: input.replacement.account, note: input.replacement.note })
      } else {
        expect(input).toMatchObject({ target: removeId, reason: 'Deleted by owner', replacement: null })
      }
      original!.reversed = true
      return route.fulfill({ headers, json: { data: { id: input.id } } })
    }
    if (operation === 'report') reportReads.push(input)
    const scopedEntries = operation === 'report' ? entries.filter(row =>
      (!input.party || row.party_id === input.party) && (!input.to || row.effective_date <= input.to)) : entries
    const readData: Record<string, unknown> = {
      companies: [{ id: company, name: 'Correction fixture' }], masters: { parties, items: [] },
      report: { balances: {}, ledger_balances: {}, parties, entries: scopedEntries, count: scopedEntries.length, as_of: '2026-11-30' },
      'expense-report': { balances: {}, categories: [], bills: [], entries: [], count: 0 },
      'inventory-report': { items: [], warehouses: [], stocks: [], documents: [], count: 0 }, 'retired-companies': [],
    }
    const saved = entries.find(row => row.id === input.id)
    const detail = { voucher: saved, bill: null, payments: [], company_name: 'Correction fixture', account: saved?.credit_account }
    const data = operation === 'workspace' ? (input.action === 'detail' ? detail : defaultSettings()) : readData[operation]
    expect(data, 'Unexpected fixture operation: ' + operation).toBeDefined()
    await route.fulfill({ headers, json: { data } })
  })
  await page.goto('http://127.0.0.1:4188/')
  await page.getByRole('button', { name: /Khata Boi.*Open/ }).click()
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Ledger', exact: true }).click()
  const entriesPage = page.getByRole('region', { name: 'Ledger', exact: true })
  await entriesPage.getByRole('button', { name: /Correction fixture supplier/ }).click()
  const ledgerSettings = entriesPage.getByText('Ledger settings', { exact: true })
  await ledgerSettings.click()
  const description = entriesPage.getByRole('checkbox', { name: 'Description', exact: true })
  await expect(entriesPage.getByText('Original transfer', { exact: true })).not.toHaveCount(0)
  await description.uncheck()
  await expect(entriesPage.getByText('Original transfer', { exact: true })).toHaveCount(0)
  await description.check()
  expect(changes).toHaveLength(0)
  const dialog = page.getByRole('dialog', { name: 'Entry details' })
  await entriesPage.getByRole('button', { name: 'P-EDIT', exact: true }).click()
  await expect(dialog).toContainText('₹100.00')
  const savedParty = dialog.getByRole('button', { name: 'Correction fixture supplier', exact: true })
  await savedParty.click()
  const scoped = dialog.getByRole('region', { name: 'Ledger', exact: true })
  await expect(scoped.getByRole('button', { name: 'P-EDIT', exact: true })).toBeVisible()
  expect(reportReads).toContainEqual({ company, party, from: '0001-01-01', to: '2026-11-25', offset: 0 })
  await expect(scoped.getByRole('button', { name: 'P-REMOVE', exact: true })).toHaveCount(0)
  const xlsxEvent = page.waitForEvent('download')
  await scoped.getByRole('button', { name: 'Excel', exact: true }).click()
  const xlsx = await xlsxEvent
  expect(xlsx.suggestedFilename()).toBe('Correction-fixture-supplier.xlsx')
  const xml = strFromU8(unzipSync(readFileSync((await xlsx.path())!))['xl/worksheets/sheet1.xml'])
  expect(xml).toContain('P-EDIT')
  expect(xml).toContain('₹100.00')
  expect(xml).not.toContain('P-REMOVE')
  const pdfEvent = page.waitForEvent('download')
  await scoped.getByRole('button', { name: 'PDF', exact: true }).click()
  const pdf = await pdfEvent
  expect(pdf.suggestedFilename()).toBe('Correction-fixture-supplier-ledger.pdf')
  expect(readFileSync((await pdf.path())!).subarray(0, 5).toString()).toBe('%PDF-')
  const pdfSource = await page.evaluate(() => String(Reflect.get(window, '__scopedLedgerPdfText')))
  expect(pdfSource).toContain('P-EDIT')
  expect(pdfSource).toContain('₹100.00')
  expect(pdfSource).not.toContain('P-REMOVE')
  await scoped.getByRole('button', { name: 'Back to list', exact: true }).click()
  await expect(scoped).toHaveCount(0)
  await expect(savedParty).toBeVisible()
  expect(changes).toHaveLength(0)
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await entriesPage.getByRole('button', { name: 'Edit: P-EDIT', exact: true }).click()
  await dialog.getByLabel('Date', { exact: true }).fill('2026-11-26')
  await dialog.getByLabel('Bill number', { exact: true }).fill('P-CORRECTED')
  await dialog.getByLabel('Amount', { exact: true }).fill('82.50')
  await dialog.getByRole('combobox', { name: 'Account', exact: true }).selectOption('bank')
  await dialog.getByLabel('Description', { exact: true }).fill('Reviewed transfer')
  const save = dialog.getByRole('button', { name: 'Review & save changes', exact: true })
  const cancelledEdit = confirmNext(page, [true, false])
  await save.click()
  expect(cancelledEdit()).toHaveLength(2)
  expect(changes).toHaveLength(0)
  const acceptedEdit = confirmNext(page, [true, true])
  try {
    await save.click()
    expect(acceptedEdit()).toHaveLength(2)
    await expect.poll(() => changes.length).toBe(1)
    await expect(save).toBeDisabled()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeVisible({ timeout: 2000 })
    await page.evaluate(() => document.dispatchEvent(new Event('khata-back', { bubbles: true, cancelable: true })))
    await expect(dialog).toBeVisible({ timeout: 2000 })
    expect(changes).toHaveLength(1)
  } finally {
    allowEditResponse.resolve()
  }
  await expect(dialog).toHaveCount(0)
  await expect(entriesPage.getByRole('button', { name: 'P-CORRECTED', exact: true })).toBeVisible()
  await entriesPage.getByRole('button', { name: 'Delete: P-REMOVE', exact: true }).click()
  const remove = dialog.getByRole('button', { name: 'Delete', exact: true })
  const cancelledDelete = confirmNext(page, [true, false])
  await remove.click()
  expect(cancelledDelete()).toHaveLength(2)
  expect(changes).toHaveLength(1)
  const acceptedDelete = confirmNext(page, [true, true])
  await remove.click()
  expect(acceptedDelete()).toHaveLength(2)
  await expect(dialog).toHaveCount(0)
  const history = entriesPage.getByText('Correction history', { exact: true })
  await history.click()
  await expect(history.locator('..')).toContainText('P-REMOVE')
  await expect(history.locator('..')).toContainText('P-EDIT')
  await expect(entriesPage.getByRole('button', { name: 'Delete: P-REMOVE', exact: true })).toHaveCount(0)
  expect(changes).toHaveLength(2)
})
