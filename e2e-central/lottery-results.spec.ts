import { test, expect, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { BarcodeFormat, QRCodeWriter } from '@zxing/library'
const sample = JSON.parse(readFileSync('src/lottery-results/sample-2026-11-20.json', 'utf8'))
const documents = { schema: 1, documents: [{ date: '2026-11-20', slot: '8pm', officialUrl: 'https://nagalandlotteries.com/old_results/EN201126.PDF', sambadUrl: 'https://sambad.com/api-files/fixture.pdf' }] }

test('compact PDF links and ticket checks stay isolated from accounts', async ({ page }) => {
  await page.addInitScript(() => {
    const streams: MediaStream[] = []
    document.addEventListener('r1-check-streams', () => {
      document.documentElement.dataset.scannerTracks = streams.flatMap(stream => stream.getTracks().map(track => track.readyState)).join(',')
    })
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { configurable: true, value: async () => {
      const canvas = document.createElement('canvas'); canvas.width = 300; canvas.height = 300
      const stream = canvas.captureStream(5)
      streams.push(stream)
      canvas.getContext('2d')?.fillRect(0, 0, 300, 300)
      return stream
    } })
  })
  await page.clock.setFixedTime(new Date('2026-11-21T04:00:00Z'))
  await page.addInitScript(initialDocuments => {
    localStorage.setItem('orbis.public-lottery-documents.v1', JSON.stringify(initialDocuments))
    const customer = { orbisIdentityId: '11111111-1111-7111-8111-111111111111', displayId: 'ORB-U-23456789' }
    localStorage.setItem('orbis.central.customer.v1', JSON.stringify({ version: 1, customer, accessToken: 'test.access', refreshToken: 'test.refresh', expiresAt: Date.now() + 3600000 }))
    localStorage.setItem('orbis-khata-ui-language-v1', 'en')
  }, documents)
  await page.route('https://admin.example.test/**', route => route.fulfill({ json: { version: 'orbis.customer.v1', customer: { orbisIdentityId: '11111111-1111-7111-8111-111111111111', displayId: 'ORB-U-23456789' } } }))
  await page.route('https://data.example.test/**', route => route.fulfill({ json: { data: [] } }))
  await page.route('https://data.example.test/orbis-lottery-live', route => route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { date: '2026-11-21', slot: '1pm', video: null } }))
  await page.route('https://data.example.test/orbis-lottery-ticket/document', async route => {
    const input = route.request().method() === 'POST' ? route.request().postDataJSON() : {}
    await route.fulfill({ status: route.request().method() === 'OPTIONS' ? 204 : 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type' }, ...(route.request().method() === 'POST' ? { json: { date: input.date, slot: input.slot, sambadUrl: null } } : {}) })
  })
  await page.route('https://data.example.test/orbis-lottery-ticket', async route => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'POST, OPTIONS' }
    if (route.request().method() === 'OPTIONS') { await route.fulfill({ status: 204, headers }); return }
    const input = route.request().postDataJSON()
    if (input.action === 'document') { await route.fulfill({ headers, json: { date: input.date, slot: input.slot, sambadUrl: null } }); return }
    const result = input.number === '00001'
      ? { status: 'no_prize', prize: null }
      : { status: 'win', prize: { tier: '5th', amount: 120 } }
    await route.fulfill({ headers, json: { ...input, ...result } })
  })
  await page.route('https://raw.githubusercontent.com/**', route => route.fulfill({ json: route.request().url().endsWith('/documents.json') ? documents : { schema: 1, results: [sample] } }))
  await page.goto('/')
  await page.getByRole('button', { name: /^Lottery Results\s*Scan QR/ }).click()
  await expect(page.getByLabel('Draw date')).toHaveValue('2026-11-20')
  await expect(page.getByLabel('Draw time (IST)')).toHaveValue('1pm')
  await page.getByLabel('Draw date').fill('2026-11-20')
  await page.getByLabel('Draw time (IST)').selectOption('8pm')
  await expect(page.locator('.result-number-grid')).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Original official gazette for this draw' })).toHaveAttribute('href', 'https://nagalandlotteries.com/old_results/EN201126.PDF')
  await expect(page.getByRole('button', { name: 'Scan QR' })).toBeVisible()
  await expect(page.locator('.ticket-camera')).toBeHidden()
  await page.getByRole('textbox', { name: 'Ticket series' }).fill('35B')
  await page.getByRole('textbox', { name: 'Ticket number' }).fill('00220')
  await page.getByRole('button', { name: 'Check number', exact: true }).click()
  const verdict = page.getByRole('dialog', { name: 'Prize match found' })
  await expect(verdict).toBeVisible()
  await expect(verdict).toContainText('2026-11-20 · 8PM IST')
  await expect(verdict).toContainText('35B 00220')
  const tier = verdict.getByText('Prize · 5th', { exact: true })
  const amount = verdict.getByText('₹120', { exact: true })
  await expect(tier).toHaveCSS('font-size', await verdict.locator('.ticket-result-number').evaluate(node => getComputedStyle(node).fontSize))
  await expect(amount).toHaveCSS('font-size', await verdict.locator('.ticket-result-prize').evaluate(node => getComputedStyle(node).fontSize))
  await expect(amount).toHaveCSS('font-weight', '600')
  await expect(verdict.getByRole('heading')).toHaveCSS('color', 'rgb(23, 100, 61)')
  const verdictBounds = await verdict.boundingBox()
  const resultViewport = page.viewportSize()!
  expect(Math.abs(verdictBounds!.x + verdictBounds!.width / 2 - resultViewport.width / 2)).toBeLessThan(3)
  expect(Math.abs(verdictBounds!.y + verdictBounds!.height / 2 - resultViewport.height / 2)).toBeLessThan(3)
  await page.keyboard.press('Escape')
  await expect(verdict).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Check number', exact: true })).toBeFocused()
  await page.getByRole('button', { name: 'Check number', exact: true }).click()
  await expect(verdict).toBeVisible()
  await verdict.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(verdict).toHaveCount(0)
  await expect(page.getByRole('textbox', { name: 'Ticket series' })).toHaveValue('35B')
  expect(await page.locator('.results-page').evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true)
  await page.getByRole('textbox', { name: 'Ticket number' }).fill('00001')
  await page.getByRole('button', { name: 'Check number', exact: true }).click()
  const noPrize = page.getByRole('dialog', { name: 'No prize match in this draw' })
  await expect(noPrize.getByRole('heading')).toHaveCSS('color', 'rgb(24, 51, 84)')
  await expect(noPrize.locator('.ticket-result-amount')).toHaveCount(0)
  await noPrize.getByRole('button', { name: 'Close', exact: true }).click()
  await page.getByLabel('Draw time (IST)').selectOption('6pm')
  await expect(page.getByRole('link')).toHaveCount(0)
  await page.getByLabel('Draw time (IST)').selectOption('8pm')
  await page.context().setOffline(true)
  await page.getByRole('button', { name: 'Home', exact:true }).click()
  await page.getByRole('button', { name: /^Lottery Results\s*Scan QR/ }).click()
  await expect(page.getByLabel('Draw date')).toHaveValue('2026-11-20')
  await page.getByLabel('Draw date').fill('2026-11-20')
  await page.getByLabel('Draw time (IST)').selectOption('8pm')
  await expect(page.getByRole('link', { name: 'Original official gazette for this draw' })).toBeVisible()
  await expect(page.getByRole('button', { name: /save receipt|save row/i })).toHaveCount(0)
  await page.context().setOffline(false)
  for (const viewport of [{ width: 320, height: 740 }, { width: 600, height: 960 }, { width: 800, height: 1280 }, { width: 1366, height: 900 }]) {
    await page.setViewportSize(viewport)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    expect(await page.locator('.results-header, .results-controls, .ticket-fields, .results-document-links, .results-source > span:first-of-type').evaluateAll(elements => elements.every(element => element.scrollWidth <= element.clientWidth))).toBe(true)
    const header = page.locator('.results-header')
    await expect(header.getByLabel('More options')).toBeVisible()
    await expect(header.locator('.module-picker,.results-back')).toHaveCount(0)
    await expect(header.getByRole('heading',{level:1})).toHaveText(/ORBIS.*Results/)
    await expect(page.getByRole('navigation',{name:'Results navigation'}).getByRole('button')).toHaveText(['Home','Lottery','Customer View','Khata Boi'])
    await expect(header.getByLabel('Choose language')).toBeHidden()
    const warning = page.locator('.results-disclaimer')
    await expect(warning).toBeVisible()
    const [ticketBox, docBox] = await Promise.all([page.locator('.ticket-search').boundingBox(), page.locator('.result-sheet').boundingBox()])
    expect(ticketBox!.y).toBeLessThan(docBox!.y)
  }
  await page.setViewportSize({ width:320, height:740 })
  const insetStyle = await page.addStyleTag({ content:'.phone.results-shell{--results-safe-top:25px;--results-safe-bottom:23px}' })
  const bounds = async () => page.evaluate(() => ({
    top: document.querySelector('.results-header')!.getBoundingClientRect().top,
    bottom: document.querySelector('.results-bottom')!.getBoundingClientRect().bottom,
    view: innerHeight,
  }))
  expect(await bounds()).toEqual({top:25,bottom:717,view:740})
  const scroll = page.locator('.results-scroll')
  expect(await scroll.evaluate(el => { el.scrollTop=el.scrollHeight;return el.scrollTop > 0 })).toBe(true)
  expect(await bounds()).toEqual({top:25,bottom:717,view:740})
  const lastRow = (await page.locator('.results-privacy').boundingBox())!
  const footer = (await page.locator('.results-bottom').boundingBox())!
  expect(lastRow.y+lastRow.height).toBeLessThanOrEqual(footer.y)
  await scroll.evaluate(el => { el.scrollTop=0 })
  await insetStyle.evaluate(el=>el.remove())
  expect(await bounds()).toEqual({top:0,bottom:740,view:740})
  await page.getByRole('button', { name: 'Scan QR' }).click()
  const scanner = page.getByRole('dialog', { name: 'Scan your ticket' })
  await expect(scanner).toBeVisible()
  const box = await scanner.boundingBox()
  const size = page.viewportSize()!
  expect(Math.abs(box!.x + box!.width / 2 - size.width / 2)).toBeLessThan(3)
  expect(Math.abs(box!.y + box!.height / 2 - size.height / 2)).toBeLessThan(3)
  const trackStates = () => page.evaluate(() => {
    document.dispatchEvent(new Event('r1-check-streams'))
    return document.documentElement.dataset.scannerTracks
  })
  await expect.poll(trackStates).toBe('live')
  await page.getByRole('button', { name: 'Stop camera' }).click()
  await expect(scanner).toHaveCount(0)
  await expect.poll(trackStates).toBe('ended')
  await page.getByRole('button', { name: 'Scan QR' }).click()
  await expect(scanner).toBeVisible()
  await expect.poll(trackStates).toBe('ended,live')
  await page.getByRole('button', { name: 'Stop camera' }).click()
  await expect(scanner).toHaveCount(0)
  await expect.poll(trackStates).toBe('ended,ended')
  const menu = page.locator('.results-header .workspace-menu')
  await menu.getByLabel('More options').click()
  await menu.getByText('Settings', { exact: true }).click()
  await menu.getByLabel('Choose language').selectOption('hi')
  await expect(page.locator('.results-disclaimer')).toContainText('मूल सरकारी गज़ट')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)

  await menu.locator('select').selectOption('bn')
  if (await menu.getAttribute('open') !== null) await menu.locator(':scope > summary').click()
  await expect(page.locator('.results-disclaimer')).toContainText('মূল সরকারি গ্যাজেট')
  await page.setViewportSize({ width: 360, height: 800 })
  await page.locator(".results-controls select").selectOption("1pm")
  await page.getByRole('textbox', { name: 'টিকিট সিরিজ' }).fill('79G')
  await page.getByRole('textbox', { name: 'টিকিট নম্বর' }).fill('37740')
  await page.getByRole('button', { name: 'নম্বর যাচাই', exact: true }).click()
  const bengali = page.getByRole('dialog', { name: 'পুরস্কারের মিল পাওয়া গেছে' })
  await expect(bengali.getByText('পুরস্কার · 5th', { exact: true })).toBeVisible()
  await expect(bengali.getByText('₹120', { exact: true })).toBeVisible()
  expect(await bengali.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: test.info().outputPath('lottery-prize-bn.png'), scale: 'css', animations: 'disabled' })
  await bengali.getByRole('button',{name:'বন্ধ করুন',exact:true}).click()
  const nav = page.getByRole('navigation',{name:'রেজাল্ট নেভিগেশন'})
  await expect(nav.getByRole('button')).toHaveText(['হোম','লটারি','গ্রাহক ভিউ','খাতাবই'])
  await page.screenshot({path:test.info().outputPath('orbis-results-safe-area.png'),animations:'disabled'})
  await nav.getByRole('button',{name:'লটারি',exact:true}).click()
  await expect(page.locator('main')).toHaveAttribute('data-view','lottery')
  await expect(page.locator('h1.lottery-brand')).toHaveText(/ORBIS.*লটারি/)
  await page.setViewportSize({ width:320, height:740 })
  const lotteryHeader = page.locator('.lottery-module header.module-heading')
  const [mark, label, modules] = await Promise.all([
    lotteryHeader.locator('.orbis-text-mark').boundingBox(),
    lotteryHeader.locator('.lottery-brand span:last-child').boundingBox(),
    lotteryHeader.locator('.module-picker summary').boundingBox(),
  ])
  expect(mark!.x + mark!.width).toBeLessThan(label!.x)
  expect(label!.x + label!.width).toBeLessThan(modules!.x)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({path:test.info().outputPath('orbis-lottery-header.png'),animations:'disabled'})
  await lotteryHeader.locator('.module-picker summary').click()
  await lotteryHeader.locator('.module-picker nav').getByRole('button',{name:'লটারি রেজাল্ট',exact:true}).click()
  await nav.getByRole('button',{name:'গ্রাহক ভিউ',exact:true}).click()
  await expect(page.locator('main')).toHaveAttribute('data-view','customer')
  await page.getByRole('navigation',{name:'গ্রাহক ভিউ নেভিগেশন'}).getByRole('button',{name:'লটারি রেজাল্ট',exact:true}).click()
  await nav.getByRole('button',{name:'খাতাবই',exact:true}).click()
  await expect(page.locator('main')).toHaveAttribute('data-view','khata')

})

