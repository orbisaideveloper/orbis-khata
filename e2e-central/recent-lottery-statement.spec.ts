import { readFile } from 'node:fs/promises'
import { test, expect } from '@playwright/test'
import { emptyStatementRelay, expectCompactStatementFits } from './statement-relay-fixture'

test('Lottery Customer view opens a 20-activity detail statement and exports landscape PDF', async ({ page }) => {
  const customer = { orbisIdentityId: '11111111-1111-7111-8111-111111111111', displayId: 'ORB-U-23456789' }
  const link = { id: 'share-fixture', recentStatement: true, organizationId: 'org-1', partyId: 'seller-1', organization: 'নমুনা মহাজন', party: 'নমুনা সেলার', partyType: 'SELLER', recipient: customer.displayId, status: 'accepted', outgoing: false }
  let links: object[] = []
  const pendingLink = { ...link, id: 'pending-fixture', organization: 'অপেক্ষার মহাজন', status: 'pending' }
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
  await page.route('https://admin.example.test/**', route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ headers, status: 204 })
    if (new URL(route.request().url()).pathname.endsWith('/logout')) {
      expect(route.request().headers().authorization).toBe('Bearer test.access')
      return route.fulfill({ headers, json: { signedOut: true } })
    }
    return route.fulfill({ headers, json: { version: 'orbis.customer.v1', customer } })
  })
  await page.route('https://data.example.test/**', async route => {
    if (await emptyStatementRelay(route)) return
    if (route.request().method() === 'OPTIONS') return route.fulfill({ headers, status: 204 })
    if (route.request().method() === 'GET' || new URL(route.request().url()).pathname === '/orbis-lottery-ticket/document')
      return route.fulfill({ headers, status: 404, json: { unavailable: true } }) // No live result feed in this navigation fixture.
    const { operation, input } = route.request().postDataJSON()
    if (operation === 'lottery') {
      expect(input.method).toBe('listOrganizations')
      return route.fulfill({ headers, json: { data: [] } })
    }
    if (operation === 'companies' || operation === 'retired-companies') return route.fulfill({ headers, json: { data: [] } })
    expect(operation).toBe('party-sharing')
    if (input.action === 'list') return route.fulfill({ headers, json: { data: links } })
    expect(input).toEqual({ action: 'recent-statement', id: link.id })
    return route.fulfill({ headers, json: { data: {
      party: link.party, source: link.organization, sourceRole: 'Stockist', direction: 'pay',
      from: rows[0].date, to: '2026-12-16', opening: '0', balance: '167380', rows, total: 20, next: null,
    } } })
  })
  await page.goto('/')
  await page.getByRole('button', { name: /গ্রাহক ভিউ/ }).click()
  const home = page.locator('.lottery-customer-shell')
  await expect(home).toHaveCSS('display', 'flex')
  await expect(home).toHaveCSS('flex-direction', 'column')
  await expect(home).toHaveCSS('box-sizing', 'border-box')
  await expect(home).toHaveCSS('padding-block', '0px')
  const management = home.locator('.lottery-customer-management > summary')
  const header = home.locator('header.lottery-customer-chrome')
  const bar = home.getByRole('navigation', { name: 'গ্রাহক ভিউ নেভিগেশন' })
  const launchCustomer = page.locator('[data-workspace-card="customer"] button.module')
  await expect(header).toHaveCSS('background-image', /r3-header(?:-[\w-]+)?\.png/u)
  await expect(bar).toHaveCSS('background-image', /r3-footer(?:-[\w-]+)?\.png/u)
  const menu = header.getByRole('button', { name: 'মেনু খুলুন', exact: true })
  const back = header.getByRole('button', { name: 'ফিরুন', exact: true })
  await expect(menu).toBeVisible()
  await expect(back).toBeVisible()
  expect((await menu.boundingBox())!.x).toBeLessThan((await back.boundingBox())!.x)
  const originalSize = page.viewportSize()!
  if (originalSize.width < 600) await page.setViewportSize({ width:320, height:originalSize.height })
  await expect(bar.getByRole('button')).toHaveText(['হোম','খাতাবই','লটারি','লটারি রেজাল্ট'])
  await expect(bar.locator('.module-picker')).toHaveCount(0)
  await page.setViewportSize(originalSize)
  await menu.click()
  const r3Menu = page.getByRole('dialog', {name:'মেনু',exact:true})
  await expect(r3Menu).toBeVisible()
  await expect(r3Menu).toHaveCSS('background-color','rgb(255, 255, 255)')
  await expect(r3Menu.locator('.dl-r3-menurow').first()).toHaveCSS('border-bottom-width','1px')
  await expect(r3Menu.locator('.dl-r3-menurow').first()).toHaveCSS('border-radius','0px')
  await expect(r3Menu.locator('.dl-r3-menurow').first()).toHaveCSS('color','rgb(26, 39, 68)')
  await expect(r3Menu).toHaveCSS('font-family', /Noto Sans Bengali/)
  const modalBox=(await r3Menu.boundingBox())!
  expect(Math.abs(modalBox.x + modalBox.width / 2 - originalSize.width / 2)).toBeLessThanOrEqual(2)
  await page.screenshot({ path: test.info().outputPath('customer-r3-menu.png') })
  await r3Menu.getByRole('button',{name:'সেটিংস',exact:true}).click()
  const settings=page.getByRole('dialog',{name:'সেটিংস',exact:true})
  await expect(settings.getByRole('button',{name:'প্রোফাইল',exact:true})).toBeVisible()
  await expect(settings.getByText(/ভার্সন: Web/)).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('customer-r3-settings.png') })
  await page.keyboard.press('Escape')
  await expect(menu).toBeFocused()
  await expect(settings).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await expect(home.getByText('এখনও কোনো স্টেটমেন্ট নেই।', { exact: true })).toBeVisible()
  await expect(home.locator('.customer-intro')).toHaveCount(0)
  await expect(home.locator('.lottery-customer-management')).not.toHaveAttribute('open', '')
  await page.screenshot({ path: test.info().outputPath('customer-empty.png'), fullPage: true })
  links = [pendingLink]
  await management.click()
  await home.getByRole('button', { name: 'আবার দেখুন', exact: true }).click()
  await expect(home.getByRole('heading', { name: 'অপেক্ষায় থাকা আমন্ত্রণ' })).toBeVisible()
  await expect(home.getByRole('button', { name: 'গ্রহণ করুন' })).toBeVisible()
  await expect(home.getByRole('button', { name: 'বাদ দিন' })).toBeVisible()
  await management.click()
  await page.screenshot({ path: test.info().outputPath('customer-pending.png'), fullPage: true })
  links = [link,pendingLink]
  await management.click()
  await home.getByRole('button', { name: 'আবার দেখুন', exact: true }).click()
  await expect(home.getByRole('heading', { name: 'অপেক্ষায় থাকা আমন্ত্রণ' })).toBeVisible()
  await expect(home.getByRole('button', { name: 'আমাকে পাঠানো' })).toBeVisible()
  await management.click()
  await expect(home.locator('.customer-intro')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  const card = page.getByRole('button', { name: /নমুনা মহাজন/ })
  await expect(card).toBeVisible()
  await expect(page.locator('.lottery-customer-management').getByText(customer.displayId, { exact: false })).not.toBeVisible()
  await expect(page.getByRole('button', { name: 'লিঙ্ক বন্ধ করুন' })).toHaveCount(0)
  await management.click()
  await expect(page.getByRole('button', { name: 'লিঙ্ক বন্ধ করুন' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'ফিরুন', exact: true })).toBeVisible()
  await management.click()
  await expect(page.getByRole('button', { name: 'লিঙ্ক বন্ধ করুন' })).toHaveCount(0)
  await page.getByRole('button', { name: 'আমি পাঠিয়েছি' }).click()
  await expect(home.getByRole('button', { name: 'আমি পাঠিয়েছি' })).toHaveAttribute('aria-pressed', 'true')
  await expect(home.getByText('পাঠানো লটারির হিসাব নেই।', { exact: true })).toBeVisible()
  await expect(card).toHaveCount(0)
  await page.getByRole('button', { name: 'আমাকে পাঠানো' }).click()
  const invite = home.locator('.lottery-customer-invitations')
  if (originalSize.width >= 760) {
    for (const width of [820, originalSize.width]) {
      await page.setViewportSize({ width, height: originalSize.height })
      const homeBox = (await home.locator('.lottery-customer-home').boundingBox())!
      const cardBox = (await card.boundingBox())!
      const inviteBox = (await invite.boundingBox())!
      const titleBox = (await home.getByRole('heading', { name:'স্টেটমেন্ট',exact:true }).boundingBox())!
      const tabsBox = (await home.locator('.lottery-customer-switch').boundingBox())!
      expect(homeBox.width).toBeGreaterThan(width * 0.88)
      expect(cardBox.width).toBeGreaterThan(homeBox.width / 2)
      expect(cardBox.x + cardBox.width).toBeLessThan(inviteBox.x)
      expect(Math.abs(cardBox.y - inviteBox.y)).toBeLessThanOrEqual(2)
      expect(inviteBox.x + inviteBox.width).toBeLessThan(homeBox.x + homeBox.width)
      expect(titleBox.x + titleBox.width).toBeLessThan(tabsBox.x)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      if (width === 820) await page.screenshot({ path: test.info().outputPath('customer-home-tablet.png'), fullPage: true })
    }
  } else {
    const cardBox = (await card.boundingBox())!
    const inviteBox = (await invite.boundingBox())!
    expect(cardBox.y + cardBox.height).toBeLessThan(inviteBox.y)
    expect(Math.abs(cardBox.x - inviteBox.x)).toBeLessThanOrEqual(2)
  }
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
  if (wide) {
    const bounds=(await home.locator('.lottery-customer-recent').boundingBox())!
    expect(bounds.width).toBeGreaterThan(originalSize.width * 0.88)
    await page.setViewportSize({ width:820, height:980 })
    await expect(table.getByRole('columnheader')).toHaveCount(15)
    const tablet=(await home.locator('.lottery-customer-recent').boundingBox())!
    expect(tablet.width).toBeGreaterThan(740)
    expect(await home.locator(".lottery-customer-scroll").evaluate(e=>e.scrollWidth <= e.clientWidth+1)).toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.screenshot({ path: test.info().outputPath('customer-statement-tablet.png'), fullPage: true })
    await page.setViewportSize(originalSize)
  }
  if (!wide) {
    await expect(table.getByRole('columnheader')).toHaveText(['তারিখ','নেট বিল','নেট কমিশন','পেমেন্ট','ব্যালেন্স'])
    await expectCompactStatementFits(page, table)
  }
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
  await card.click()
  await expect(table).toBeVisible()
  await page.evaluate(() => {
    const viewer = { opener: null, closed: false, location: { replace: (url: string) => {
      document.documentElement.dataset.customerTestPdfOpened = url.startsWith('blob:') ? 'yes' : 'no'
    } }, close: () => { viewer.closed = true } }
    window.open = () => viewer as unknown as Window
  })
  await page.getByRole('button', { name: 'PDF সংরক্ষণ করুন' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-customer-test-pdf-opened','yes')
  await expect(card).toBeVisible()
  await expect(table).toHaveCount(0)
  await card.click()
  await expect(table).toBeVisible()
  const homeTab = bar.getByRole('button', { name: 'হোম', exact: true })
  await homeTab.click()
  await expect(card).toBeVisible()
  await expect(table).toHaveCount(0)
  await homeTab.click()
  await expect(launchCustomer).toBeVisible()
  await launchCustomer.click()
  await back.click()
  await expect(launchCustomer).toBeVisible()
  await launchCustomer.click()
  await bar.getByRole('button', { name: 'খাতাবই', exact: true }).click()
  await expect(page.locator('main[data-view="khata"]')).toBeVisible()
  await page.goBack()
  await bar.getByRole('button', { name: 'লটারি রেজাল্ট', exact: true }).click()
  await expect(page.locator('.results-page')).toBeVisible()
  await page.goBack()
  await bar.getByRole('button', { name: 'লটারি', exact: true }).click()
  const lottery = page.getByRole('region', { name: 'লটারি হিসাব' })
  await expect(lottery).toBeVisible()
  await lottery.getByLabel('আরও বিকল্প', { exact: true }).click()
  await lottery.getByRole('button', { name: 'গ্রাহক ভিউ', exact: true }).click()
  await menu.click()
  await r3Menu.getByRole('button', { name: 'মূল হোম', exact:true }).click()
  await expect(launchCustomer).toBeVisible()
  await launchCustomer.click()
  await menu.click()
  await r3Menu.getByRole('button',{name:'সেটিংস',exact:true}).click()
  const signOut = page.waitForResponse(response => response.url().endsWith('/customer/logout') && response.request().method()==='POST')
  await settings.getByRole('button',{name:'লগআউট',exact:true}).click()
  expect((await signOut).ok()).toBe(true)
  expect(await page.evaluate(()=>localStorage.getItem('orbis.central.customer.v1'))).toBeNull()
})
