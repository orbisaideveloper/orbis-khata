import { writeFileSync } from 'node:fs';
import { emptyStatementRelay } from './statement-relay-fixture';
import { expect, test, type Page } from '@playwright/test';
import { assertBusinessReferences } from '../src/daily-ledger/business-accounts';
import { post, type Command, type Entry } from '../src/daily-ledger/journal';
// These test-only protocol responses prove browser wiring, never live Auth or SQL.
const customer = { orbisIdentityId: '11111111-1111-7111-8111-111111111111', displayId: 'ORB-U-23456789' };
const session = { version: 'orbis.customer.v1', customer, session: { accessToken: 'test.access', refreshToken: 'test.refresh', expiresIn: 3600 } };
async function backend(page: Page, securityFixture?: { passwordSet: boolean }, bearers?: readonly string[], daily?: ReturnType<typeof dailyFixture>) {
    const state = { revoked: false, paths: [] as string[], data: [] as Record<string, unknown>[], companies: [] as {
            id: string;
            name: string;
        }[] };
    const passwordPosts: string[] = [];
    let profile = { name: 'Sample customer', address: null as string | null, alternatePhone: null as string | null, dateOfBirth: null as string | null, gender: null as string | null };
    const headers = { 'access-control-allow-origin': 'http://127.0.0.1:4187', 'access-control-allow-methods': 'GET,POST,OPTIONS', 'access-control-allow-headers': 'content-type,authorization', 'cache-control': 'no-store' };
    await page.route('https://admin.example.test/**', async (route) => {
        const request = route.request(), path = new URL(request.url()).pathname.split('/').at(-1) ?? '';
        if (request.method() === 'OPTIONS') {
            await route.fulfill({ status: 204, headers });
            return;
        }
        state.paths.push(path);
        let value: unknown = { version: 'orbis.customer.v1', customer };
        if (path === 'signup' || path === 'login' || path === 'recovery' || path === 'refresh') {
            value = session;
        }
        if (path === 'profile') {
            if (request.method() === 'POST') {
                profile = request.postDataJSON();
            }
            value = { version: 'orbis.customer.profile.v1', customer, profile, contact: { email: 'customer@example.test', phone: null } };
        }
        if(securityFixture && path==='security'){
            value={version:'orbis.customer.security.v1',passwordSet:securityFixture.passwordSet,googleAccounts:[{email:'linked@example.test'}]};
        }
        if(securityFixture && path==='google-challenge'){
            expect(request.headers().authorization).toBe('Bearer test.access');
            value={nonce:'x'.repeat(43),nonceDigest:'b'.repeat(64),clientId:'123-fixture.apps.googleusercontent.com'};
        }
        if(securityFixture && (path==='change'||path==='set')){
            expect(request.headers().authorization).toBe('Bearer test.access');
            expect(request.postDataJSON()).toEqual(path==='change'?{password:'new-fixture-password',currentPassword:'old-fixture-password'}:
                {password:'new-fixture-password',nonce:'x'.repeat(43),idToken:'fixture-google-token'});
            passwordPosts.push(path);
            securityFixture.passwordSet=true;
            value={passwordUpdated:true};
        }
        if (path === 'recover') {
            value = { accepted: true };
        }
        if (path === 'password') {
            expect(request.headers().authorization).toBe('Bearer test.access');
            expect(request.postDataJSON()).toEqual({ password: 'changed-password' });
            value = { passwordUpdated: true };
        }
        if (path === 'logout') {
            state.revoked = true;
            value = { signedOut: true };
        }
        await route.fulfill({ status: state.revoked && path === 'session' ? 401 : 200, headers, json: value });
    });
    await page.route('https://data.example.test/**', async (route) => {
        if(await emptyStatementRelay(route,bearers)) return;

        if (route.request().method() === 'OPTIONS') {
            await route.fulfill({ status: 204, headers });
            return;
        }
        expect(route.request().headers().authorization).toBe('Bearer test.access');
        const body = route.request().postDataJSON() as Record<string, unknown>;
        state.data.push(body);
        expect(body.version).toBe('orbis.khata.data.v1');
        const input = body.input as Record<string, unknown>;
        if (body.operation === 'daily-ledger' && daily) {
            const data = daily.answer(input);
            if (daily.dropReceipt(input)) await route.abort('failed');
            else await route.fulfill({status:200,headers,json:{data}});
            return;
        }
        if (body.operation === 'party-sharing' || body.operation === 'lottery') {
            if (body.operation === 'party-sharing') expect(input.action).toBe('list');
            else expect(input.method).toBe('listOrganizations');
            await route.fulfill({ status: 200, headers, json: { data: [] } });
            return;
        }
        expect(['companies', 'create', 'workspace', 'retired-companies', 'masters', 'inventory-report', 'expense-report', 'report', 'drive-recovery']).toContain(body.operation);
        let data: unknown = state.companies;
        if (body.operation === 'workspace') {
            data = null;
        }
        if (body.operation === 'drive-recovery') {
            expect(input.action).toBe('read');
            data = null;
        }
        if (body.operation === 'retired-companies') {
            data = [];
        }
        if (body.operation === 'create') {
            expect(input.table).toBe('khata_companies');
            const row = input.row as {
                id: string;
                name: string;
            };
            expect(row).not.toHaveProperty('owner_id');
            state.companies.push({ id: row.id, name: row.name });
            data = state.companies.at(-1);
        }
        if (body.operation === 'expense-report') {
            data = { balances: {}, categories: [], bills: [], entries: [], count: 0 };
        }
        if (body.operation === 'masters') {
            data = { items: [], parties: [] };
        }
        if (body.operation === 'inventory-report') {
            data = { items: [], warehouses: [], stocks: [], documents: [], count: 0 };
        }
        if (body.operation === 'report') {
            data = { balances: {}, ledger_balances: {}, parties: [], entries: [], count: 0, as_of: '2026-10-12T00:00:00Z' };
        }
        await route.fulfill({ status: 200, headers, json: { data } });
    });
    return Object.assign(state,{passwordPosts});
}
async function openLogin(page: Page) {
    await page.goto('/');
    await page.locator('select.lang').selectOption('en');
    await page.getByRole('button', { name: 'Get started →', exact: true }).click();
    await expect(page.getByRole('form', { name: 'Log in', exact: true })).toBeVisible();
}
async function login(page: Page) {
    await openLogin(page);
    await page.locator('input[name="email"]').fill('customer@example.test');
    await page.locator('input[name="password"]').fill('test-password');
    await page.getByRole('button', { name: 'Log in', exact: true }).click();
    await expect(page.getByText(customer.displayId, { exact: true })).toBeVisible();
}
async function fits(page: Page) {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
}
async function whiteSettings(page: Page) {
    const flat = page.locator('.settings-flat');
    await expect(flat).toBeVisible();
    for (const selector of ['html', 'body', '#root', 'main.phone', '.settings-flat']) {
        await expect(page.locator(selector)).toHaveCSS('background-color', 'rgb(255, 255, 255)');
        await expect(page.locator(selector)).toHaveCSS('background-image', 'none');
    }
    await expect(page.locator('main.phone')).toHaveCSS('box-shadow', 'none');
    await expect(page.locator('main.phone')).toHaveCSS('border-radius', '0px');
    await expect(flat.locator('header:visible').first()).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    const body = flat.locator('.account-profile, .security-batch, .settings-drive');
    if (await body.count()) {
        await expect(body).toHaveCSS('border-radius', '0px');
        await expect(body).toHaveCSS('border-top-width', '0px');
        await expect(body).toHaveCSS('box-shadow', 'none');
    }
    await fits(page);
}

async function nativeBack(page: Page) {
    return page.evaluate(() => !window.dispatchEvent(new Event('orbis-native-back', { cancelable: true })));
}

async function interiorPixels(page: Page, screenshot: Buffer) {
    return page.evaluate(async png => {
        const image = new Image();
        image.src = 'data:image/png;base64,' + png;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.width; canvas.height = image.height;
        const context = canvas.getContext('2d')!;
        context.drawImage(image, 0, 0);
        return [.18, .36, .64, .82].flatMap(x => [.22, .5, .78].map(y =>
            Array.from(context.getImageData(Math.floor(x * image.width), Math.floor(y * image.height), 1, 1).data).slice(0, 3)));
    }, screenshot.toString('base64'));
}