test('Android bridge opens exact draw PDFs without a browser while keeping the selected draw', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-21T15:00:00Z'))
  await page.addInitScript(() => {
    const requests: Array<{plugin: string; method: string; options: unknown}> = []
    Object.assign(window, {
      androidBridge: {},
      orbisTestPdfCalls: requests,
      Capacitor: {
        PluginHeaders: [{name:'OrbisLotteryPdf',methods:[{name:'open',rtype:'promise'}]}],
        nativePromise: async (plugin: string, method: string, options: unknown) => { requests.push({plugin,method,options}) },
      },
    })
    localStorage.setItem('orbis-khata-ui-language-v1','en')
    const customer = {orbisIdentityId:'11111111-1111-7111-8111-111111111111',displayId:'ORB-U-23456789'}
    localStorage.setItem('orbis.central.customer.v1', JSON.stringify({version:1,customer,accessToken:'test.access',refreshToken:'test.refresh',expiresAt:Date.now()+3600000}))
  })
  await page.route('https://admin.example.test/**', route => route.fulfill({json:{version:'orbis.customer.v1',customer:{orbisIdentityId:'11111111-1111-7111-8111-111111111111',displayId:'ORB-U-23456789'}}}))
  // The Chromium fixture tests the real PDF adapter, not the device's encrypted sign-in or keystore.
  await page.route('**/src/native-local/route.ts*', route => route.fulfill({
    contentType:'application/javascript', body:'export const androidLocalFirst = () => false',
  }))
  const raw = 'https://raw.githubusercontent.com/orbisaideveloper/orbis-khata/main/public/lottery-results/documents.json'
  const date = '2026-11-20'
  const data = {
    schema: 1,
    documents: [
      {date, slot:'6pm', officialSource:'sikkim-6pm', sambadUrl:'https://sambad.com/api-files/lottery-sambad-6pm-20-11-2026-m587io.pdf'},
      {date, slot:'8pm', officialUrl:'https://nagalandlotteries.com/old_results/EN201126.PDF', sambadUrl:'https://sambad.com/api-files/lottery-sambad-8pm-20-11-2026-HlMwJS.pdf'},
    ],
  }
  // The Android adapter contract must not depend on the changing public feed,
  // browser network health, or the bundled seed's rolling 30-day window.
  await page.addInitScript(feed => {
    localStorage.setItem('orbis.public-lottery-documents.v1', JSON.stringify(feed))
  }, data)
  await page.route('https://raw.githubusercontent.com/**', route => route.fulfill({
    json: route.request().url() === raw ? data : { schema: 1, results: [sample] },
  }))
  await page.route('https://data.example.test/**', route => route.fulfill({headers:{'access-control-allow-origin':'*','access-control-allow-headers':'content-type'},json:{date:'2026-11-21',slot:'8pm',sambadUrl:null,video:null}}))
  const seen: string[] = []
  page.on('popup', popup => {seen.push(popup.url())})
  await page.goto('/')
  await page.getByRole('button', {name:/^Lottery Results\s*Scan QR/}).click()
  await page.getByLabel('Draw date').fill(date)
  await page.getByLabel('Draw time (IST)').selectOption('8pm')
  await page.getByRole('button',{ name:'Lottery Sambad PDF for this draw'}).click()
  const gazette = page.getByRole('button',{name:'Original official gazette for this draw'})
  const touchOnly = await page.evaluate(() => !matchMedia('(hover: hover)').matches)
  if (touchOnly) {
    await gazette.tap()
    await expect(gazette).toBeEnabled()
    await page.screenshot({ path: test.info().outputPath('pdf-navigation-after-touch.png') })
    await expect(gazette).toHaveCSS('background-color', 'rgb(248, 251, 255)')
  } else {
    await gazette.hover()
    await expect(gazette).toHaveCSS('background-color', 'rgb(237, 245, 255)')
    await gazette.click()
  }
  await page.getByLabel('Draw time (IST)').selectOption('6pm')
  await gazette.click()
  const nativeCalls = await page.evaluate(() => Reflect.get(window,'orbisTestPdfCalls'))
  expect(nativeCalls).toEqual([
    {plugin:'OrbisLotteryPdf', method:'open', options:{date, slot:'8pm', source:'sambad', url:data.documents[1].sambadUrl, language:'en'}},
    {plugin:'OrbisLotteryPdf', method:'open', options:{date, slot:'8pm', source:'gazette', url:data.documents[1].officialUrl, language:'en'}},
    {plugin:'OrbisLotteryPdf', method:'open', options:{date, slot:'6pm', source:'sikkim-gazette', language:'en'}},
  ])
  expect(seen).toEqual([])
  await expect(page.getByRole('article',{name:'Draw result PDFs'}).getByRole('link')).toHaveCount(0)
  await expect(page.getByLabel('Draw date')).toHaveValue(date)
  await expect(page.getByLabel('Draw time (IST)')).toHaveValue('6pm')
})

