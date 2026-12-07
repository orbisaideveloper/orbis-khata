import { expect, test, type Page } from '@playwright/test'

const customer = { orbisIdentityId: '11111111-1111-7111-8111-111111111111', displayId: 'ORB-U-23456789' }
const nonce = (attempt: number) => 'n'.repeat(42) + attempt
const digest = (attempt: number) => 'd'.repeat(63) + attempt
const session = { version: 'orbis.customer.v1', customer, session: { accessToken: 'fixture.access', refreshToken: 'fixture.refresh', expiresIn: 3600 } }

async function fixture(page: Page, collision = false) {
  const calls: { action: string; bearer?: string; body?: unknown }[] = []
  let challenges = 0
  let linked = false
  const headers = { 'access-control-allow-origin': 'http://127.0.0.1:4189',
    'access-control-allow-methods': 'GET,POST,OPTIONS', 'access-control-allow-headers': 'content-type,authorization' }
  await page.route('https://accounts.google.com/gsi/client', route => route.fulfill({
    contentType: 'application/javascript',
    body: `window.google={accounts:{id:{
      initialize(options){this.proof=options},
      renderButton(target, options){const button=document.createElement('button');button.textContent='Fixture Google chooser';button.dataset.challenge=this.proof.nonce;button.style.width=options.width+'px';
        button.onclick=()=>this.proof.callback({credential:'fixture-token:'+this.proof.nonce});target.replaceChildren(button)}
    }}}`,
  }))
  await page.route('https://admin.example.test/**', async route => {
    const request = route.request()
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    const action = new URL(request.url()).pathname.split('/').at(-1) ?? ''
    const bearer = request.headers().authorization
    calls.push({ action, bearer, body: request.postDataJSON() ?? undefined })
    if (action === 'challenge') {
      challenges++
      return route.fulfill({ headers, json: { clientId: '123-fixture.apps.googleusercontent.com', nonce: nonce(challenges), nonceDigest: digest(challenges) } })
    }
    if (action === 'google' && collision && !bearer) {
      return route.fulfill({ headers, status: 401, json: { error: 'CUSTOMER_GOOGLE_LINK_REQUIRED' } })
    }
    if (action === 'security') return route.fulfill({ headers, json: {
      version: 'orbis.customer.security.v1', passwordSet: true,
      googleAccounts: linked ? [{ email: 'fixture@example.test' }] : [],
    } })
    if (action === 'google' && bearer === 'Bearer fixture.access') linked = true
    if (action === 'profile') return route.fulfill({ headers, json: { version: 'orbis.customer.profile.v1', customer,
      profile: { name: 'Fixture customer' }, contact: { email: 'fixture@example.test', phone: null } } })
    return route.fulfill({ headers, json: session })
  })
  await page.route('https://data.example.test/**', route => route.request().method() === 'OPTIONS'
    ? route.fulfill({ headers, status: 204 }) : route.fulfill({ headers, json: { data: [] } }))
  await page.goto('/')
  await page.getByRole('combobox', { name: 'ভাষা নির্বাচন' }).selectOption('en')
  await page.getByRole('button', { name: 'Get started →', exact: true }).click()
  return calls
}

test('Google signup exchanges the current nonce and persists the central account on reload', async ({ page }) => {
  const calls = await fixture(page)
  const chooser = page.getByRole('button', { name: 'Fixture Google chooser' })
  await expect(chooser).toBeVisible()
  await expect(page.getByText('OR', { exact: true })).toBeVisible()
  const passwordButton=page.getByRole('button',{name:'Log in',exact:true})
  expect(Math.abs((await chooser.boundingBox())!.width-(await passwordButton.boundingBox())!.width)).toBeLessThanOrEqual(1)
  await page.screenshot({ path: test.info().outputPath('google-provider-fixture.png'), fullPage: true })
  const issued = calls.filter(call => call.action === 'challenge').length
  await chooser.click()
  await expect(page.getByText(customer.displayId, { exact: true })).toBeVisible()
  expect(calls.filter(call => call.action === 'google')).toEqual([
    { action: 'google', bearer: undefined, body: { nonce: nonce(issued), idToken: 'fixture-token:' + digest(issued) } },
  ])
  expect(calls.some(call => call.action === 'signup')).toBe(false)
  await page.reload()
  await expect(page.getByText(customer.displayId, { exact: true })).toBeVisible()
})

test('same-email collision remains signed out and retry obtains a fresh challenge', async ({ page }) => {
  const calls = await fixture(page, true)
  const chooser = page.getByRole('button', { name: 'Fixture Google chooser' })
  await expect(chooser).toBeVisible()
  const issued = calls.filter(call => call.action === 'challenge').length
  await chooser.click()
  await expect(page.getByText(/Could not continue with Google/)).toBeVisible()
  await expect(page.getByText(customer.displayId, { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect.poll(() => calls.filter(call => call.action === 'challenge').length).toBe(issued + 1)
  await expect(chooser).toHaveAttribute('data-challenge', digest(issued + 1))
  await chooser.click()
  await expect(page.getByText(/Could not continue with Google/)).toBeVisible()
  expect(calls.filter(call => call.action === 'google').map(call => call.body)).toEqual([
    { nonce: nonce(issued), idToken: 'fixture-token:' + digest(issued) },
    { nonce: nonce(issued + 1), idToken: 'fixture-token:' + digest(issued + 1) },
  ])
})

test('explicit account linking sends a bearer token and retains the signed-in identity', async ({ page }) => {
  const calls = await fixture(page)
  await page.locator('input[name=email]').fill('fixture@example.test')
  await page.locator('input[name=password]').fill('fixture-password')
  await page.getByRole('button', { name: 'Log in', exact: true }).click()
  await expect(page.getByText(customer.displayId, { exact: true })).toBeVisible()
  await page.getByLabel('More options', { exact: true }).click()
  await page.getByRole('button', { name: 'Security & sign-in', exact: true }).click()
  await expect(page.getByText('No Google account linked.', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Fixture Google chooser' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Link Google account', exact: true }).click()
  await page.getByRole('button', { name: 'Fixture Google chooser' }).click()
  await expect(page.getByText('fixture@example.test', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Link Google account', exact: true })).toHaveCount(0)
  const issued = calls.filter(call => call.action === 'challenge').length
  expect(calls.filter(call => call.action === 'google')).toEqual([
    { action: 'google', bearer: 'Bearer fixture.access', body: { nonce: nonce(issued), idToken: 'fixture-token:' + digest(issued) } },
  ])
  expect(calls.filter(call => call.action === 'security').map(call => call.bearer)).toEqual([
    'Bearer fixture.access', 'Bearer fixture.access',
  ])
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(page.getByText(customer.displayId, { exact: true })).toBeVisible()
})