test('same signup source on mobile/desktop; session reload and gateway ownership', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    const state = await backend(page);
    await openLogin(page);
    await page.getByRole('button', { name: 'Create account', exact: true }).click();
    const tour = page.locator('[data-tour-highlight], .orbis-tour-panel');
    await expect(tour).toHaveCount(0);
    const signup = page.getByRole('form', { name: 'Create account', exact: true });
    await signup.getByLabel('First name', { exact: true }).fill('Test');
    await signup.getByLabel('Last name', { exact: true }).fill('Customer');
    await signup.locator('input[name="email"]').fill('customer@example.test');
    const password = signup.getByLabel('Password', { exact: true });
    await password.fill('test-password');
    await expect(password).toHaveAttribute('type', 'password');
    await signup.getByRole('button', { name: 'Show password', exact: true }).click();
    await expect(password).toHaveAttribute('type', 'text');
    await signup.getByRole('button', { name: 'Hide password', exact: true }).click();
    await expect(password).toHaveAttribute('type', 'password');
    const phone = signup.getByLabel('Phone number', { exact: true });
    await phone.fill('not-a-phone');
    expect(await phone.evaluate((node: HTMLInputElement) => node.validity.patternMismatch)).toBe(true);
    await signup.getByRole('button', { name: 'Create account', exact: true }).click();
    await expect(signup).toBeVisible();
    expect(state.paths).not.toContain('signup');
    await phone.clear();
    await expect(phone).toBeEmpty();
    await fits(page);
    await signup.getByRole('button', { name: 'Create account', exact: true }).click();
    await expect(page.getByText(customer.displayId, { exact: true })).toBeVisible();
    expect(state.paths).toContain('signup');
    await expect(tour).toHaveCount(0);
    await page.reload();
    await expect(page.getByText(customer.displayId, { exact: true })).toBeVisible();
    expect(state.paths).toContain('session');
    await page.getByRole('button', { name: /Khata Boi.*Open/ }).click();
    await expect(tour).toHaveCount(0);
    await page.getByLabel('Company name', { exact: true }).fill('Test shop');
    await page.getByRole('button', { name: 'Create', exact: true }).click();
    await expect(page.getByRole('combobox', { name: 'Company', exact: true })).toContainText('Test shop');
    await fits(page);
    await expect(page.getByRole('button', { name: 'Parties 0', exact: true })).toBeVisible();
    expect(pageErrors).toEqual([]);
    expect(state.data.some(value => value.operation === 'create')).toBe(true);
    expect(await page.evaluate(() => Object.values(localStorage).join(''))).not.toContain('test-password');
});
test('login and logout clear private workspace and stored central session', async ({ page }) => {
    await backend(page);
    await login(page);
    await fits(page);
    await page.getByLabel('More options', { exact: true }).click();

    // Local sign-out is synchronous; the cross-origin POST can follow its preflight later.
    const [acknowledgement] = await Promise.all([
        page.waitForResponse(response => response.url() === 'https://admin.example.test/api/v1/customer/logout'
            && response.request().method() === 'POST'),
        (async () => {
            await page.getByRole('button', { name: 'Log out', exact: true }).click();
            await expect(page.getByText(customer.displayId, { exact: true })).toHaveCount(0);
            expect(await page.evaluate(() => localStorage.getItem('orbis.central.customer.v1'))).toBeNull();
        })(),
    ]);
    expect(acknowledgement.ok()).toBe(true);
    expect(acknowledgement.request().headers().authorization).toBe('Bearer test.access');
    expect(await acknowledgement.json()).toEqual({ signedOut: true });

    await page.reload();
    await expect(page.getByRole('button', { name: 'Get started →', exact: true })).toBeVisible();
    await expect(page.getByText(customer.displayId, { exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('orbis.central.customer.v1'))).toBeNull();
});
test('expired server session cannot reopen the financial workspace', async ({ page }) => {
    const state = await backend(page);
    await login(page);
    state.revoked = true;
    await page.reload();
    await expect(page.getByText(customer.displayId, { exact: true })).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => localStorage.getItem('orbis.central.customer.v1'))).toBeNull();
    expect(state.data).toHaveLength(0);
});
test('an expiring stored session refreshes without changing the central identity', async ({ page }) => {
    const state = await backend(page);
    await login(page);
    await page.evaluate(() => {
        const key = 'orbis.central.customer.v1';
        const value = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, unknown>;
        value.expiresAt = 0;
        localStorage.setItem(key, JSON.stringify(value));
    });
    await page.reload();
    await expect(page.getByText(customer.displayId, { exact: true })).toBeVisible();
    expect(state.paths).toContain('refresh');
});
test('recovery link is cleaned; verified password reset uses the same central API', async ({ page }) => {
    const state = await backend(page);
    await openLogin(page);
    await page.getByRole('button', { name: 'Forgot password?', exact: true }).click();
    await page.locator('input[name="email"]').fill('customer@example.test');
    await page.getByRole('button', { name: 'Send recovery link', exact: true }).click();
    // Local browser uses HTTP; production redirect validation is covered by Admin tests.
    expect(state.paths).toContain('recover');
    await page.setViewportSize({width:800,height:1280});
    await page.goto('/?orbis_recovery=1#token_hash=' + 'a'.repeat(64) + '&type=recovery');
    await expect(page.getByRole('button', { name: 'Save password', exact: true })).toBeVisible();
    expect(page.url()).not.toContain('token_hash');
    const resetShell=page.locator('main.phone');
    await expect(resetShell).toHaveAttribute('data-view','login');
    expect((await resetShell.boundingBox())?.width).toBeGreaterThanOrEqual(768);
    const resetForm=resetShell.locator('.form');
    const previousForm=await resetForm.boundingBox();
    expect(previousForm?.width).toBeLessThanOrEqual(481);
    await page.setViewportSize({width:1280,height:800});
    await expect(resetForm).toBeVisible();
    expect((await resetForm.boundingBox())?.width).toBe(previousForm?.width);
    await page.locator('input[name="password"]').fill('changed-password');
    await fits(page);
    await page.getByRole('button', { name: 'Save password', exact: true }).click();
    await expect(page.getByText(customer.displayId, { exact: true })).toBeVisible();
    expect(state.paths).toContain('recovery');
    expect(state.paths).toContain('password');
});
test('tablet first open and Android re-entry use the existing wide sign-in layout', async ({page}, info) => {
    await page.setViewportSize({width:768,height:1024});
    await page.addInitScript(()=>{Object.assign(window,{androidBridge:{}})});
    await backend(page);
    await page.goto('/');
    await page.locator('select.lang').selectOption('en');
    const shell=page.locator('main.phone');
    const measure=()=>shell.evaluate(node=>{
        const form=node.querySelector('.form')?.getBoundingClientRect();
        const frame=node.getBoundingClientRect();
        return {width:frame.width,viewport:innerWidth,form:form?.width??0,
            offset:form ? Math.abs(form.x+form.width/2-frame.x-frame.width/2) : 0};
    });
    await expect(page.getByRole('button',{name:'Get started →',exact:true})).toBeVisible();
    expect((await measure()).width).toBeGreaterThanOrEqual(736);
    await page.getByRole('button',{name:'Get started →',exact:true}).press('Enter');
    await expect(page.getByRole('form',{name:'Log in',exact:true})).toBeVisible();
    expect((await measure()).form).toBeLessThanOrEqual(481);
    await page.getByRole('button',{name:'Create account',exact:true}).click();
    await expect(page.getByRole('form',{name:'Create account',exact:true})).toBeVisible();
    await fits(page);
    await page.getByRole('button',{name:'Log in',exact:true}).click();
    await page.getByRole('button',{name:'Forgot password?',exact:true}).click();
    await expect(page.getByRole('form',{name:'Send recovery link',exact:true})).toBeVisible();
    await fits(page);

    // A rejected synthetic offline account hint uses the actual Android recovery
    // branch without touching a device, SQLite database, or real credential.
    await page.evaluate(()=>localStorage.setItem('orbis.khata.android.local.actor.v1','invalid-layout-fixture'));
    await page.reload();
    await page.getByRole('button',{name:'Sign in again online',exact:true}).click();
    await expect(page.getByRole('form',{name:'Log in',exact:true})).toBeVisible();
    for(const [width,height] of [[768,1024],[1024,768],[390,844]]) {
        await page.setViewportSize({width,height});
        await fits(page);
        const dimensions=await measure();
        await page.screenshot({path:info.outputPath('tablet-reentry-'+width+'.png'),animations:'disabled'});
        expect(dimensions.width).toBeGreaterThanOrEqual(width-32);
        expect(dimensions.form).toBeLessThanOrEqual(481);
        expect(dimensions.offset).toBeLessThanOrEqual(1);
    }
    await page.locator('input[name="email"]').press('Tab');
    await expect(page.locator('input[name="password"]')).toBeFocused();
});

test('shared profile save and reload preserve the central ID', async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator,'clipboard',{value:{writeText:async (value:string)=>{
        if(value!=='ORB-U-23456789') throw new Error('Unexpected ID');
    }}}));
    await page.addInitScript(() => localStorage.setItem('orbis.khata.theme.v1', 'smart'));
    await backend(page);
    await login(page);
    await page.getByLabel('More options', { exact: true }).click();
    await page.getByRole('button', { name: 'Profile', exact: true }).click();
    const profile = page.getByRole('region', { name: 'Common account profile', exact: true });
    const heading = page.getByRole('heading', { name: 'Profile', exact: true });
    await expect(heading).toBeVisible();
    await expect(profile.getByText('Personal information', { exact: true })).toBeVisible();
    await profile.getByRole('button', { name: 'Copy ORBIS ID' }).click();
    await expect(profile.getByText('Copied', { exact: true })).toBeVisible();
    await expect(profile.getByRole('button', { name: 'Link Google account' })).toHaveCount(0);
    await whiteSettings(page);
    await expect(profile.locator('.profile-summary-identity').getByText('customer@example.test', { exact: true })).toBeVisible();
    await expect(profile.getByRole('button', { name: 'Reload' })).toHaveCount(0);
    await expect(profile.locator('.profile-rows dt svg')).toHaveCount(3);
    await expect(page.getByLabel('More options', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('region', {name:'Privacy and account deletion',exact:true})).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath('account-settings.png'), fullPage: true });

    await profile.getByRole('button', {name:'Edit profile', exact:true}).click();
    await page.getByLabel('Name', { exact: true }).fill('Cancelled value');
    await page.getByRole('button', { name:'Cancel',exact:true }).click();
    await page.getByRole('button',{name:'Keep editing',exact:true}).click();
    expect(await nativeBack(page)).toBe(true);
    await page.getByRole('button',{name:'Discard changes',exact:true}).click();
    await profile.getByRole('button', {name:'Edit profile', exact:true}).click();
    await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Sample customer');
    await whiteSettings(page);
    await expect(page.getByLabel('Email address', { exact:true })).toHaveCount(0);
    await page.screenshot({path:test.info().outputPath('edit-profile.png'),fullPage:true});
    await page.getByLabel('Name', { exact: true }).fill('Updated customer');
    await page.getByLabel('Address', { exact: true }).fill('Test address');
    await page.getByRole('button', { name: 'Save profile', exact: true }).click();
    await expect(profile.getByText('Profile saved to your central account.')).toBeVisible();
    await page.reload();
    await page.getByLabel('More options', { exact: true }).click();
    await page.getByRole('button', { name: 'Profile', exact: true }).click();
    await expect(profile.getByText('Updated customer', { exact: true }).first()).toBeVisible();
    await profile.getByRole('button', { name:'Edit profile', exact: true }).click();
    await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Updated customer');
    await expect(page.getByLabel('Address', { exact: true })).toHaveValue('Test address');
    await expect(page.getByText('ORBIS ID: ' + customer.displayId, { exact: true })).toBeVisible();
    await fits(page);
});