test('production Results footer stays above the system inset on tall and short screens', async ({ page }, info) => {
  const tablet = { width: 800, height: 1280 }
  await page.setViewportSize(tablet)
  await page.clock.setFixedTime(new Date('2026-11-21T04:00:00Z'))
  await page.addInitScript(() => {
    const registration = Object.assign(new EventTarget(), { waiting: {}, installing: null })
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { register: async () => registration },
    })
    const customer = { orbisIdentityId: '11111111-1111-7111-8111-111111111111', displayId: 'ORB-U-23456789' }
    localStorage.setItem('orbis.central.customer.v1', JSON.stringify({ version: 1, customer, accessToken: 'test.access', refreshToken: 'test.refresh', expiresAt: Date.now() + 3600000 }))
    localStorage.setItem('orbis-khata-ui-language-v1', 'en')
  })
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization,content-type' }
  await page.route('https://admin.example.test/**', route => route.fulfill({
    headers,
    json: { version: 'orbis.customer.v1', customer: { orbisIdentityId: '11111111-1111-7111-8111-111111111111', displayId: 'ORB-U-23456789' } },
  }))
  await page.route('https://data.example.test/**', route => route.fulfill({ headers, json: { data: null } }))
  await page.route('https://raw.githubusercontent.com/**', route => route.fulfill({ headers, json: { schema: 1, results: [], documents: [] } }))
  await page.goto('http://127.0.0.1:4188/')
  await page.getByRole('button', { name: /^Lottery Results\s*Scan QR/ }).click()
  const nav = page.getByRole('navigation', { name: 'Results navigation' })
  const shell = page.locator('.results-page')
  const scroll = page.locator('.results-scroll')
  await expect(nav.getByRole('button')).toHaveText(['Home', 'Lottery', 'Customer View', 'Khata Boi'])
  const bounds = () => page.evaluate(() => ({
    viewport: innerHeight,
    footerBottom: document.querySelector('.results-bottom')!.getBoundingClientRect().bottom,
    contentBottom: document.querySelector('.results-scroll')!.getBoundingClientRect().bottom,
    footerTop: document.querySelector('.results-bottom')!.getBoundingClientRect().top,
    layout: getComputedStyle(document.querySelector('.results-page')!).display,
  }))
  // Model an Android gesture inset; the 1280px canvas leaves plenty of room after the last item.
  const inset = await page.addStyleTag({ content: '.phone.results-shell{--results-safe-bottom:24px}' })
  // Exercise the shared update banner in the compiled UI, not just a fake sibling.
  const update = page.locator('.pwa-update-notice')
  const updateDetails = update.getByText('Update ready', { exact: true })
  await expect(updateDetails).toBeVisible()
  await updateDetails.press('Enter')
  await expect(update.getByText(/Finish pending work/)).toBeVisible()
  const expanded = await bounds()
  expect(expanded.footerBottom).toBeCloseTo(expanded.viewport - 24, 0)
  await update.getByRole('button', { name: 'Dismiss update notice', exact: true }).click()
  await expect(update).toHaveCount(0)
  const tall = await bounds()
  console.log('Results footer tablet geometry:', JSON.stringify(tall))
  expect(tall.footerBottom).toBeCloseTo(tall.viewport - 24, 0)
  expect(tall.contentBottom).toBeCloseTo(tall.footerTop, 0)
  await expect(shell).toHaveCSS('display', 'grid')
  // Mirror the normal-flow status banner seen above Results on Android.
  await shell.evaluate(node => {
    const banner = document.createElement('output')
    banner.className = 'books-hint sync-conflict'
    banner.setAttribute('data-footer-test-banner', '')
    banner.textContent = 'Local changes detected. Sync paused.'
    node.before(banner)
  })
  const withBanner = await bounds()
  expect(withBanner.footerBottom).toBeCloseTo(withBanner.viewport - 24, 0)
  await page.screenshot({ path: info.outputPath('results-tablet-footer.png'), scale: 'css' })
  await page.locator('[data-footer-test-banner]').evaluate(node => node.remove())
  await page.setViewportSize({ width: 1280, height: 460 })
  expect(await scroll.evaluate(node => { node.scrollTop = node.scrollHeight; return node.scrollTop })).toBeGreaterThan(0)
  const landscape = await bounds()
  expect(landscape.footerBottom).toBeCloseTo(landscape.viewport - 24, 0)
  const last = (await page.locator('.results-privacy').boundingBox())!
  expect(last.y + last.height).toBeLessThanOrEqual(landscape.footerTop)
  await inset.evaluate(node => node.remove())
  await page.setViewportSize({ width: 393, height: 852 })
  const phone = await bounds()
  expect(phone.footerBottom).toBeCloseTo(phone.viewport, 0)
  await page.emulateMedia({ media: 'print' })
  await expect(nav).toBeHidden()
  await expect(shell).toHaveCSS('display', 'block')
  await page.emulateMedia({ media: 'screen' })
  await nav.getByRole('button', { name: 'Home', exact: true }).click()
  await expect(page.locator('main')).toHaveAttribute('data-view', 'workspace')
})


async function exerciseTicketCamera(page: Page, full: boolean) {
  const expected = { date: '2026-11-20', slot: '6pm', series: '36B', number: '12345' }
  const qr = new QRCodeWriter().encode(full ? 'SK DR EMPIRE 6PM 60 201126 TKT NO: 36B 12345' : '36B 12345', BarcodeFormat.QR_CODE, 160, 160, new Map())
  const qrRows = Array.from({ length: 160 }, (_, y) =>
    Array.from({ length: 160 }, (_, x) => qr.get(x, y) ? '1' : '0').join(''))
  const resultChecks: unknown[] = []
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS', 'access-control-allow-headers': 'content-type,authorization' }
  await page.clock.setFixedTime(new Date('2026-11-21T04:00:00Z'))
  await page.addInitScript(qrRows => {
    const customer = { orbisIdentityId: '11111111-1111-7111-8111-111111111111', displayId: 'ORB-U-23456789' }
    localStorage.setItem('orbis.central.customer.v1', JSON.stringify({ version: 1, customer, accessToken: 'test.access', refreshToken: 'test.refresh', expiresAt: Date.now() + 3600000 }))
    localStorage.setItem('orbis-khata-ui-language-v1', 'en')
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { configurable: true, value: async (constraints: MediaStreamConstraints) => {
      document.documentElement.dataset.cameraPreferences = JSON.stringify(constraints.video)
      const canvas = document.createElement('canvas'); canvas.width = 300; canvas.height = 300
      const stream = canvas.captureStream(15)
      const context = canvas.getContext('2d')!
      context.fillRect(0, 0, 300, 300)
      document.addEventListener('show-fixture-qr', () => {
        context.fillStyle = 'rgb(94, 94, 94)'
        context.fillRect(0, 0, 300, 300)
        context.fillStyle = 'rgb(82, 82, 82)'
        qrRows.forEach((row, y) => {
          for (let x = 0; x < row.length; x++) if (row[x] === '1') context.fillRect(70 + x, 70 + y, 1, 1)
        })
      }, { once: true })
      document.addEventListener('read-fixture-camera-state', () => {
        document.documentElement.dataset.fixtureCameraState = stream.getVideoTracks()[0].readyState
      })
      return stream
    } })
  }, qrRows)
  await page.route('https://raw.githubusercontent.com/**', route => route.fulfill({ json: route.request().url().endsWith('/documents.json') ? documents : { schema: 1, results: [sample] } }))
  await page.route('https://admin.example.test/**', route => route.fulfill({ headers, json: { version: 'orbis.customer.v1', customer: { orbisIdentityId: '11111111-1111-7111-8111-111111111111', displayId: 'ORB-U-23456789' } } }))
  await page.route('https://data.example.test/**', route => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    if (new URL(route.request().url()).pathname.endsWith('/orbis-lottery-ticket') && route.request().method() === 'POST') {
      const body = route.request().postDataJSON()
      if (body?.action !== 'document') {
        resultChecks.push(body)
        return route.fulfill({ headers, json: { ...expected, status: 'no_prize', prize: null } })
      }
    }
    return route.fulfill({ headers, json: { data: [] } })
  })
  await page.goto('/')
  await page.getByRole('button', { name: /^Lottery Results\s*Scan QR/ }).click()
  await page.getByRole('button', { name: 'Scan QR' }).click()
  const scanner = page.getByRole('dialog', { name: 'Scan your ticket' })
  const trackState = () => page.evaluate(() => {
    document.dispatchEvent(new Event('read-fixture-camera-state'))
    return document.documentElement.dataset.fixtureCameraState
  })
  await expect(scanner).toBeVisible()
  await expect.poll(trackState).toBe('live')
  await expect(page.locator('html')).toHaveAttribute('data-camera-preferences', /"focusMode":"continuous".*"exposureMode":"continuous"/u)
  await expect(page.getByRole('textbox', { name: 'Ticket number' })).toHaveValue('')
  await page.evaluate(() => document.dispatchEvent(new Event('show-fixture-qr')))
  await expect(page.getByRole('textbox', { name: 'Ticket number' })).toHaveValue('12345')
  await expect(page.getByRole('textbox', { name: 'Ticket series' })).toHaveValue('36B')
  await expect(scanner).toHaveCount(0)
  await expect.poll(trackState).toBe('ended')
  if (full) {
    const result = page.getByRole('dialog', { name: 'No prize match in this draw' })
    await expect(result).toBeVisible()
    await expect(result).toContainText('36B 12345')
    await expect(result).toContainText('2026-11-20 · 6PM IST')
    await expect(page.getByLabel('Draw date')).toHaveValue(expected.date)
    await expect(page.getByLabel('Draw time (IST)')).toHaveValue(expected.slot)
    expect(resultChecks).toEqual([expected])
    await result.getByRole('button', { name: 'Close' }).click()
    expect(resultChecks).toHaveLength(1)
  } else expect(resultChecks).toHaveLength(0)
}