test('workspace help supports keyboard guidance, skip and replay', async ({ page }) => {
    const state = await backend(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(() => localStorage.setItem('orbis-interactive-onboarding-v2:automatic', 'on'));
    await page.goto('/');
    const initialPicker = page.getByRole('combobox', { name: 'ভাষা নির্বাচন' });
    await expect(initialPicker).not.toHaveAttribute('data-tour-highlight');
    await expect(initialPicker).toHaveValue('');
    await expect(initialPicker).toHaveAccessibleDescription(/Choose your language/);
    await expect(initialPicker).toHaveCSS('animation-name', 'none');
    await fits(page);
    await initialPicker.selectOption('hi');
    await page.reload();
    await expect(page.getByRole('combobox', { name: 'भाषा चुनें' })).toHaveValue('hi');
    await expect(page.locator('[data-tour-highlight]')).toHaveCount(0);
    await page.locator('.actions button.primary').click();
    await expect(page.locator('main')).toHaveAttribute('data-view', 'login');
    await expect(page.locator('.orbis-tour-panel, [data-tour-highlight]')).toHaveCount(0);
    expect(await nativeBack(page)).toBe(true);
    await expect(page.locator('main')).toHaveAttribute('data-view', 'welcome');
    await expect(page.getByRole('combobox', { name: 'भाषा चुनें' })).toHaveValue('hi');
    await expect(page.locator('.orbis-tour-panel, [data-tour-highlight]')).toHaveCount(0);
    await page.locator('select.lang').selectOption('en');
    await page.getByRole('button', { name: 'Get started →', exact: true }).click();
    const panel = page.getByRole('complementary');
    await expect(panel).toHaveCount(0);
    await expect(page.locator('[data-tour-highlight]')).toHaveCount(0);
    await page.locator('input[name="email"]').fill('customer@example.test');
    await page.locator('input[name="password"]').fill('test-password');
    await page.getByRole('button', { name: 'Log in', exact: true }).click();
    await expect(page.locator('main')).toHaveAttribute('data-view', 'workspace');
    await expect(panel).toHaveCount(0);
    const help = async () => {
        await page.getByLabel('More options', { exact: true }).click();
        await page.getByRole('button', { name: 'Help & Tutorials', exact: true }).click();
    };
    const toggle = page.getByRole('switch', { name: 'Tutorials' });
    const launcher = page.getByRole('button', { name: 'Choose a module guide', exact: true });
    await help();
    await expect(toggle).not.toBeChecked();
    await expect(launcher).toBeDisabled();
    await expect(toggle).toHaveCSS('appearance', 'none');
    const switchBox = await toggle.boundingBox();
    expect(switchBox).not.toBeNull();
    expect(switchBox!.width).toBeGreaterThan(switchBox!.height);
    await toggle.focus();
    await page.keyboard.press('Space');
    await expect(toggle).toBeChecked();
    await expect(panel).toHaveCount(0);
    await fits(page);
    await page.screenshot({ path: test.info().outputPath('help-tutorial-switch.png'), fullPage: true });
    await launcher.click();
    await expect(panel).toHaveAccessibleName('Choose a module guide');
    await expect(panel).toContainText('Choose any available module that fits your needs.');
    await expect(page.locator('.modules')).toHaveAttribute('data-tour-highlight', '');
    await panel.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(page.locator('.workspace-header [data-tour-highlight]')).toBeVisible();
    await panel.getByRole('button', { name: 'Previous step', exact: true }).click();
    await expect(panel.getByText('Step 1 of 2.', { exact: true })).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('workspace-tutorial.png'), fullPage: true });
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-tour-highlight], .orbis-tour-panel, .orbis-tour-offer')).toHaveCount(0);
    await page.reload();
    await expect(panel).toHaveCount(0);

    await help();
    await expect(toggle).toBeChecked();
    await launcher.click();
    await panel.getByRole('button', { name: 'Next', exact: true }).click();
    await panel.getByRole('button', { name: 'Finish', exact: true }).click();
    await expect(page.locator('[data-tour-highlight], .orbis-tour-panel, .orbis-tour-offer')).toHaveCount(0);
    await page.getByRole('button', { name: /Khata Boi.*Open/ }).click();
    await expect(panel).toHaveCount(0);
    await help();
    await page.getByRole('button', { name: 'Khata guide', exact: true }).click();
    await expect(panel).toHaveAccessibleName('Khata guide');
    await expect(panel).toHaveCSS('position', 'static');
    await expect(panel).toHaveCSS('background-color', 'rgb(247, 250, 255)');
    await expect(panel).toHaveCSS('max-inline-size', '480px');
    await expect(panel).toHaveCSS('overflow-wrap', 'anywhere');
    await expect(panel).toHaveCSS('border-top-width', '1px');
    const panelBox = await panel.boundingBox();
    expect(panelBox).not.toBeNull();
    expect(panelBox!.width).toBeLessThanOrEqual(480);
    expect(panelBox!.x).toBeGreaterThanOrEqual(0);
    expect(panelBox!.x + panelBox!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    await expect(panel.getByRole('heading')).toBeFocused();
    await expect(panel.getByRole('button', { name: 'Previous step', exact: true })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Back', exact: true })).toHaveCount(1);

    const newCompany = page.getByLabel('Company name', { exact: true });
    await expect(newCompany.locator('xpath=ancestor::form')).toHaveAttribute('data-tour-highlight', '');
    await newCompany.fill('Tutorial fixture shop');
    await page.getByRole('button', { name: 'Create', exact: true }).click();
    const company = page.getByRole('combobox', { name: 'Company', exact: true });
    await expect(company).toContainText('Tutorial fixture shop');
    await expect(company).toHaveAttribute('data-tour-highlight', '');
    await panel.getByRole('button', { name: 'Next', exact: true }).click();
    const bills = page.locator('[data-tour-bills]');
    await expect(bills).toHaveAttribute('data-tour-highlight', '');
    await bills.click();
    await expect(page.getByRole('button', { name: 'Sales invoice' })).toBeVisible();
    await panel.getByRole('button', { name: 'Next', exact: true }).click();
    await page.getByRole('button', { name: 'Sales invoice' }).click();
    await expect(page.getByRole('button', { name: 'Review bill' })).toHaveAttribute('data-tour-highlight', '');
    await panel.getByRole('button', { name: 'Finish', exact: true }).click();
    await expect(page.locator('[data-tour-highlight], .orbis-tour-panel, .orbis-tour-offer')).toHaveCount(0);
    expect(state.data.filter(row => row.operation === 'create')).toHaveLength(1);
    await page.reload();
    await expect(panel).toHaveCount(0);
    await page.getByLabel('More options', { exact: true }).click();
    await page.getByRole('button', { name: 'Main home', exact: true }).click();
    await page.getByRole('button', { name: /Khata Boi.*Open/ }).click();
    await expect(panel).toHaveCount(0);
    await help();
    await page.getByRole('button', { name: 'Khata guide', exact: true }).click();
    await expect(panel).toHaveAccessibleName('Khata guide');
    await expect(panel).toContainText('Choose an existing company.');
    // Another tab disabling this preference must tear down the running guide immediately.
    await page.evaluate(() => {
        const key = 'orbis-interactive-onboarding-v3:manual';
        localStorage.setItem(key, 'off');
        dispatchEvent(new StorageEvent('storage', { key, storageArea: localStorage }));
    });
    await expect(page.locator('[data-tour-highlight], .orbis-tour-panel, .orbis-tour-offer')).toHaveCount(0);
    await help();
    await expect(toggle).not.toBeChecked();
    await expect(page.getByRole('button', { name: 'Khata guide', exact: true })).toBeDisabled();

});

test('each module stays quiet until its own guide is manually opened', async ({ page }) => {
    const state = await backend(page);
    const publicHeaders = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'GET,POST,OPTIONS' };
    await page.route('https://data.example.test/orbis-lottery-live', route => {
        expect(route.request().method()).toBe('GET');
        expect(route.request().headers().authorization).toBeUndefined();
        return route.fulfill({ headers: publicHeaders, json: { date: '2026-12-07', slot: '8pm', video: null } });
    });
    await page.route('https://data.example.test/orbis-lottery-ticket/document', route => {
        const request = route.request();
        if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: publicHeaders });
        expect(request.headers().authorization).toBeUndefined();
        const { date, slot } = request.postDataJSON();
        return route.fulfill({ headers: publicHeaders, json: { date, slot, sambadUrl: null } });
    });
    await page.route('https://raw.githubusercontent.com/**/documents.json', route =>
        route.fulfill({ headers: publicHeaders, json: { schema: 1, documents: [] } }));

    await login(page);
    const panel = page.getByRole('complementary');
    await page.getByLabel('More options', { exact: true }).click();
    await page.getByRole('button', { name: 'Help & Tutorials', exact: true }).click();
    await page.getByRole('switch', { name: 'Tutorials' }).check();
    await page.getByRole('button', { name: 'Back', exact: true }).click();

    for (const [module, title] of [
        ['customer', 'Customer View guide'],
        ['results', 'Lottery Results guide'],
        ['lottery', 'Lottery accounts guide'],
    ] as const) {
        const moduleButton = page.locator(`[data-workspace-card="${module}"] button.module`);
        await moduleButton.click();
        await expect(panel).toHaveCount(0);
        await page.getByLabel('More options', { exact: true }).click();
        await page.getByRole('button', { name: 'Help & Tutorials', exact: true }).click();
        await page.getByRole('button', { name: title, exact: true }).click();
        await expect(panel).toHaveAccessibleName(title);
        await expect(panel.getByText('Step 1 of 3.', { exact: true })).toBeVisible();
        if (module === 'results') {
            await page.emulateMedia({reducedMotion:'no-preference'});
            await panel.getByRole('button',{name:'Next'}).click();
            const target = page.locator('.ticket-search[data-tour-highlight]');
            await expect(target).toHaveCount(1);
            const fillPhase = async (ms: number) => {
                await target.evaluate((element,time) => {
                    const animation = element.getAnimations()[0];
                    animation.pause();
                    animation.currentTime = time;
                }, ms);
                return target.screenshot({scale:'css', path:test.info().outputPath('ticket-fill-' + ms + '.png')});
            };
            const quiet = await interiorPixels(page,await fillPhase(0));
            const bright = await interiorPixels(page,await fillPhase(900));
            const changed = quiet.filter((pixel,i) => pixel.some((value,j) => Math.abs(value-bright[i][j]) > 12));
            expect(changed.length).toBeGreaterThanOrEqual(4);
            await page.emulateMedia({reducedMotion:'reduce'});
            await expect(target).toHaveCSS('animation-name','none');
            await expect(target).toHaveCSS('box-shadow',/inset/u);
        }
        await fits(page);
        const handled = await panel.getByRole('heading').evaluate(node => {
            (node as HTMLElement).focus();
            return !window.dispatchEvent(new Event('orbis-native-back', { cancelable: true }));
        });
        expect(handled).toBe(true);
        await expect(page.locator('[data-tour-highlight], .orbis-tour-panel, .orbis-tour-offer')).toHaveCount(0);
        await page.getByLabel('More options', { exact: true }).click();
        await page.getByRole('button', { name: 'Main home', exact: true }).click();
        await moduleButton.click();
        await expect(panel).toHaveCount(0);
        await page.getByLabel('More options', { exact: true }).click();
        await page.getByRole('button', { name: 'Main home', exact: true }).click();
    }
    expect(state.data.some(row => row.operation === 'create')).toBe(false);
});

test('main menu has one ordered route per settings page', async ({ page }) => {
    await backend(page);
    await login(page);
    const menu = page.getByLabel('More options', { exact: true });
    const names = ['Profile', 'Switch account', 'Security & sign-in', 'Backup & Restore',
        'Synchronization', 'Appearance', 'About ORBIS', 'Help & Tutorials', 'Log out'];
    await menu.click();
    const panel = page.locator('.workspace-app-menu .workspace-menu-panel');
    const bounds = (await panel.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
    await expect(panel.getByRole('button')).toHaveCount(names.length);
    for (const [index, name] of names.entries()) {
        await expect(panel.getByRole('button').nth(index)).toHaveAccessibleName(name);
    }
    const version = panel.locator(':scope > :last-child');
    await expect(version).toHaveText(/^Version: /);
    await expect(version).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: test.info().outputPath('v18-main-menu.png') });
    await page.keyboard.press('Escape');
    await expect(menu).toBeFocused();
    for (const name of names.slice(1, -1)) {
        await menu.click();
        await panel.getByRole('button', { name, exact: true }).click();
        await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
        await expect(menu).toHaveCount(0);
        if (name === 'Security & sign-in') {
            await expect(page.getByRole('heading', { name: 'Linked Google accounts' })).toBeVisible();
            await expect(page.getByText('The linked account list cannot be verified here yet.')).toBeVisible();
            await expect(page.locator('input[type="password"]')).toHaveCount(0);
            await whiteSettings(page);
            await page.screenshot({path:test.info().outputPath('security-unverified.png'),fullPage:true});
        }
        if (name === 'Backup & Restore') {
            await expect(page.getByText('Encrypted Drive backup is available in the Android app.')).toBeVisible();
            await page.screenshot({ path: test.info().outputPath('v18-backup-web.png') });
        }
        if (name === 'About ORBIS') {
            const privacy = page.getByRole('region', { name: 'Privacy and account deletion', exact: true });
            await expect(privacy.getByRole('link', { name: 'Request account/data deletion' })).toHaveAttribute('href', 'https://orbis-khata.onrender.com/delete-account.html');
            await expect(privacy.getByRole('link', { name: 'Compose deletion request' })).toHaveAttribute('href', /^mailto:orbisaideveloper@gmail.com/);
            await expect(privacy).toContainText('Opening email does not submit or complete deletion');
        }
        await fits(page);
        await page.getByRole('button', { name: 'Back', exact: true }).click();
        await expect(menu).toBeVisible();
    }
});