test('a QR entering the camera frame fills the ticket without a result lookup', async ({ page }) => {
  await exerciseTicketCamera(page, false)
})

test('a complete QR automatically checks the exact decoded draw and opens one result', async ({ page }) => {
  await exerciseTicketCamera(page, true)
})

test('official web PDFs open only the selected draw with the right request', async ({ page }) => {
  const date = '2026-11-20'
  const direct = 'https://nagalandlotteries.com/old_results/EN201126.PDF'
  const sikkim = 'https://www.sikkimlotteries.com/old_result.php'
  const fixture = { schema: 1, documents: [
    { date, slot: '6pm', officialSource: 'sikkim-6pm' },
    { date, slot: '8pm', officialUrl: direct },
  ] }
  await page.clock.setFixedTime(new Date('2026-11-21T15:00:00Z'))
  await page.addInitScript(initialDocuments => {
    const customer = { orbisIdentityId: '11111111-1111-7111-8111-111111111111', displayId: 'ORB-U-23456789' }
    localStorage.setItem('orbis.central.customer.v1', JSON.stringify({ version: 1, customer, accessToken: 'test.access', refreshToken: 'test.refresh', expiresAt: Date.now() + 3600000 }))
    localStorage.setItem('orbis-khata-ui-language-v1', 'en')
    localStorage.setItem('orbis.public-lottery-documents.v1', JSON.stringify(initialDocuments))
  }, fixture)
  await page.context().route(/\/lottery-results\/documents\.json(?:\?|$)/, route => route.fulfill({ json: fixture }))
  await page.route('https://admin.example.test/**', route => route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { version: 'orbis.customer.v1', customer: { orbisIdentityId: '11111111-1111-7111-8111-111111111111', displayId: 'ORB-U-23456789' } } }))
  await page.route('https://data.example.test/**', route => route.fulfill({ headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type,authorization' }, json: { data: [], date, slot: '6pm', sambadUrl: null, video: null } }))
  const requests: { url: string; method: string; form: [string, string][] }[] = []
  for (const url of [sikkim, direct]) {
    await page.context().route(url, async route => {
      const request = route.request()
      requests.push({ url: request.url(), method: request.method(), form: [...new URLSearchParams(request.postData() ?? '')] })
      await route.fulfill({ contentType: 'text/plain', body: 'Official endpoint test fixture' })
    })
  }
  // Use the compiled app so the document-feed fixture cannot intercept a Vite JSON module import.
 await page.goto('http://127.0.0.1:4188/')
  await page.getByRole('button', { name: /^Lottery Results\s*Scan QR/ }).click()
  const draw = page.getByLabel('Draw date')
  const time = page.getByLabel('Draw time (IST)')
  const sheet = page.getByRole('article', { name: 'Draw result PDFs' })
  const gazette = 'Original official gazette for this draw'
  await draw.fill(date)
  await time.selectOption('1pm')
  await expect(sheet.getByRole('link', { name: gazette })).toHaveCount(0)
  await expect(sheet.getByRole('button', { name: gazette })).toHaveCount(0)
  await expect(sheet.getByText('Awaiting publication')).toBeVisible()
  expect(requests).toEqual([])
  await time.selectOption('6pm')
  const [postPopup] = await Promise.all([page.waitForEvent('popup'), sheet.getByRole('button', { name: gazette }).click()])
  await expect(postPopup.locator('body')).toHaveText('Official endpoint test fixture')
  await postPopup.close()
  await expect(time).toHaveValue('6pm')
  await time.selectOption('8pm')
  const [getPopup] = await Promise.all([page.waitForEvent('popup'), sheet.getByRole('link', { name: gazette }).click()])
  await expect(getPopup.locator('body')).toHaveText('Official endpoint test fixture')
  await getPopup.close()
  expect(requests).toEqual([
    { url: sikkim, method: 'POST', form: [['deardbpdf', '20/11/2026'], ['deardb_pdf_btn', 'Download']] },
    { url: direct, method: 'GET', form: [] },
  ])
  await expect(draw).toHaveValue(date)
  await expect(time).toHaveValue('8pm')
})

test('the live draw player accepts only current metadata and releases the embedded frame', async ({ page }) => {
 const now='2026-11-22T07:32:00Z', date='2026-11-22', slot='1pm', videoId='abcdefghijk';
 const embed='https://www.youtube.com/embed/abcdefghijk?playsinline=1';
 const fallback='https://www.youtube.com/watch?v=abcdefghijk';
 const live='https://data.example.test/orbis-lottery-live';
 const headers={'access-control-allow-origin':'*','access-control-allow-headers':'content-type'};
 const customer={orbisIdentityId:'11111111-1111-7111-8111-111111111111',displayId:'ORB-U-23456789'};
 await page.clock.install({time:new Date(now)});
 await page.addInitScript(customer=>{
  localStorage.setItem('orbis.central.customer.v1',JSON.stringify({version:1,customer,accessToken:'test.access',refreshToken:'test.refresh',expiresAt:Date.now()+3600000}));
  localStorage.setItem('orbis-khata-ui-language-v1','en');
 },customer);
 await page.route('https://admin.example.test/**',r=>r.fulfill({headers,json:{version:'orbis.customer.v1',customer}}));
 await page.route('https://data.example.test/**',r=>r.fulfill({headers,json:{data:[],date,slot,sambadUrl:null}}));
 let lookups=0;
 await page.route(live,r=>{
  const historical=++lookups===1;
  return r.fulfill({headers,json:{date,slot,video:{date:historical?'2026-11-21':date,slot,videoId,status:'live',checkedAt:now,actualStart:'2026-11-22T07:31:00Z',scheduledStart:null}}});
 });
 let unblock!:()=>void;
 const frameDelay=new Promise<void>(ok=>{unblock=ok;});
 let frameCount=0;
 await page.context().route(embed, async r=>{
  if(++frameCount===1) await frameDelay;
  await r.fulfill({contentType:'text/html',body:'<p>Offline player fixture</p>'});
 });
 await page.context().route(fallback,r=>r.fulfill({contentType:'text/plain',body:'Verified external link fixture'}));
 // Exercise production mount and polling; development StrictMode replays effects on initial mount.
 await page.goto('http://127.0.0.1:4188/');
 await Promise.all([page.waitForResponse(live),page.getByRole('button',{name:/^Lottery Results\s*Scan QR/}).click()]);
 const watch=page.getByRole('button',{name:/Watch live draw/});
 await expect(watch).toBeDisabled();
 await expect(page.getByText('Live video is not confirmed yet.')).toBeVisible();
 expect(frameCount).toBe(0);
 // Let the stale response settle, then advance through the refresh interval.
 await expect.poll(()=>lookups).toBe(1);
 await page.clock.runFor(61_000);
 await expect(watch).toBeEnabled();
 await expect(page.getByText('Broadcast is live')).toBeVisible();
 await watch.click();
 const player=page.getByRole('dialog',{name:'Draw broadcast'});
 await expect(player).toContainText(date+' · 1PM IST');
 await expect(player.getByText('Loading video…')).toBeVisible();
 await expect(player.locator('iframe')).toHaveAttribute('src',embed);
 unblock();
 await expect(player.frameLocator('iframe').getByText('Offline player fixture')).toBeVisible();
 await expect(player.getByText('Loading video…')).toHaveCount(0);
 const [popup]=await Promise.all([page.waitForEvent('popup'),player.getByRole('link',{name:'Open on YouTube'}).click()]);
 await expect(popup.locator('body')).toHaveText('Verified external link fixture');
 expect(popup.url()).toBe(fallback);
 await popup.close();
 await page.keyboard.press('Escape');
 await expect(player).toHaveCount(0);
 await expect(page.locator('iframe[src="'+embed+'"]')).toHaveCount(0);
 await watch.click();
 await expect(player).toBeVisible();
 await player.getByRole('button',{name:'Close broadcast'}).click();
 await expect(player).toHaveCount(0);
 await expect(watch).toBeEnabled();
});

test('the scanner manual fallback and Escape release the camera without checking the ticket', async ({ page }) => {
 const customer={orbisIdentityId:'11111111-1111-7111-8111-111111111111',displayId:'ORB-U-23456789'};
 const headers={'access-control-allow-origin':'*','access-control-allow-headers':'content-type'};
 await page.clock.setFixedTime(new Date('2026-11-21T04:00:00Z'));
 await page.addInitScript(customer=>{
  localStorage.setItem('orbis.central.customer.v1',JSON.stringify({version:1,customer,accessToken:'test.access',refreshToken:'test.refresh',expiresAt:Date.now()+3600000}));
  localStorage.setItem('orbis-khata-ui-language-v1','en');
  const streams:MediaStream[]=[];
  document.addEventListener('read-test-scanner-tracks',()=>{
   document.documentElement.dataset.testTrackStates=streams.flatMap(stream=>stream.getTracks().map(track=>track.readyState)).join(',');
  });
  Object.defineProperty(navigator.mediaDevices,'getUserMedia',{configurable:true,value:async()=>{
   const canvas=document.createElement('canvas');canvas.width=300;canvas.height=300;
   const stream=canvas.captureStream(4);streams.push(stream);
   canvas.getContext('2d')?.fillRect(0,0,300,300);
   return stream;
  }});
 },customer);
 const queries:unknown[]=[];
 await page.route('https://admin.example.test/**',r=>r.fulfill({headers,json:{version:'orbis.customer.v1',customer}}));
 await page.route('https://data.example.test/**',r=>{
  if(r.request().method()==='OPTIONS') return r.fulfill({headers,status:204});
  if(r.request().method()==='POST' && new URL(r.request().url()).pathname==='/orbis-lottery-ticket') queries.push(r.request().postDataJSON());
  return r.fulfill({headers,json:{data:[],date:'2026-11-20',slot:'8pm',sambadUrl:null}});
 });
 await page.route('https://raw.githubusercontent.com/**',r=>r.fulfill({json:r.request().url().includes('/documents.json')?documents:{schema:1,results:[sample]}}));
 await page.goto('/');
 await page.getByRole('button',{name:/^Lottery Results\s*Scan QR/}).click();
 await page.getByLabel('Draw date').fill('2026-11-20');
 await page.getByLabel('Draw time (IST)').selectOption('8pm');
 const series=page.getByRole('textbox',{name:'Ticket series'});
 const number=page.getByRole('textbox',{name:'Ticket number'});
 await series.fill('35B');await number.fill('00220');
 const scan=page.getByRole('button',{name:'Scan QR'});
 const modal=page.getByRole('dialog',{name:'Scan your ticket'});
 const readStates=()=>page.evaluate(()=>{
  document.dispatchEvent(new Event('read-test-scanner-tracks'));
  return document.documentElement.dataset.testTrackStates;
 });
 await scan.click();
 await expect(modal).toBeVisible();
 await expect.poll(readStates).toBe('live');
 await modal.getByRole('button',{name:'Enter number instead',exact:true}).click();
 await expect(modal).toHaveCount(0);
 await expect.poll(readStates).toBe('ended');
 await expect(scan).toBeFocused();
 await expect(number).toHaveValue('00220');
 await scan.click();
 await expect(modal).toBeVisible();
 await expect.poll(readStates).toBe('ended,live');
 await page.keyboard.press('Escape');
 await expect(modal).toHaveCount(0);
 await expect.poll(readStates).toBe('ended,ended');
 await expect(scan).toBeFocused();
 await expect(series).toHaveValue('35B');
 await expect(number).toHaveValue('00220');
 await expect(page.getByLabel('Draw time (IST)')).toHaveValue('8pm');
 expect(queries).toEqual([]);
});