test('Android backup screens gate actions on verified Drive permission', async ({ page }) => {
    // Browser fixture only: simulate Android and the provider transport, not the real plugin or a device restore.
    await page.route('**/src/daily-ledger/availability.ts*',route=>route.fulfill({
        contentType:'text/javascript',body:'export const dailyLedgerEnabled=()=>Boolean(window.androidBridge); export const dailyLedgerWebEntry=()=>false;',
    }));
    await page.route('**/src/native-local/daily-drive-workflow.ts*',route=>route.fulfill({
        contentType:'text/javascript',body:`
          export function nativeDailyDriveWorkflow() {
            return {
              async history() { return {email:'backup@example.test',files:[{id:'daily-fixture',createdTime:'2026-12-01T12:02:00Z',size:'4000'}]}; },
              async preview(id,email) { if(id!=='daily-fixture'||email!=='backup@example.test') throw Error('wrong archive'); return {email,preview:{toRestore:2,newerLocalRows:1}}; },
              async confirmRestore() { window.dailyFixtureRestored=true; },
              cancelRestore() {},
            };
          }
        `,
    }));
    await page.addInitScript(() => {
        Object.assign(window, {
            Capacitor: {
                PluginHeaders: [{ name: 'OrbisDrive', methods: [{ name: 'authorize', rtype: 'promise' }] }],
                nativePromise: async (plugin: string, method: string) => {
                    if (plugin !== 'OrbisDrive' || method !== 'authorize') throw new Error('Unsupported fixture plugin');
                    return { token: 'fixture-drive-token' };
                },
            },
        });
    });
    await backend(page);
    let about = 0, history = 0;
    await page.route('https://www.googleapis.com/drive/v3/**', async route => {
        const req = route.request();
        const headers = { 'access-control-allow-origin': 'http://127.0.0.1:4187', 'access-control-allow-methods': 'GET,OPTIONS', 'access-control-allow-headers': 'authorization' };
        if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
        expect(req.headers().authorization).toBe('Bearer fixture-drive-token');
        if (new URL(req.url()).pathname.endsWith('/about')) {
            about++;
            return route.fulfill({ headers, json: { user: { emailAddress: 'backup@example.test' } } });
        }
        history++;
        return route.fulfill({ headers, status: history === 1 ? 503 : 200, json: { files: [{id:'finance-fixture',createdTime:'2026-12-01T12:00:00Z',size:'3000'}] } });
    });
    await login(page);
    await page.evaluate(() => Object.assign(window,{androidBridge:{}}));
    await page.getByLabel('More options', { exact: true }).click();
    await page.getByRole('button', { name: 'Backup & Restore', exact: true }).click();
    await expect(page.getByRole('switch', { name: 'Automatic backup' })).toBeChecked();
    await expect(page.getByRole('button', { name: 'Back up now' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Backup history' })).toBeDisabled();
    expect(about).toBe(0);
    await whiteSettings(page);
    await page.screenshot({path:test.info().outputPath('backup-disconnected.png'),fullPage:true});
    await page.getByRole('switch', { name: 'Automatic backup' }).uncheck();
    await page.getByRole('button', { name: 'Connect Google Drive' }).click();
    await expect(page.getByText('Drive authorization verified')).toBeVisible();
    await whiteSettings(page);
    await expect(page.locator('.settings-switch-line .orbis-guide-switch')).toHaveCSS('align-items','center');
    await expect(page.getByRole('button', { name: 'Back up now' })).toHaveCSS('background-color','rgb(25, 52, 81)');
    await expect(page.getByRole('button', { name: 'Legacy local-file recovery' })).toBeHidden();
    await page.getByText('Advanced recovery', { exact:true }).click();
    await page.getByRole('button', { name: 'Legacy local-file recovery' }).click();
    await expect(page.getByRole('heading', { name: 'Legacy local-file recovery' })).toBeVisible();
    expect(await nativeBack(page)).toBe(true);
    await expect(page.getByRole('heading', { name: 'Backup & Restore' })).toBeVisible();
    await page.screenshot({path:test.info().outputPath('backup-and-restore.png'),fullPage:true});
    await expect(page.getByRole('switch', { name: 'Automatic backup' })).not.toBeChecked();
    await page.getByRole('button', { name: 'Backup history' }).click();
    await expect(page.getByRole('heading', { name: 'Backup history' })).toBeVisible();
    await expect(page.getByText(/Some backup history could not be read/u)).toBeVisible();
    await page.getByRole('button', { name: 'Retry backup history' }).click();
    const finance=page.getByRole('button',{name:/Khata and Lottery/u});
    const ledger=page.getByRole('button',{name:/Daily Ledger/u});
    await expect(finance).toBeVisible();
    await expect(ledger).toBeVisible();
    await whiteSettings(page);
    await page.screenshot({path:test.info().outputPath('backup-history.png'),fullPage:true});
    await page.getByRole('button', { name: 'Back to Backup & Restore' }).click();
    await page.getByRole('button', { name: 'Restore backup' }).click();
    await expect(page.getByRole('heading', { name: 'Restore backup' })).toBeVisible();
    await whiteSettings(page);
    await page.screenshot({path:test.info().outputPath('restore-backup.png'),fullPage:true});
    await expect(page.getByRole('button', { name: 'Preview backup' })).toBeVisible();
    await page.getByRole('button', { name: 'Choose an older backup' }).click();
    await expect(page.getByRole('heading', { name: 'Backup history' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Restore data' })).toHaveCount(0);
    await ledger.click();
    await expect(page.getByText(/Records to restore · 2/u)).toBeVisible();
    expect(await page.evaluate(()=>Boolean((window as Window & {dailyFixtureRestored?:boolean}).dailyFixtureRestored))).toBe(false);
    await page.getByRole('button',{name:'Cancel',exact:true}).click();
    await ledger.click();
    await page.getByRole('button',{name:'Restore Daily Ledger',exact:true}).click();
    await expect(page.getByText('Daily Ledger restored.')).toBeVisible();
    await page.getByRole('button', { name: 'Preview latest Daily Ledger backup' }).click();
    await expect(page.getByText(/Records to restore · 2/u)).toBeVisible();
    await expect(page.getByText(/Newer local records will be kept · 1/u)).toBeVisible();
    await fits(page);
});

test('security settings set and change passwords separately from legacy recovery',async({page})=>{
    await page.addInitScript(()=>{
        Object.assign(window,{google:{accounts:{id:{
            initialize(input:{callback:(value:{credential:string})=>void}){
                Object.assign(window,{fixtureGoogleCallback:input.callback});
            },
            renderButton(target:HTMLElement){
                const button=document.createElement('button');
                button.textContent='Confirm linked Google account';
                button.onclick=()=>{
                    (window as Window & {fixtureGoogleCallback?:(value:{credential:string})=>void}).fixtureGoogleCallback?.({credential:'fixture-google-token'});
                };
                target.replaceChildren(button);
            },
        }}}});
    });
    const state=await backend(page,{passwordSet:false});
    await login(page);
    await page.getByLabel('More options',{exact:true}).click();
    await page.getByRole('button',{name:'Security & sign-in',exact:true}).click();
    await expect(page.getByText('linked@example.test',{exact:true})).toBeVisible();
    await expect(page.getByRole('switch',{name:'App Lock'})).toBeDisabled();
    await whiteSettings(page);
    await page.screenshot({path:test.info().outputPath('security-settings.png'),fullPage:true});
    await page.getByRole('button',{name:'Sign in with another Google account',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Switch account',exact:true})).toBeVisible();
    expect(state.paths).not.toContain('logout');
    await page.getByRole('button',{name:'Back',exact:true}).click();
    await page.getByRole('button',{name:'Set Password',exact:true}).click();
    await expect(page.getByLabel('New password',{exact:true})).toBeDisabled();
    await page.getByRole('button',{name:'Verify with Google',exact:true}).click();
    await page.getByRole('button',{name:'Confirm linked Google account',exact:true}).click();
    await expect(page.getByText(/Google confirmation received/u)).toBeVisible();
    await page.getByLabel('New password',{exact:true}).fill('new-fixture-password');
    await page.getByLabel('Confirm new password',{exact:true}).fill('new-fixture-password');
    await page.getByRole('button',{name:'Show passwords',exact:true}).click();
    await expect(page.getByLabel('New password',{exact:true})).toHaveAttribute('type','text');
    await page.getByRole('button',{name:'Show passwords',exact:true}).click();
    await whiteSettings(page);
    await page.screenshot({path:test.info().outputPath('set-password.png'),fullPage:true});
    await page.getByRole('button',{name:'Set Password',exact:true}).click();
    await expect(page.getByText('Password saved.',{exact:true})).toBeVisible();
    await page.getByRole('button',{name:'Change Password',exact:true}).click();
    await page.getByRole('button',{name:'Back to Security & sign-in',exact:true}).click();
    await page.getByRole('button',{name:'Change Password',exact:true}).click();
    await page.getByRole('button',{name:'Forgot password?',exact:true}).click();
    await expect(page.getByRole('form',{name:'Send recovery link'})).toBeVisible();
    await page.getByRole('button',{name:'Back to Password',exact:true}).click();
    await page.getByRole('button',{name:'Forgot password?',exact:true}).click();
    expect(await nativeBack(page)).toBe(true);
    await page.getByLabel('Current password',{exact:true}).fill('old-fixture-password');
    await page.getByLabel('New password',{exact:true}).fill('new-fixture-password');
    await page.getByLabel('Confirm new password',{exact:true}).fill('new-fixture-password');
    await fits(page);
    await page.getByRole('button',{name:'Save Password',exact:true}).click();
    await expect(page.getByText('Password saved.',{exact:true})).toBeVisible();
    expect(state.passwordPosts).toEqual(['set','change']);
    expect(state.paths).not.toContain('recovery');
    expect(state.paths).not.toContain('password');
});

test('account switch clears the first ORBIS identity before the second account opens',async({page})=>{
    await page.addInitScript(()=>{
        Object.assign(window,{google:{accounts:{id:{
            initialize(input:{callback:(value:{credential:string})=>void}){
                Object.assign(window,{fixtureSwitchCallback:input.callback});
            },
            renderButton(target:HTMLElement){
                const button=document.createElement('button');
                button.textContent='Choose other Gmail';
                button.onclick=()=> (window as Window & {fixtureSwitchCallback?:(value:{credential:string})=>void})
                    .fixtureSwitchCallback?.({credential:'second-google-fixture'});
                target.replaceChildren(button);
            },
        }}}});
    });
    await backend(page,undefined,['Bearer test.access','Bearer fixture.second']);
    const second={orbisIdentityId:'22222222-2222-7222-8222-222222222222',displayId:'ORB-U-ABCDEFGH'};
    const headers={'access-control-allow-origin':'http://127.0.0.1:4187','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'authorization,content-type'};
    let logsOut=0,secondSignIn=0;
    await page.route('https://admin.example.test/api/v1/customer/google/challenge',async route=>{
        const req=route.request();
        if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
        expect(req.headers().authorization).toBeUndefined();
        return route.fulfill({headers,json:{nonce:'m'.repeat(43),nonceDigest:'b'.repeat(64),clientId:'123-fixture.apps.googleusercontent.com'}});
    });
    await page.route('https://admin.example.test/api/v1/customer/google',async route=>{
        const req=route.request();
        if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
        expect(req.headers().authorization).toBeUndefined();
        expect(req.postDataJSON()).toEqual({nonce:'m'.repeat(43),idToken:'second-google-fixture'});
        expect(logsOut).toBe(1);
        secondSignIn++;
        return route.fulfill({headers,json:{...session,customer:second,session:{...session.session,accessToken:'fixture.second'}}});
    });
    await page.route('https://admin.example.test/api/v1/customer/logout',async route=>{
        const req=route.request();
        if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
        expect(req.headers().authorization).toBe('Bearer test.access');
        logsOut++;
        return route.fulfill({headers,json:{signedOut:true}});
    });
    await login(page);
    await page.getByLabel('More options',{exact:true}).click();
    await page.getByRole('button',{name:'Switch account',exact:true}).click();
    await page.getByRole('button',{name:'Sign in to another account',exact:true}).click();
    await expect(page.getByRole('form',{name:'Log in',exact:true})).toBeVisible();
    await expect(page.getByText(customer.displayId,{exact:true})).toHaveCount(0);
    await page.getByRole('button',{name:'Choose other Gmail',exact:true}).click();
    await expect(page.getByText(second.displayId,{exact:true})).toBeVisible();
    await expect(page.getByText(customer.displayId,{exact:true})).toHaveCount(0);
    expect(secondSignIn).toBe(1);
});

test('flat profile and security fit Bengali and Hindi at enlarged tablet text', async ({ page }) => {
    await page.setViewportSize({width:768,height:900});
    await page.addInitScript(() => localStorage.setItem('orbis.khata.theme.v1','smart'));
    await backend(page,{passwordSet:true});
    await login(page);
    await page.addStyleTag({content:'html { font-size: 125%; }'});
    for (const [language,profile,security,edit] of [
        ['bn','প্রোফাইল','নিরাপত্তা ও সাইন-ইন','প্রোফাইল সম্পাদনা করুন'],
        ['hi','प्रोफ़ाइल','सुरक्षा और साइन-इन','प्रोफ़ाइल संपादित करें'],
    ] as const) {
        await page.locator('.workspace-header select').selectOption(language);
        const menu = page.locator('.workspace-app-menu');
        const open = (name: string) => menu.getByRole('button',{name,exact:true}).click();
        await menu.locator('summary').click();
        await open(profile);
        await whiteSettings(page);
        await page.getByRole('button',{name:edit}).click();
        await whiteSettings(page);
        await page.screenshot({path:test.info().outputPath('edit-profile-tablet-'+language+'.png'),fullPage:true});
        expect(await nativeBack(page)).toBe(true);
        await page.locator('.settings-header .back').click();
        await menu.locator('summary').click();
        await open(security);
        await whiteSettings(page);
        await expect(page.getByText('linked@example.test',{exact:true})).toBeVisible();
        await page.locator('.settings-header .back').click();
    }
});

type ReceiptFixture = {revision:string;entry:Entry;categoryId?:string};
function dailyFixture(businessAccounts=false) {
    const personId='4e7fa555-3457-4cb6-b362-df8dbee4bf95', categoryId='ee915555-3457-4cb6-b362-df8dbee4bf95';
    const command=(id:string,date:string)=>({version:1 as const,id,date,note:''});
    const source:Command[]=[
        {...command('01755555-3457-4cb6-b362-df8dbee4bf95','2026-11-30'),kind:'opening',wallet:'cash',amountMinor:'100000',note:'Fixture opening balance'},
        {...command(personId,'2026-11-30'),kind:'person',name:'Fixture Person'},
        {...command('02755555-3457-4cb6-b362-df8dbee4bf95','2026-12-01'),kind:'income',wallet:'cash',amountMinor:'80000'},
        {...command('03755555-3457-4cb6-b362-df8dbee4bf95','2026-12-02'),kind:'expense',wallet:'cash',amountMinor:'65000',category:'food',categoryLabel:'Fixture groceries'},
        {...command('04755555-3457-4cb6-b362-df8dbee4bf95','2026-12-03'),kind:'lend',wallet:'cash',amountMinor:'10000',personId},
        {...command('05755555-3457-4cb6-b362-df8dbee4bf95','2026-12-04'),kind:'borrow',wallet:'cash',amountMinor:'3000',personId},
    ];
    const records:ReceiptFixture[]=source.map((row,i)=>({revision:String(i+1),entry:post(row),...(i===3?{categoryId}:{})}));
    const before=structuredClone(records);
    const writes:Command[]=[];
    let loseNextReceipt = false;
    return { before, records, writes, personId,
        loseNextBusinessReceipt() { loseNextReceipt = true; },
        dropReceipt(input: Record<string, unknown>) {
            const next = input.action === 'savePartyCorrection' ? input.replacement : input.command;
            if (!loseNextReceipt || (next as Command | undefined)?.kind !== 'businessCash') return false;
            loseNextReceipt = false;
            return true;
        },
        answer(input:Record<string,unknown>) {
        if (input.action==='list') return {records,through:String(records.length),nextCursor:null,categoryMaster:true,atomicTransactionCorrection:true,atomicPartyCorrection:true,businessAccounts};
        if (input.action==='categoryList') return {version:1,records:[{id:categoryId,name:'Fixture groceries',parentId:null,revision:1,retired:false}]};
        function append(next:Command, atomic=false) {
            expect(next).not.toHaveProperty('shellContext');
            expect(records.some(row=>row.entry.command.id===next.id)).toBe(false);
            assertBusinessReferences(next,records.map(row=>row.entry),atomic);
            const target=next.kind==='loanRepay'?next.obligationId:next.kind==='reversal'?next.originalId:undefined;
            const row={revision:String(records.length+1),entry:post(next,records.find(r=>r.entry.command.id===target)?.entry)};
            writes.push(next);
            records.push(row);
            return row;
        }
        if (businessAccounts && input.action==='savePartyCorrection') {
            append(input.reversal as Command,true);
            return append(input.replacement as Command,true);
        }
        expect(input.action).toBe('save');
        return append(input.command as Command);
    }};
}
async function openDailyShell(page:Page,business=false) {
    const daily=dailyFixture(business);
    await backend(page,undefined,undefined,daily);
    await page.clock.setFixedTime(new Date('2026-12-08T06:30:00Z'));
    await page.route(/https:\/\/data\.example\.test\/orbis-lottery-(live|ticket\/document)(?:\?.*)?$/u,route=>route.fulfill({
        headers:{'access-control-allow-origin':'*','access-control-allow-headers':'content-type','access-control-allow-methods':'GET,POST,OPTIONS'},
        json:{data:null},
    }));
    await page.route('**/src/daily-ledger/availability.ts*',route=>route.fulfill({
        contentType:'text/javascript',body:'export const dailyLedgerEnabled=()=>false; export const dailyLedgerWebEntry=owner=>Boolean(owner);',
    }));
    await login(page);
    await page.getByRole('button',{name:/Daily accounts.*Open|Daily Ledger.*Open/i}).click();
    const tour=page.getByRole('complementary',{name:'Daily Ledger guide'});
    await expect(tour).toHaveCount(0);
    await expect(page.locator('.ms-cash')).toHaveText('₹1,080.00');
    return daily;
}

test('Daily Ledger approved shell: real routes, period and safe shortcuts', async ({page},info) => {
    const daily=await openDailyShell(page);
    const shell=page.locator('.module-shell'), bar=shell.getByRole('navigation'), main=page.locator('main.phone');
    await expect(shell.locator('.ms-card')).toHaveCount(3);
    for(const item of [page.locator('body'),main,shell]) {
        await expect(item).toHaveCSS('background-color','rgb(255, 255, 255)');
        await expect(item).toHaveCSS('background-image','none');
    }
    await expect(main).toHaveCSS('border-top-width','0px');
    await expect(main).toHaveCSS('border-top-left-radius','0px');
    await expect(main).toHaveCSS('box-shadow','none');
    await expect(shell.getByRole('button',{name:'Monthly',exact:true})).toHaveAttribute('aria-pressed','true');
    const geometry=await page.evaluate(()=>{
        const box=(s:string)=>{const r=document.querySelector(s)!.getBoundingClientRect();return [r.x,r.y,r.width,r.height]};
        return {header:box('.ms-header'),title:box('.ms-header h1'),toolbar:box('.ms-toolbar'),period:box('.ms-period'),
            summary:box('.ms-summary'),card:box('.ms-card'),bottom:box('.ms-bottom'),height:innerHeight};
    });
    expect(Math.abs(geometry.header[0]+geometry.header[2]/2-geometry.title[0]-geometry.title[2]/2)).toBeLessThan(1);
    expect(Math.abs(geometry.bottom[1]+geometry.bottom[3]-geometry.height)).toBeLessThan(2);
    await fits(page);
    writeFileSync(info.outputPath('approved-shell-geometry.json'),JSON.stringify(geometry,null,2));
    await page.screenshot({scale:'css',path:info.outputPath('approved-shell-home.png')});
    await shell.getByRole('button',{name:'Previous month'}).click();
    await expect(shell.locator('.ms-cash')).toHaveText('₹1,000.00');
    await shell.getByRole('button',{name:'Next month'}).click();
    await shell.getByRole('button',{name:/^Select month,/}).click();
    await page.getByRole('dialog').locator('[name=start]').fill('2026-12');
    await page.getByRole('dialog').getByRole('button',{name:'Apply'}).click();
    await shell.getByRole('button',{name:'Date range',exact:true}).click();
    await shell.getByRole('button',{name:/^Date range,/}).click();
    const dates=page.getByRole('dialog');
    await dates.locator('[name=start]').fill('2026-12-02');
    await dates.locator('[name=end]').fill('2026-12-04');
    await dates.getByRole('button',{name:'Apply',exact:true}).click();
    await expect(shell.locator('.ms-metric').filter({hasText:'Money in'}).locator('dd')).toHaveText('₹0.00');
    await expect(shell.locator('.ms-metric').filter({hasText:'Money out'}).locator('dd')).toHaveText('₹650.00');
    await shell.getByRole('button',{name:'Monthly',exact:true}).click();
    await shell.locator('.ms-card').nth(0).click();
    await expect(page.locator('.daily-budget-dashboard')).toBeVisible();
    const fixed=await bar.boundingBox();
    expect(await shell.locator('.ms-scroll').evaluate(e=>{e.scrollTop=e.scrollHeight;return e.scrollTop})).toBeGreaterThan(0);
    expect(await bar.boundingBox()).toEqual(fixed);
    await bar.getByRole('button',{name:'Reports',exact:true}).click();
    await expect(bar.getByRole('button',{name:'Reports',exact:true})).toHaveAttribute('aria-current','page');
    await page.evaluate(()=>window.dispatchEvent(new Event('orbis-native-back',{cancelable:true})));
    await expect(page.locator('.daily-budget-dashboard')).toBeVisible();
    await shell.getByRole('button',{name:'Back',exact:true}).click();
    await expect(shell.locator('.ms-card')).toHaveCount(3);
    await shell.getByRole('button',{name:'Open navigation'}).click();
    const menu=page.getByRole('dialog');
    await expect(menu.locator('details')).toHaveCount(3);
    await expect(menu.getByRole('button',{name:/Backup & Restore/})).toBeVisible();
    await expect(menu.getByRole('button',{name:/Help & Tutorials/})).toBeVisible();
    const budget=menu.locator('summary').filter({hasText:/^Monthly Budget$/}).locator('..');
    await expect(menu.locator('details[open]')).toHaveCount(0);
    await expect(menu.getByRole('button',{name:/Home/})).toHaveCount(0);
    await expect(budget.getByRole('button',{name:'Budget overview'})).toBeHidden();
    await budget.locator('summary').press('Enter');
    await expect(budget.getByRole('button',{name:'Budget overview'})).toBeVisible();
    await budget.locator('summary').press('Enter');
    await menu.getByRole('button',{name:'Close',exact:true}).focus();
    await menu.getByRole('button',{name:'Close',exact:true}).evaluate(e=>(e as HTMLElement).blur());
    await page.screenshot({scale:'css',path:info.outputPath('approved-shell-menu.png')});
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await shell.getByRole('button',{name:'Open navigation'}).click();
    await expect(menu).toBeVisible();
    // Exercise native light-dismiss without attaching pointer listeners to the dialog.
    await page.mouse.click(page.viewportSize()!.width-4,100);
    await expect(menu).toHaveCount(0);
    await shell.getByRole('button',{name:'Open navigation'}).click();
    await page.getByRole('dialog').getByText('Monthly Budget',{exact:true}).click();
    await page.getByRole('dialog').getByRole('button',{name:'Savings',exact:true}).click();
    await expect(shell.locator('.daily-savings-overview')).toBeVisible();
    await shell.getByRole('button',{name:'Back',exact:true}).click();
    await expect(shell.locator('.ms-card')).toHaveCount(3);
    await shell.getByRole('button',{name:'Open navigation'}).click();
    await page.getByRole('dialog').getByRole('button',{name:/Backup & Restore/}).click();
    await expect(main).toHaveAttribute('data-view','drive-backup');
    await page.goBack();
    await expect(shell.locator('.ms-card')).toHaveCount(3);
    await shell.locator('.ms-card').nth(1).click();
    await expect(page.getByRole('button',{name:/Fixture Person/})).toBeVisible();
    await page.getByRole('button',{name:/Fixture Person/}).click();
    await expect(page.locator('.daily-person-page')).toBeVisible();
    await page.evaluate(()=>window.dispatchEvent(new Event('orbis-native-back',{cancelable:true})));
    await expect(page.locator('.daily-person-page')).toHaveCount(0);
    await bar.getByRole('button',{name:'Home',exact:true}).click();
    await bar.getByRole('button',{name:'Receive',exact:true}).click();
    await expect(page.getByRole('dialog').getByRole('button',{name:'Simple Business Accounts'})).toBeDisabled();
    await page.getByRole('dialog').getByRole('button',{name:'Debts & Dues',exact:true}).click();
    const form=page.locator('.daily-form');
    await expect(form.getByRole('button',{name:'Save'})).toBeDisabled();
    await form.locator('select').first().selectOption(daily.personId);
    await expect(form.getByRole('button',{name:'Save'})).toBeDisabled();
    await form.locator('select').nth(1).selectOption('04755555-3457-4cb6-b362-df8dbee4bf95');
    await form.locator('[name=amount]').fill('25');
    await form.getByRole('button',{name:'Save',exact:true}).click();
    await expect(form).toHaveCount(0);
    expect(daily.writes).toMatchObject([{kind:'loanRepay',obligationId:'04755555-3457-4cb6-b362-df8dbee4bf95',amountMinor:'2500'}]);
    await expect(shell.locator('.ms-cash')).toHaveText('₹1,105.00');
    await bar.getByRole('button',{name:'Payment',exact:true}).click();
    await page.getByRole('dialog').getByRole('button',{name:'Monthly Budget',exact:true}).click();
    const fullViewport=page.viewportSize()!;
    await page.setViewportSize({...fullViewport,height:460});
    await form.locator('[name=amount]').focus();
    await form.locator('[name=amount]').fill('10');
    await form.getByRole('button',{name:'Save',exact:true}).scrollIntoViewIfNeeded();
    await expect(form.getByRole('button',{name:'Save',exact:true})).toBeInViewport();
    await form.getByRole('button',{name:'Save',exact:true}).click();
    await page.setViewportSize(fullViewport);
    await expect(form).toHaveCount(0);
    expect(daily.writes).toMatchObject([{kind:'loanRepay'},{kind:'expense',amountMinor:'1000'}]);
    await expect(shell.locator('.ms-cash')).toHaveText('₹1,095.00');
    expect(daily.records.slice(0,daily.before.length)).toEqual(daily.before);
    await shell.locator('.ms-card').nth(2).click();
    await expect(shell.locator('.ms-business-note')).toContainText('not available yet');
    await expect(shell.getByRole('region',{name:'Net cash profit'})).toContainText('—');
    await expect(shell.getByRole('button',{name:'+ Collection',exact:true})).toBeDisabled();
    await expect(shell.getByRole('button',{name:'+ Expense',exact:true})).toBeDisabled();
    await shell.getByRole('button',{name:'Expenses',exact:true}).click();
    await expect(shell.getByRole('button',{name:'Expenses',exact:true})).toHaveAttribute('aria-pressed','true');
    await fits(page);
    await page.screenshot({scale:'css',path:info.outputPath('v1-business-real-unavailable.png')});
    await page.evaluate(()=>window.dispatchEvent(new Event('orbis-native-back',{cancelable:true})));
    await expect(shell.locator('.ms-card')).toHaveCount(3);
    await shell.locator('.ms-card').nth(2).click();
    await bar.getByRole('button',{name:'Home',exact:true}).click();
    await expect(shell.locator('.ms-card')).toHaveCount(3);
    await bar.getByRole('button',{name:'Home',exact:true}).click();
    await expect(page.getByText(customer.displayId,{exact:true})).toBeVisible();
    expect(daily.writes).toHaveLength(2);
});

test('Daily Ledger approved shell: three languages, narrow screen and launcher', async ({page},info) => {
    await page.setViewportSize({width:320,height:660});
    await openDailyShell(page);
    const main=page.locator('main.phone'), shell=page.locator('.module-shell');
    for (const [language,menu,settings,title] of [
        ['bn','Open navigation','Settings','ORBIS দৈনিক হিসাব'],
        ['hi','মেনু খুলুন','সেটিংস','ORBIS दैनिक हिसाब'],
        ['en','मेनू खोलें','सेटिंग्स','ORBIS Daily Ledger'],
    ]) {
        const opener=shell.getByRole('button',{name:menu,exact:true});
        await opener.press('Enter');
        const drawer=page.getByRole('dialog');
        const summaries=drawer.locator('summary');
        await summaries.first().focus();
        await opener.evaluate(button=>(button as HTMLElement).focus());
        await expect(summaries.first()).toBeFocused();
        await page.keyboard.press('Tab');
        await expect(summaries.nth(1)).toBeFocused();
        await page.keyboard.press('Shift+Tab');
        await expect(summaries.first()).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(drawer).toHaveCount(0);
        await expect(opener).toBeFocused();
        await opener.press('Enter');
        await drawer.locator('.ms-dialog-head button').press('Enter');
        await expect(drawer).toHaveCount(0);
        await expect(opener).toBeFocused();
        await opener.press('Enter');
        await drawer.getByRole('button',{name:new RegExp(settings)}).click();
        await page.getByRole('dialog').locator('select.lang').selectOption(language);
        await page.evaluate(()=>window.dispatchEvent(new Event('orbis-native-back',{cancelable:true})));
        await expect(page.getByRole('dialog')).toHaveCount(0);
        await expect(shell.locator('.ms-header h1')).toHaveText(title);
        await expect(main).toHaveCSS('background-color','rgb(255, 255, 255)');
        await expect(shell.getByRole('navigation').getByRole('button')).toHaveCount(4);
        await fits(page);
        expect(await shell.locator('.ms-scroll').evaluate(e=>e.scrollWidth<=e.clientWidth+1)).toBe(true);
        await page.screenshot({path:info.outputPath('approved-shell-'+language+'.png')});
    }
    await page.setViewportSize({width:844,height:390});
    const emulation=await page.context().newCDPSession(page);
    try {
        const cutout=48;
        await emulation.send('Emulation.setSafeAreaInsetsOverride',{insets:{left:cutout,right:cutout,top:0,bottom:24}});
        const opener=shell.getByRole('button',{name:'Open navigation',exact:true});
        await opener.press('Enter');
        const heading=page.locator('.ms-drawer .ms-dialog-head strong');
        await expect(heading).toBeVisible();
        expect((await heading.boundingBox())?.x).toBeGreaterThanOrEqual(cutout);
        await page.keyboard.press('Escape');
        await expect(opener).toBeFocused();
    } finally {
        await emulation.send('Emulation.setSafeAreaInsetsOverride',{insets:{}});
        await emulation.detach();
        await page.setViewportSize({width:320,height:660});
    }
    await shell.getByRole('button',{name:'Modules',exact:true}).click();
    await expect(page.getByRole('dialog').getByRole('button',{name:/Daily Ledger/})).toBeVisible();
    await page.getByRole('dialog').getByRole('button',{name:/Lottery Results/}).click();
    await expect(main).toHaveAttribute('data-view','results');
    await page.goBack();
    await expect(main).toHaveAttribute('data-view','daily');
});

test('Daily Ledger Business V1: approved read-only overview and expanded details', async ({page},info) => {
    await page.clock.setFixedTime(new Date('2026-12-08T06:30:00Z'));
    await page.setViewportSize(info.project.name==='central-mobile'?{width:390,height:844}:{width:1024,height:768});
    await page.goto('/e2e-central/fixtures/daily-business-v1.html');
    const business=page.getByRole('region',{name:'Business overview'});
    const filter=business.getByRole('group',{name:'Business transactions filter'});
    await expect(filter).toHaveJSProperty('tagName','FIELDSET');
    await expect(filter.getByRole('button',{name:'All',exact:true})).toHaveAttribute('aria-pressed','true');
    await expect(business.getByRole('region',{name:'Net cash profit'})).toContainText('₹9,000');
    await expect(business.getByText('₹12,500')).toBeVisible();
    await expect(business.getByText('₹3,500')).toBeVisible();
    await expect(business.getByRole('button',{name:'+ Collection',exact:true})).toBeDisabled();
    await expect(business.getByRole('button',{name:'+ Expense',exact:true})).toBeDisabled();
    const first=business.getByRole('button',{name:/Shiba/});
    await expect(first).toContainText('Shiba');
    await expect(business.getByRole('button',{name:/Cattle feed/})).toContainText('−₹1,500');
    await expect(first).toHaveCSS('border-top-width','0px');
    await expect(first).toHaveCSS('border-bottom-width','1px');
    await expect(first).toHaveCSS('padding-top','6px');
    await expect(business.getByRole('button',{name:'All',exact:true})).toHaveCSS('border-top-width','0px');
    await fits(page);
    const geometry=await page.evaluate(()=>{
        const box=(element:Element)=>{const r=element.getBoundingClientRect();return [r.x,r.y,r.width,r.height]};
        const row=(q:string)=>Array.from(document.querySelector(q)!.children).slice(0,3).map(box);
        const query=(q:string)=>box(document.querySelector(q)!);
        return {columns:row('.dl-business-columns'),entry:row('button.dl-business-row'),title:query('.ms-header h1'),
            header:query('.ms-header'),content:query('.ms-content'),footer:query('.ms-bottom')};
    });
    expect(Math.abs(geometry.columns[0][0]-geometry.entry[0][0])).toBeLessThan(1);
    expect(Math.abs(geometry.columns[1][0]-geometry.entry[1][0])).toBeLessThan(1);
    expect(geometry.entry[2][0]+geometry.entry[2][2]).toBeLessThanOrEqual(geometry.columns[2][0]+geometry.columns[2][2]+2);
    expect(geometry.content[2]).toBeLessThanOrEqual(960);
    expect(Math.abs(geometry.header[0]+geometry.header[2]/2-geometry.title[0]-geometry.title[2]/2)).toBeLessThan(1);
    writeFileSync(info.outputPath('v1-business-geometry.json'),JSON.stringify(geometry,null,2));
    await page.screenshot({scale:'css',path:info.outputPath('v1-business-comparison.png')});
    await first.focus();
    await page.keyboard.press('Enter');
    await expect(first).toHaveAttribute('aria-expanded','true');
    await expect(business.getByText('Cow milk')).toBeVisible();
    await page.screenshot({scale:'css',path:info.outputPath('v1-details-comparison.png')});
    await business.getByRole('button',{name:'Close',exact:true}).click();
    await expect(first).toHaveAttribute('aria-expanded','false');
    await expect(first).toBeFocused();
    await business.getByRole('button',{name:'Expenses',exact:true}).click();
    await expect(business.getByRole('button',{name:/Shiba/})).toHaveCount(0);
    await expect(business.getByText('₹9,000')).toBeVisible();
    await page.getByRole('button',{name:'Previous month'}).click();
    await expect(business.getByText('No transactions in this period.')).toBeVisible();
    await expect(page.getByRole('navigation').getByRole('button')).toHaveCount(4);
});

test('Daily Ledger Business V1: Receive and Payment use one entry with verified layout, edit and delete', async ({page},info) => {
    await page.setViewportSize(info.project.name==='central-mobile'?{width:390,height:844}:{width:1024,height:768});
    const daily=await openDailyShell(page,true);
    const shell=page.locator('.module-shell'), form=shell.locator('.dl-business-entry');
    await shell.locator('.ms-card').nth(2).click();
    await shell.getByRole('button',{name:'+ Collection',exact:true}).click();
    await expect(shell.getByRole('heading',{name:'Receive',exact:true})).toBeVisible();
    const direction=form.getByRole('group',{name:'Type'});
    await expect(direction).toHaveJSProperty('tagName','FIELDSET');
    await expect(direction.getByRole('button',{name:'Receive',exact:true})).toHaveAttribute('aria-pressed','true');
    await expect(form.getByLabel('Last Balance')).toHaveText('—');
    await form.getByLabel('Amount (₹)',{exact:true}).fill('6000');
    await form.getByRole('button',{name:'+ Add party',exact:true}).click();
    await form.getByLabel('Add party',{exact:true}).fill('Shiba');
    await form.getByRole('button',{name:'Add',exact:true}).click();
    await expect(form.getByLabel('Received from')).toHaveValue('Shiba');
    await expect(form.getByLabel('Last Balance')).toHaveText('₹0');
    await form.getByLabel('Category',{exact:true}).selectOption('add');
    await form.getByLabel('Add category',{exact:true}).fill('Milk collection');
    await form.getByRole('button',{name:'Add',exact:true}).click();
    await expect(form.getByLabel('Category',{exact:true}).locator('option:checked')).toHaveText('Milk collection');
    await expect(form.getByLabel('Amount (₹)',{exact:true})).toHaveValue('6000');
    daily.loseNextBusinessReceipt();
    await form.getByRole('button',{name:'Save receipt',exact:true}).click();
    await expect(form.getByRole('alert')).toContainText('Save not confirmed');
    const committed = daily.writes.filter(row => row.kind === 'businessCash');
    expect(committed).toHaveLength(1);
    await page.reload();
    await page.getByRole('button',{name:/Daily accounts.*Open|Daily Ledger.*Open/i}).click();
    await shell.locator('.ms-card').nth(2).click();
    await shell.getByRole('button',{name:'+ Collection',exact:true}).click();
    await expect(form.getByRole('button',{name:'Save receipt',exact:true})).toBeDisabled();
    await form.getByRole('button',{name:'Retry the same entry'}).click();
    expect(daily.writes.filter(row => row.kind === 'businessCash')).toEqual(committed);
    await expect(shell.getByRole('button',{name:/Shiba.*₹6,000/})).toBeVisible();
    await shell.getByRole('button',{name:'+ Collection',exact:true}).click();
    await form.getByRole('searchbox',{name:'Received from',exact:true}).fill('Sh');
    await form.getByRole('button',{name:'Shiba',exact:true}).press('Enter');
    await form.getByLabel('Category',{exact:true}).selectOption({label:'Milk collection'});
    await form.getByLabel('Amount (₹)',{exact:true}).fill('2000');
    await expect(form.getByLabel('Last Balance')).toHaveText('₹6,000');
    await fits(page);
    const bounds=await page.evaluate(()=>{
        const rect=(selector:string)=>{const r=document.querySelector(selector)!.getBoundingClientRect();return [r.x,r.y,r.width,r.height]};
        return {amount:rect('.dl-be-amount input'),balance:rect('.dl-be-amount output'),category:rect('.dl-be-field select'),
            bottom:rect('.ms-bottom'),height:innerHeight,background:getComputedStyle(document.querySelector('.module-shell')!).backgroundColor};
    });
    expect(Math.abs(bounds.amount[1]-bounds.balance[1])).toBeLessThan(2);
    expect(bounds.balance[0]).toBeGreaterThan(bounds.amount[0]+bounds.amount[2]);
    expect(Math.abs(bounds.bottom[1]+bounds.bottom[3]-bounds.height)).toBeLessThan(2);
    expect(bounds.background).toBe('rgb(255, 255, 255)');
    await expect(form.getByRole('button',{name:'Receive',exact:true})).toHaveCSS('border-top-width','0px');
    const saveBounds=await form.getByRole('button',{name:'Save receipt',exact:true}).boundingBox();
    if(info.project.name==='central-mobile') expect(saveBounds!.y+saveBounds!.height).toBeLessThanOrEqual(bounds.bottom[1]);
    const originalViewport=page.viewportSize()!;
    await page.setViewportSize({width:originalViewport.width,height:540});
    const footer=shell.locator('.ms-bottom');
    const anchored=await footer.boundingBox();
    await form.getByRole('button',{name:'Save receipt',exact:true}).scrollIntoViewIfNeeded();
    expect(await footer.boundingBox()).toEqual(anchored);
    await page.setViewportSize(originalViewport);
    await shell.locator('.ms-scroll').evaluate(node=>{node.scrollTop=0});
    writeFileSync(info.outputPath('business-form-geometry.json'),JSON.stringify(bounds,null,2));
    await page.screenshot({scale:'css',path:info.outputPath('batch2-receive.png')});
    await form.getByRole('button',{name:'Payment',exact:true}).click();
    await expect(shell.getByRole('heading',{name:'Payment',exact:true})).toBeVisible();
    await expect(direction.getByRole('button',{name:'Payment',exact:true})).toHaveAttribute('aria-pressed','true');
    await shell.getByRole('navigation').getByRole('button',{name:'Receive',exact:true}).click();
    await expect(shell.getByRole('heading',{name:'Receive',exact:true})).toBeVisible();
    await shell.getByRole('navigation').getByRole('button',{name:'Payment',exact:true}).click();
    await expect(form.getByLabel('Paid to')).toHaveValue('Shiba');
    await expect(form.getByLabel('Amount (₹)',{exact:true})).toHaveValue('2000');
    await expect(form.getByLabel('Category',{exact:true}).getByRole('option',{name:'Milk collection'})).toHaveCount(0);
    await form.getByLabel('Category',{exact:true}).selectOption('add');
    await form.getByLabel('Add category',{exact:true}).fill('Cattle feed');
    await form.getByRole('button',{name:'Add',exact:true}).click();
    await form.getByLabel('Sub-category (Optional)',{exact:true}).selectOption('add');
    await form.getByLabel('Add sub-category',{exact:true}).fill('Transport');
    await form.getByRole('button',{name:'Add',exact:true}).click();
    await expect(form.getByLabel('Sub-category (Optional)',{exact:true}).locator('option:checked')).toHaveText('Transport');
    await form.getByLabel('Note (Optional)',{exact:true}).fill('Test note');
    await form.getByLabel('Bill / Reference No. (Optional)',{exact:true}).fill('TEST-2000');
    await form.locator('input[inputmode=decimal]').focus();
    await shell.locator('.ms-scroll').evaluate(node=>{node.scrollTop=0});
    await page.screenshot({scale:'css',path:info.outputPath('batch2-payment.png')});
    await form.getByRole('button',{name:'Save payment',exact:true}).click();
    await expect(shell.getByRole('region',{name:'Net cash profit'}).locator('.ms-cash')).toHaveText('₹4,000');
    await expect(shell.getByRole('button',{name:/Shiba.*−₹2,000/})).toBeVisible();
    await shell.getByRole('button',{name:/Shiba.*−₹2,000/}).click();
    await expect(shell.getByText('TEST-2000')).toBeVisible();
    await shell.getByRole('button',{name:'Edit',exact:true}).click();
    await expect(form.getByLabel('Last Balance')).toHaveText('₹6,000');
    await form.getByLabel('Amount (₹)',{exact:true}).fill('0');
    daily.loseNextBusinessReceipt();
    await form.getByRole('button',{name:'Save changes',exact:true}).click();
    await expect(form.getByRole('alert')).toContainText('Save not confirmed');
    const afterAtomicCorrection = daily.writes.length;
    await page.reload();
    await page.getByRole('button',{name:/Daily accounts.*Open|Daily Ledger.*Open/i}).click();
    await shell.locator('.ms-card').nth(2).click();
    await shell.getByRole('button',{name:'+ Collection',exact:true}).click();
    await form.getByRole('button',{name:'Retry the same entry'}).click();
    await expect(shell.getByRole('region',{name:'Net cash profit'}).locator('.ms-cash')).toHaveText('₹6,000');
    expect(daily.writes).toHaveLength(afterAtomicCorrection);
    await shell.getByRole('button',{name:/Shiba.*₹0/}).click();
    await shell.getByRole('button',{name:'Delete',exact:true}).click();
    const before=daily.writes.length;
    await expect(page.getByRole('dialog',{name:'Delete this business entry?'})).toBeVisible();
    expect(daily.writes).toHaveLength(before);
    await page.getByRole('dialog',{name:'Delete this business entry?'}).getByRole('button',{name:'Cancel',exact:true}).click();
    await expect(page.getByRole('dialog',{name:'Delete this business entry?'})).toHaveCount(0);
    await expect(shell.getByRole('button',{name:/Shiba.*₹0/})).toBeVisible();
    expect(daily.writes).toHaveLength(before);
    await shell.getByRole('button',{name:'Delete',exact:true}).click();
    await page.getByRole('dialog').getByRole('button',{name:'Continue',exact:true}).click();
    await expect(page.getByRole('dialog',{name:'Cancel this transaction?'})).toBeVisible();
    expect(daily.writes).toHaveLength(before);
    await page.getByRole('dialog').getByRole('button',{name:'Confirm Delete',exact:true}).click();
    await expect(shell.getByRole('button',{name:/Shiba.*₹0/})).toHaveCount(0);
    expect(daily.writes.filter(row=>row.kind==='businessCash')).toHaveLength(3);
    expect(daily.writes.filter(row=>row.kind==='reversal')).toHaveLength(2);
    await shell.getByRole('button',{name:'+ Expense',exact:true}).click();
    await page.evaluate(()=>window.dispatchEvent(new Event('orbis-native-back',{cancelable:true})));
    await expect(form).toHaveCount(0);
    await expect(shell.getByRole('button',{name:'+ Expense',exact:true})).toBeVisible();
    await shell.getByRole('navigation').getByRole('button',{name:'Home',exact:true}).click();
    await expect(shell.locator('.ms-summary .ms-cash')).toHaveText('₹7,080.00');
    await expect(shell.locator('.ms-card').nth(0)).toContainText('₹800.00');
    expect(daily.records.slice(0,daily.before.length)).toEqual(daily.before);
});
