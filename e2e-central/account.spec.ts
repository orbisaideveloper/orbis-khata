import { inflateSync } from 'node:zlib';
import { readFileSync, writeFileSync } from 'node:fs';
import { strFromU8, unzipSync } from 'fflate';
import { emptyStatementRelay } from './statement-relay-fixture';
import { expect, test, type Page } from '@playwright/test';
import { applyCategoryChange, type CategoryChange, type CategoryRecord } from '../src/daily-ledger/category-master';
import { householdBudgetNote, householdCategoryRoot } from '../src/daily-ledger/budget';
import { assertBusinessReferences } from '../src/daily-ledger/business-accounts';
import { prepareHouseholdRemoval, type HouseholdRemovalRequest } from '../src/daily-ledger/household-removal';
import { postHousehold } from '../src/daily-ledger/household';
import { partyCorrectionCommands, type PartyCorrection } from '../src/daily-ledger/party-correction';
import { personOpeningCommands, type PersonOpening } from '../src/daily-ledger/person-opening';
import { post, type Command, type Entry } from '../src/daily-ledger/journal';
import { dailyWebPageSize } from '../src/daily-ledger/web-contract';
// These test-only protocol responses prove browser wiring, never live Auth or SQL.
const customer = { orbisIdentityId: '11111111-1111-7111-8111-111111111111', displayId: 'ORB-U-23456789' };
const session = { version: 'orbis.customer.v1', customer, session: { accessToken: 'test.access', refreshToken: 'test.refresh', expiresIn: 3600 } };
async function backend(page: Page, securityFixture?: { passwordSet: boolean }, bearers?: readonly string[], daily?: ReturnType<typeof dailyFixture>) {
    const state = { revoked: false, profileUnavailable: false, paths: [] as string[], data: [] as Record<string, unknown>[], companies: [] as {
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
            if(state.profileUnavailable && request.method()==='GET')return route.fulfill({status:503,headers,json:{code:'OFFLINE'}});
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
            const data = await daily.answer(input);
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

test('optional profile details save only on confirmation and survive reload', async ({ page }) => {
    const updates: unknown[] = [];
    page.on('request', request => {
        if (request.method() === 'POST' && new URL(request.url()).pathname.endsWith('/profile')) updates.push(request.postDataJSON());
    });
    await backend(page);
    await login(page);
    const openEdit = async () => {
        await page.getByLabel('More options', { exact: true }).click();
        await page.getByRole('button', { name: 'Profile', exact: true }).click();
        await page.getByRole('button', { name: 'Edit profile', exact: true }).click();
    };
    const phone = page.locator('input[name="alternatePhone"]');
    const birth = page.locator('input[name="dateOfBirth"]');
    const gender = page.locator('select[name="gender"]');
    await openEdit();
    await phone.fill('+12025550123');
    await birth.fill('1994-05-12');
    await gender.selectOption('prefer-not-to-say');
    expect(updates).toEqual([]);
    await page.getByRole('button', { name: 'Save profile', exact: true }).click();
    await expect(page.getByText('Profile saved to your central account.', { exact: true })).toBeVisible();
    expect(updates).toEqual([{
        name: 'Sample customer', address: null, alternatePhone: '+12025550123', dateOfBirth: '1994-05-12', gender: 'prefer-not-to-say',
    }]);
    await page.reload();
    await openEdit();
    await expect(phone).toHaveValue('+12025550123');
    await expect(birth).toHaveValue('1994-05-12');
    await expect(gender).toHaveValue('prefer-not-to-say');
    await expect(page.getByText('ORBIS ID: ' + customer.displayId, { exact: true })).toBeVisible();
    expect(updates).toHaveLength(1);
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
        const menu = page.getByLabel(module === 'customer' ? 'Open navigation' : 'More options', { exact: true });
        await moduleButton.click();
        await expect(panel).toHaveCount(0);
        await menu.click();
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
        await menu.click();
        await page.getByRole('button', { name: 'Main home', exact: true }).click();
        await moduleButton.click();
        await expect(panel).toHaveCount(0);
        await menu.click();
        await page.getByRole('button', { name: 'Main home', exact: true }).click();
    }
    expect(state.data.some(row => row.operation === 'create')).toBe(false);
});

test('workspace menu dismisses without switching and returns to the same signed-in launcher', async ({ page }) => {
    const state = await backend(page);
    await login(page);
    const khata = page.getByRole('button', { name: /Khata Boi.*Open/u });
    const lottery = page.locator('[data-workspace-card="lottery"] button.module');
    for (const launch of [khata, lottery]) {
        await launch.click();
        const menu = page.locator('.workspace-module-menu');
        const summary = menu.getByLabel('More options', { exact: true });
        const home = menu.getByRole('button', { name: 'Main home', exact: true });
        await expect(menu).not.toHaveAttribute('open', '');
        await summary.press('Enter');
        await expect(menu).toHaveAttribute('open', '');
        await expect(home).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(menu).not.toHaveAttribute('open', '');
        await expect(summary).toBeFocused();
        await expect(lottery).toHaveCount(0);
        await summary.click();
        await expect(home).toBeVisible();
        await home.click();
        await expect(menu).toHaveCount(0);
        await expect(khata).toBeVisible();
        await expect(lottery).toBeVisible();
        expect(await page.evaluate(() => JSON.parse(localStorage.getItem('orbis.central.customer.v1') ?? '{}').customer?.orbisIdentityId)).toBe(customer.orbisIdentityId);
    }
    expect(state.paths).not.toContain('logout');
    expect(state.data.filter(row => row.operation === 'create')).toHaveLength(0);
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
    await page.route('**/src/native-local/runtime.ts*', async route => {
        const original=await route.fetch();
        const code=await original.text();
        const entry='export function readNativeDriveRecoveryKey(';
        expect(code.split(entry)).toHaveLength(2);
        const syntheticKey='export async function readNativeDriveRecoveryKey() { window.noDriveKeyReads=(window.noDriveKeyReads??0)+1; return null; }';
        await route.fulfill({response:original,body:syntheticKey+'\n'+code.replace(entry,'function fixtureUnusedDriveRecoveryKey(')});
    });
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
    let about = 0, history = 0, uploadAttempts = 0;
    await page.route('https://www.googleapis.com/upload/drive/v3/**', async route => {
        if (route.request().method() !== 'OPTIONS') uploadAttempts++;
        return route.fulfill({status:403});
    });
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
    await page.getByRole('button', { name: 'Back to Backup & Restore' }).click();
    const backupNow=page.getByRole('button', { name: 'Back up now' });
    await expect(backupNow).toBeEnabled();
    const observedKeyReads=()=>page.evaluate(()=>(window as Window & {noDriveKeyReads?:number}).noDriveKeyReads??0);
    const readsBeforeBackup=await observedKeyReads();
    await backupNow.click();
    await expect(page.getByText('An existing backup was found. Preview it first.')).toBeVisible();
    await expect(page.getByText('Backup saved to Drive')).toHaveCount(0);
    expect(await observedKeyReads()).toBe(readsBeforeBackup+1);
    expect(uploadAttempts).toBe(0);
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
function dailyFixture(businessAccounts=false, atomicBillCorrection=false, atomicPersonOpening=false, atomicHouseholdRemoval=false,businessMasterLifecycle=false) {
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
    const categoryWrites: CategoryChange[] = [];
    const categories: CategoryRecord[] = [
        {id:categoryId,name:'Fixture groceries',parentId:null,revision:1,retired:false},
        {id:'da915555-3457-4cb6-b362-df8dbee4bf95',name:'Fixture produce',parentId:categoryId,revision:1,retired:false},
    ];
    let loseNextReceipt = false;
    let holdNextMaster: Promise<void> | undefined;
    return { before, records, writes, personId, categories, categoryWrites,
        holdNextMasterChange() {
            let release!: () => void;
            holdNextMaster = new Promise<void>(resolve => { release = resolve; });
            return release;
        },
        loseNextBusinessReceipt() { loseNextReceipt = true; },
        dropReceipt(input: Record<string, unknown>) {
            const next = input.action === 'savePartyCorrection' ? input.replacement : input.command;
            if (!loseNextReceipt || (next as Command | undefined)?.kind !== 'businessCash') return false;
            loseNextReceipt = false;
            return true;
        },
        answer(input:Record<string,unknown>) {
        if (input.action==='list') {
            const after=Number(input.after ?? 0);
            const through=Number(input.through ?? records.length);
            const end=Math.min(after+dailyWebPageSize,through);
            return {records:records.slice(after,end),through:String(through),nextCursor:end<through?String(end):null,
                categoryMaster:true,atomicTransactionCorrection:true,atomicPartyCorrection:true,
                ...(businessMasterLifecycle && {businessMasterLifecycle:true}),...(atomicHouseholdRemoval && {atomicHouseholdRemoval:true}),...(atomicBillCorrection && {atomicBillCorrection:true}),...(atomicPersonOpening && {atomicPersonOpening:true}),businessAccounts};
        }
        if (atomicHouseholdRemoval && input.action==='removeHouseholdCategory') {
            return prepareHouseholdRemoval(records.map(row=>row.entry), [], input.request as HouseholdRemovalRequest, '2026-12-08')
                .then(marker=>append(marker,true));
        }
        if (input.action==='categoryList') return {version:1,records:categories};
        if (input.action==='categorySave') {
            const change=input.change as CategoryChange;
            const row=applyCategoryChange(categories,change);
            categoryWrites.push(structuredClone(change));
            categories.splice(0,categories.length,...categories.filter(item=>item.id!==row.id),row);
            return row;
        }
        if (input.action==='saveCategorized') {
            const categoryId=String(input.categoryId);
            expect(categories.some(row=>row.id===categoryId && !row.retired)).toBe(true);
            return Object.assign(append(input.command as Command),{categoryId});
        }
        function append(next:Command, atomic=false) {
            expect(next).not.toHaveProperty('shellContext');
            expect(records.some(row=>row.entry.command.id===next.id)).toBe(false);
            assertBusinessReferences(next,records.map(row=>row.entry),atomic);
            const target=next.kind==='loanRepay'||next.kind==='billPay'?next.obligationId:next.kind==='reversal'?next.originalId:undefined;
            const row={revision:String(records.length+1),entry:post(next,records.find(r=>r.entry.command.id===target)?.entry)};
            writes.push(next);
            records.push(row);
            return row;
        }
        if (atomicPersonOpening && input.action==='savePersonOpening') {
            const [person, due] = personOpeningCommands(input as unknown as PersonOpening);
            const receipt = append(person);
            append(due);
            return receipt;
        }
        if (atomicBillCorrection && input.action==='savePartyCorrection' && (input.replacement as Command).kind==='bill') {
            const pair=partyCorrectionCommands(input as unknown as PartyCorrection);
            const existing=records.find(row=>row.entry.command.id===pair[1].id);
            if (existing) return existing;
            const original=records.find(row=>row.entry.command.id===pair[0].originalId)?.entry;
            const history=records.map(row=>row.entry).toReversed();
            const undo=postHousehold(pair[0],history,'2026-12-08',original);
            postHousehold(pair[1],[undo,...history],'2026-12-08');
            append(pair[0],true);
            return append(pair[1],true);
        }
        if (businessAccounts && input.action==='savePartyCorrection') {
            append(input.reversal as Command,true);
            return append(input.replacement as Command,true);
        }
        expect(input.action).toBe('save');
        const next = input.command as Command;
        if (next.kind === 'businessMasterChange' && holdNextMaster) {
            const held = holdNextMaster;
            holdNextMaster = undefined;
            return held.then(()=>append(next));
        }
        return append(next);
    }};
}
async function openDailyShell(page:Page,business=false,instant='2026-12-08T06:30:00Z',
    daily=dailyFixture(business), expectedCash='₹1,080.00') {
    await backend(page,undefined,undefined,daily);
    await page.clock.setFixedTime(new Date(instant));
    await page.route(/https:\/\/data\.example\.test\/orbis-lottery-(live|ticket\/document)(?:\?.*)?$/u,route=>route.fulfill({
        headers:{'access-control-allow-origin':'*','access-control-allow-headers':'content-type','access-control-allow-methods':'GET,POST,OPTIONS'},
        json:{data:null},
    }));
    await page.route('**/src/daily-ledger/availability.ts*',route=>route.fulfill({
        contentType:'text/javascript',body:'export const dailyLedgerEnabled=()=>false; export const dailyLedgerWebEntry=owner=>Boolean(owner);',
    }));
    await login(page);
    await expect(page.locator('[data-workspace-card="farm"]')).toHaveCount(0);
    await page.getByRole('button',{name:/Daily accounts.*Open|Daily Ledger.*Open/i}).click();
    const tour=page.getByRole('complementary',{name:'Daily Ledger guide'});
    await expect(tour).toHaveCount(0);
    await expect(page.locator('.ms-cash')).toHaveText(expectedCash);
    return daily;
}

async function dailyMenu(page:Page, more=false) {
    await page.getByRole('button',{name:'Open navigation',exact:true}).click();
    const menu=page.getByRole('dialog');
    if (more) await menu.getByText('More options',{exact:true}).click();
    return menu;
}
async function dailyBusiness(page:Page) {
    await (await dailyMenu(page)).getByRole('button',{name:'Simple Business Accounts',exact:true}).click();
}
async function dailyEntryContext(page:Page,direction:'Receive'|'Payment') {
    await (await dailyMenu(page,true)).getByRole('button',{name:direction,exact:false}).click();
}

test('Daily Ledger R3 budget: grouped review and exact period totals', async ({page}, info) => {
    test.setTimeout(80_000);
    const seed = dailyFixture();
    const id = (number: number) => '01234567-1234-4567-8910-' + String(number).padStart(12, '0');
    const base = (number: number, date='2026-12-13', note='') => ({version:1 as const, id:id(number), date, note});
    const commands: Command[] = [
        {...base(1,'2026-11-30'), kind:'opening', wallet:'cash', amountMinor:'1800000'},
        {...base(2,'2026-11-30'), kind:'opening', wallet:'bank', amountMinor:'550000'},
        {...base(3,'2026-11-30'), id:seed.personId, kind:'person', name:'Sample Store'},
        {...base(4,'2026-12-01'), kind:'openingReceivable', personId:seed.personId, amountMinor:'120000'},
        {...base(5,'2026-12-01'), kind:'openingPayable', personId:seed.personId, amountMinor:'80000'},
        {...base(6,'2026-12-01'), kind:'budget', category:'food', amountMinor:'1000000'},
        {...base(7,'2026-12-01'), kind:'budget', category:'home', amountMinor:'400000'},
        {...base(8,'2026-12-01'), kind:'budget', category:'other', amountMinor:'100000'},
        {...base(9), kind:'expense', wallet:'cash', category:'food', amountMinor:'140000'},
        {...base(10,'2026-12-12','Sample repair shop: replacement housing parts for the household equipment\nOmit this second line'), kind:'expense', wallet:'cash', category:'home', categoryLabel:'Repairs', amountMinor:'80000'},
        {...base(11,'2026-12-13','Electricity'), kind:'bill', billType:'electricity', category:'monthlyBillBudget', dueDate:'2026-12-20', amountMinor:'90000'},
        {...base(12,'2026-12-13','Home EMI'), kind:'bill', billType:'emi', category:'monthlyBillBudget', dueDate:'2026-12-21', amountMinor:'110000'},
        {...base(13,'2026-12-13','School fees'), kind:'bill', billType:'school', category:'education', dueDate:'2026-12-22', amountMinor:'130000'},
        {...base(14), kind:'bankSavings', amountMinor:'200000'},
        {...base(15,'2026-12-01'),kind:'budget',category:'monthlyBillBudget',amountMinor:'500000'},
        {...base(16,'2026-12-13','Internet'),kind:'bill',billType:'internet',category:'monthlyBillBudget',dueDate:'2026-12-22',amountMinor:'270000'},
        {...base(17,'2026-12-13','Home mobile · •••• 1234'),kind:'bill',billType:'mobileRecharge',category:'monthlyBillBudget',dueDate:'2026-12-18',amountMinor:'10000'},
        {...base(18,'2026-12-13','Work mobile · •••• 5678'),kind:'bill',billType:'mobileRecharge',category:'monthlyBillBudget',dueDate:'2026-12-21',amountMinor:'30000'},
    ];
    seed.records.splice(0,seed.records.length,...commands.map((command,index)=>({revision:String(index+1),entry:post(command)})));
    await openDailyShell(page,false,'2026-12-13T06:00:00Z',seed,'₹21,300.00');
    const shell = page.locator('.module-shell');
    const nav = shell.locator('.ms-bottom');
    await nav.getByRole('button',{name:'Budget',exact:true}).click();
    const budget = shell.locator('.daily-budget-dashboard');
    const total = budget.locator('.daily-budget-totals');
    const toolbar = budget.locator('.r3-budget-controls');
    const toolbarRows = await toolbar.locator('select,input,button').evaluateAll(nodes => nodes.map(node => Math.round(node.getBoundingClientRect().top)));
    expect(new Set(toolbarRows).size).toBe(1);
    const group = (name: string) => budget.getByRole('button',{name,exact:true});
    await expect(total.locator('dd')).toHaveText(['₹22,400.00','₹2,200.00','₹20,200.00']);
    await expect(budget.locator('.r3-budget-group')).toHaveText(['Household','Other','Savings']);
    const capture = async (name: string) => {
        await page.evaluate(()=>document.fonts.ready);
        expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await page.screenshot({path:info.outputPath(name + '.png'),scale:'css',animations:'disabled',fullPage:true});
    };
    const back = () => shell.getByRole('button',{name:'Back',exact:true}).click();
    const spendDetails = () => budget.getByRole('button',{name:/^Spending details · /}).click();
    const record = () => group('Record payment / expense').click();
    const spendForm = shell.locator('form[data-flow=billPay]');
    const positions = await budget.locator('.daily-budget-hero').evaluate(node => {
        const pos = (selector: string) => {
            const target = node.querySelector(selector);
            if (!target) throw new Error('Missing summary row: ' + selector);
            return target.getBoundingClientRect();
        };
        const plan = pos('.r3-budget-amount--budgetPlanHeading');
        const card = pos('.r3-budget-record');
        const spent = pos('.r3-budget-amount--spent');
        return { between: card.top >= plan.bottom && card.bottom <= spent.top,
            wide: card.width > plan.width * .85 };
    });
    expect(positions).toEqual({ between:true, wide:true });
    await capture('01-monthly');
    await spendDetails();
    const breakdown = budget.getByRole('region',{name:'Spending details'});
    await expect(breakdown.getByRole('button',{name:'Food ₹1,400.00'})).toBeVisible();
    await expect(breakdown.getByRole('button',{name:'Home ₹800.00'})).toBeVisible();
    await expect(breakdown.getByText('Home mobile',{exact:false})).toHaveCount(0);
    await capture('02-spent-details');
    const detail = shell.locator('dialog.daily-detail-dialog');
    await page.evaluate(() => {
        window.open = () => null;
        const snapshots: { text: string; descriptionWidth: number; amountRight: boolean }[] = [];
        Object.assign(window, {__budgetDocuments: snapshots});
        const seen = new WeakSet<HTMLElement>();
        new MutationObserver(() => {
            for (const node of document.querySelectorAll('body > div')) {
                if (!(node instanceof HTMLElement) || seen.has(node) || node.style.left !== '-10000px') continue;
                const table = node.querySelector('table');
                if (!table?.rows[0]) continue;
                seen.add(node);
                const [, description, amount] = table.rows[0].cells;
                snapshots.push({text:node.textContent ?? '', descriptionWidth:description.getBoundingClientRect().width,
                    amountRight:getComputedStyle(amount).textAlign === 'right'});
            }
        }).observe(document.body,{childList:true,subtree:true});
    });
    const readReport = () => page.evaluate(() => (Reflect.get(window,'__budgetDocuments') as
        {text:string;descriptionWidth:number;amountRight:boolean}[]).at(-1)!);
    const downloadReport = async (scope: ReturnType<typeof page.locator>, name: string) => {
        const download = page.waitForEvent('download');
        await scope.getByRole('button',{name:'Download PDF'}).click();
        const file = await download;
        await file.saveAs(info.outputPath(name + '.pdf'));
        expect(readFileSync(info.outputPath(name + '.pdf')).subarray(0,4).toString()).toBe('%PDF');
        await expect(scope.getByRole('button',{name:'Download PDF'})).toBeEnabled();
        return readReport();
    };
    await breakdown.getByRole('button',{name:'Home ₹800.00'}).click();
    const parentReport = await downloadReport(detail,'Home-all');
    expect(parentReport.text).toContain('₹4,000.00');
    expect(parentReport.text).toContain('Sample repair shop');
    await detail.getByRole('button',{name:/^Repairs\s*₹800\.00$/}).click();
    await expect(detail.getByRole('heading',{name:'Home / Repairs'})).toBeVisible();
    const description = detail.locator('td.r3-food-description');
    await expect(description).toBeVisible();
    if ((page.viewportSize()?.width ?? 0) <= 680)
        await expect(description.locator('.daily-single-line-description')).toHaveCSS('text-overflow','ellipsis');
    await expect(description).toContainText('Omit this second line');
    await capture('08-home-repairs');
    const childReport = await downloadReport(detail,'Home-Repairs');
    expect(childReport.descriptionWidth).toBeGreaterThan(430);
    expect(childReport.amountRight).toBe(true);
    expect(childReport.text).toContain('for the household equipment');
    expect(childReport.text).toContain('₹800.00');
    expect(childReport.text).toContain('Omit this second line');
    expect(childReport.text).not.toMatch(/₹1,400\.00|₹4,000\.00/);
    await detail.getByRole('button',{name:'Back · Home'}).click();
    await expect(detail.getByRole('heading',{name:'Home / Repairs'})).toHaveCount(0);
    await detail.getByRole('button',{name:'Cancel'}).click();
    await budget.getByRole('button',{name:/^Unused budget · /}).click();
    const unused = budget.getByRole('region',{name:'Unused budget'});
    await expect(unused.getByRole('button',{name:'Food ₹8,600.00'})).toBeVisible();
    await expect(unused.getByRole('button',{name:'Home ₹3,200.00'})).toBeVisible();
    await expect(unused.getByRole('button',{name:'Monthly bills ₹5,000.00'})).toBeVisible();
    await expect(breakdown).toHaveCount(0);
    await expect(total.locator('dd')).toHaveText(['₹22,400.00','₹2,200.00','₹20,200.00']);
    await capture('02b-unused-budget');
    await record();
    await expect(unused).toHaveCount(0);
    const recordPanel = budget.getByRole('region',{name:'Record payment / expense'});
    await expect(recordPanel.getByRole('button',{name:/Home mobile.*1234/})).toBeVisible();
    await expect(recordPanel.getByRole('button',{name:/Work mobile.*5678/})).toBeVisible();
    await capture('03-record-payment');
    await recordPanel.getByRole('button',{name:/Home mobile.*1234/}).click();
    await expect(spendForm).toContainText('1234');
    await spendForm.getByRole('button',{name:'Cancel',exact:true}).click();
    await group('Household').click();
    await expect(budget.getByRole('heading',{name:'Household'})).toBeVisible();
    await expect(group('Debts & dues')).toHaveCount(0);
    await expect(budget.getByRole('button',{name:/^Edit · /})).toHaveCount(0);
    await capture('04-household');
    await group('Monthly bills ₹0.00 / ₹5,000.00').click();
    await expect(detail.locator('dl > div').filter({hasText:'Allocated to bills'}).getByText('₹4,000.00',{exact:true})).toBeVisible();
    await expect(detail.getByText(/Not yet allocated|More needed/u)).toHaveCount(0);
    await expect(detail.getByRole('button',{name:'Set budget',exact:true})).toHaveCount(0);
    await expect(detail.getByRole('button',{name:/Home EMI|School fees/})).toHaveCount(0);
    await expect(detail.getByRole('button',{name:'Pay bill',exact:true})).toHaveCount(0);
    await capture('05-monthly-bills');
    await detail.getByRole('button',{name:/Home mobile.*1234/}).click();
    await expect(detail.getByText('2026-12-18')).toBeVisible();
    await capture('06-selected-bill');
    const unpaidReport = await downloadReport(detail,'Home-mobile-before-payment');
    expect(unpaidReport.text).toMatch(/1234.*₹100\.00.*₹0\.00.*₹100\.00.*2026-12-18/);
    expect(unpaidReport.text).not.toMatch(/5678|Electricity/);
    await detail.getByRole('button',{name:'Pay bill'}).click();
    await expect(spendForm).toContainText('1234');
    const save = spendForm.getByRole('button',{name:'Record recharge payment',exact:true});
    await save.click();
    await expect(spendForm).not.toBeVisible();
    await expect.poll(()=>seed.writes.length).toBe(1);
    expect(seed.writes[0]).toMatchObject({kind:'billPay',amountMinor:'10000',obligationId:id(17)});
    await back();
    await expect(budget.getByRole('heading',{name:'Monthly budget'})).toBeVisible();
    await expect(total.locator('dd')).toHaveText(['₹22,400.00','₹2,300.00','₹20,100.00']);
    await record();
    await expect(recordPanel.getByRole('button',{name:/Home mobile.*1234/})).toHaveCount(0);
    await expect(recordPanel.getByRole('button',{name:/Work mobile.*5678/})).toBeVisible();
    await record();
    await expect(group('Debts & dues')).toHaveCount(0);
    await nav.getByRole('button',{name:'Debts & Dues',exact:true}).click();
    await expect(shell).toHaveAttribute('data-page','people');
    await nav.getByRole('button',{name:'Budget',exact:true}).click();
    await group('Savings').click();
    await expect(budget.getByText(/Savings within bank.*₹2,000.00/)).toBeVisible();
    await budget.getByRole('combobox',{name:'Budget period'}).selectOption('date');
    await expect(total.locator('dd')).toHaveText(['₹1,500.00']);
    await budget.getByLabel('Date',{exact:true}).fill('2026-12-12');
    await expect(total.locator('dd')).toHaveText(['₹800.00']);
    await expect(group('Record payment / expense')).toHaveCount(0);
    await budget.getByRole('combobox',{name:'Budget period'}).selectOption('month');
    await group('Household').click();
    await group('Monthly bills ₹100.00 / ₹5,000.00').click();
    await detail.getByRole('button',{name:'Add bill',exact:true}).click();
    const billForm=shell.locator('form[data-flow=bill]');
    await expect(billForm.locator('input[name=category]')).toHaveValue('monthlyBillBudget');
    await expect(billForm.locator('select[name=billType] option[value=emi], select[name=billType] option[value=school]')).toHaveCount(0);
    await billForm.locator('select[name=billType]').selectOption('other');
    await billForm.locator('input[name=amount]').fill('1500');
    await billForm.locator('input[name=dueDate]').fill('2026-12-23');
    await billForm.locator('[name=note]').fill('Maintenance');
    await billForm.locator('button[type=submit]').click();
    await expect(billForm).not.toBeVisible();
    expect(seed.writes).toHaveLength(2);
    expect(seed.writes[1]).toMatchObject({kind:'bill',category:'monthlyBillBudget',amountMinor:'150000',dueDate:'2026-12-23'});
    expect(seed.records.at(-1)?.entry.postings).toEqual([]);
    await group('Monthly bills ₹100.00 / ₹5,500.00').click();
    await expect(detail.locator('dl > div').filter({hasText:'Allocated to bills'}).getByText('₹5,500.00',{exact:true})).toBeVisible();
    await expect(detail.getByText(/Not yet allocated|More needed/u)).toHaveCount(0);
    await expect(detail.getByRole('button',{name:/Home mobile.*1234/}).getByRole('img',{name:'Paid',exact:true})).toBeVisible();
    await expect(detail.getByRole('button',{name:/Maintenance/}).getByRole('img',{name:'Paid',exact:true})).toHaveCount(0);
    await capture('07-automatic-allocation-and-paid');
    await expect(detail.getByRole('button',{name:'Set budget',exact:true})).toHaveCount(0);
    expect(seed.writes).toHaveLength(2);
    const billsReport = await downloadReport(detail,'Monthly-bills');
    expect(billsReport.text).toMatch(/Monthly bills.*₹100\.00/);
    expect(billsReport.text).not.toMatch(/₹800\.00|₹1,400\.00/);
    await detail.getByRole('button',{name:/Home mobile.*1234/}).click();
    const paidReport = await downloadReport(detail,'Home-mobile-paid');
    expect(paidReport.text).toMatch(/1234.*₹100\.00.*Paid: ₹100\.00.*₹0\.00/);
    expect(paidReport.text).not.toMatch(/5678|Electricity|₹1,500\.00/);
    expect(seed.writes).toHaveLength(2);
    expect(seed.records.slice(0,commands.length).map(row=>row.entry.command)).toEqual(commands);
});

test('Daily Ledger filters exact budget dates and reports EMI separately', async ({page}, info) => {
    test.setTimeout(65_000);
    const seed = dailyFixture();
    const header = (n:number, date:string, note='')=>({version:1 as const,
        id:'01234567-1234-4567-8910-' + String(n).padStart(12,'0'),date,note});
    const makeBill = (n:number, billType:'emi'|'electricity') => post({...header(n,'2026-11-26'),kind:'bill',
        billType,category:'monthlyBillBudget',dueDate:'2026-12-05',amountMinor:'12000'});
    const emi = makeBill(81,'emi'), electricity = makeBill(82,'electricity');
    const pay = (n:number, date:string, bill:Entry, amountMinor:string) => post({...header(n,date),kind:'billPay',
        wallet:'cash',obligationId:bill.command.id,amountMinor},bill);
    const spend = (n:number, date:string, amountMinor:string, note:string) => post({...header(n,date,note),
        kind:'expense', wallet:'cash',category:'food',categoryLabel:'Groceries',amountMinor});
    const extra = [emi,electricity,spend(83,'2026-11-29','900','Before range'),
        spend(84,'2026-11-30','4000','At first endpoint'),pay(85,'2026-12-01',emi,'10000'),
        pay(86,'2026-12-02',electricity,'2000'),spend(87,'2026-12-03','3000','After range')];
    for (const entry of extra) seed.records.push({revision:String(seed.records.length+1),entry});
    await openDailyShell(page,false,'2026-12-08T06:30:00Z',seed,'₹881.00');
    const shell=page.locator('.module-shell');
    await shell.locator('.ms-bottom').getByRole('button',{name:'Budget',exact:true}).click();
    const budget=shell.locator('.daily-budget-dashboard');
    const period=budget.getByRole('combobox',{name:'Budget period'});
    await period.selectOption('range');
    await budget.getByLabel('Start date').fill('2026-11-30');
    await budget.getByLabel('End date').fill('2026-12-02');
    await expect(budget.locator('.r3-range-totals dd')).toHaveText(['₹810.00','₹690.00','₹100.00','₹20.00']);
    await expect(budget.getByRole('button',{name:'Set budget',exact:true})).toHaveCount(0);
    await expect(budget.getByRole('button',{name:'Record payment / expense',exact:true})).toHaveCount(0);
    await expect(budget.locator('.r3-budget-groups')).toHaveCount(0);
    const bounds = await Promise.all([period.boundingBox(), budget.getByLabel('Start date').boundingBox(), budget.getByLabel('End date').boundingBox()]);
    expect(bounds.every(box => box && Math.abs(box.y + box.height - bounds[0]!.y - bounds[0]!.height) < 2)).toBe(true);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const wide = budget.locator('.r3-range-wide');
    if (info.project.name === 'central-mobile') await expect(wide).toBeHidden();
    else await expect(wide).toBeVisible();
    await expect(wide.getByText('At first endpoint',{exact:true})).toBeAttached();
    await expect(wide.getByText('Before range',{exact:true})).toHaveCount(0);
    await expect(wide.getByText('After range',{exact:true})).toHaveCount(0);
    await page.screenshot({path:info.outputPath('budget-date-range.png'),animations:'disabled'});
    await page.evaluate(() => {
        window.open = () => null;
        new MutationObserver(() => {
            const table = [...document.querySelectorAll('body > div table')].find(item =>
                item.closest<HTMLElement>('body > div')?.style.left === '-10000px');
            if (table) Reflect.set(window, '__rangePdfText', table.parentElement?.textContent);
        }).observe(document.body,{childList:true,subtree:true});
    });
    const downloadRange = async (context: ReturnType<typeof page.locator>, name:string) => {
        const pdfEvent=page.waitForEvent('download');
        await context.getByRole('button',{name:'Download PDF',exact:true}).click();
        const pdf=await pdfEvent;
        await pdf.saveAs(info.outputPath(name));
        expect(readFileSync(info.outputPath(name)).subarray(0,4).toString()).toBe('%PDF');
        const contents = await page.evaluate(()=> String(Reflect.get(window,'__rangePdfText')));
        for (const value of ['2026-11-30','2026-12-02','Sub-category','Groceries','Monthly bills','Electricity','₹810.00'])
            expect(contents).toContain(value);
        expect(contents).not.toContain('Before range');
        expect(contents).not.toContain('After range');
    };
    await downloadRange(budget,'budget-range-statement.pdf');
    await budget.getByLabel('End date').fill('2026-11-29');
    await expect(budget.getByRole('alert')).toHaveText(/Enter both dates in order/);
    await expect(budget.locator('.r3-range-totals')).toHaveCount(0);
    await period.selectOption('month');
    await expect(budget.getByRole('button',{name:'Record payment / expense',exact:true})).toBeVisible();
    await expect(budget.locator('.r3-budget-amount--spent dd')).toHaveText('₹800.00');

    await (await dailyMenu(page)).getByRole('button',{name:'Reports',exact:true}).click();
    const report=shell.locator('.daily-report-page');
    const monthPicker = report.locator('input[type=month]');
    const yearPicker = report.getByRole('combobox',{name:'Year',exact:true});
    const startDate = report.getByLabel('Start date');
    await expect(monthPicker).toBeVisible();
    await expect(yearPicker).toHaveCount(0);
    await expect(startDate).toHaveCount(0);
    await expect(report.locator('li').filter({has:page.getByText('EMI',{exact:true})})).toHaveText(/EMI.*₹100\.00/);
    await expect(report.locator('li').filter({has:page.getByText('Monthly bills',{exact:true})})).toHaveText(/Monthly bills.*₹20\.00/);
    await expect(report.locator('.daily-page-summary')).toContainText('₹800.00');
    await page.screenshot({path:info.outputPath('reports-emi-month.png'),animations:'disabled'});
    const verifyWorkbook = async (filename:string) => {
        const event=page.waitForEvent('download');
        await report.getByRole('button',{name:'Download statement',exact:true}).click();
        const file=await event;
        await file.saveAs(info.outputPath(filename));
        const sheet=strFromU8(unzipSync(readFileSync(info.outputPath(filename)))['xl/worksheets/sheet1.xml']);
        expect(sheet.match(/>EMI</g)).toHaveLength(1);
        expect(sheet.match(/>Monthly bills</g)).toHaveLength(1);
        expect(sheet).toMatch(/>EMI<.*?<t xml:space="preserve">₹100\.00</s);
        expect(sheet).toMatch(/>Monthly bills<.*?<t xml:space="preserve">₹20\.00</s);
    };
    await verifyWorkbook('monthly-emi.xlsx');
    await report.getByRole('button',{name:'Year',exact:true}).click();
    await expect(yearPicker).toBeVisible();
    await expect(monthPicker).toHaveCount(0);
    await expect(startDate).toHaveCount(0);
    await expect(report.locator('li').filter({has:page.getByText('EMI',{exact:true})})).toHaveText(/EMI.*₹100\.00/);
    await verifyWorkbook('yearly-emi.xlsx');
    await report.getByRole('button',{name:'Date range',exact:true}).click();
    await expect(startDate).toBeVisible();
    await expect(monthPicker).toHaveCount(0);
    await expect(yearPicker).toHaveCount(0);
    await report.getByLabel('Start date').fill('2026-11-30');
    await report.getByLabel('End date').fill('2026-12-02');
    await expect(report.locator('.r3-range-totals dd')).toHaveText(['₹810.00','₹690.00','₹100.00','₹20.00']);
    await expect(report.getByRole('button',{name:'Download statement',exact:true})).toHaveCount(0);
    await page.screenshot({path:info.outputPath('reports-date-range.png'),animations:'disabled'});
    await downloadRange(report,'reports-range-statement.pdf');
    expect(seed.writes).toHaveLength(0);
});

test('Daily Ledger shows a verified bill discrepancy without writing', async ({page}, info) => {
    const seed = dailyFixture();
    const base = {version:1 as const,date:'2026-12-08',note:''};
    const bill = post({...base,id:'01234567-1234-4567-8910-000000000091',kind:'bill',
        category:'monthlyBillBudget',billType:'electricity',dueDate:'2026-12-12',amountMinor:'95000'});
    const payment = post({...base,id:'01234567-1234-4567-8910-000000000092',kind:'billPay',
        obligationId:bill.command.id,wallet:'cash',amountMinor:'10000'},bill);
    seed.records.push({revision:String(seed.records.length+1),entry:bill},
        {revision:String(seed.records.length+2),entry:{...payment,postings:[]}});
    await openDailyShell(page,false,'2026-12-08T06:30:00Z',seed);
    const shell = page.locator('.module-shell');
    await shell.getByText('Bill discrepancies (1)',{exact:true}).click();
    await expect(shell.getByText('The payment amount does not match the ledger posting.')).toBeVisible();
    await expect(shell.getByText('To protect the existing ledger, this entry cannot be changed here.')).toBeVisible();
    await page.screenshot({path:info.outputPath('bill-discrepancy.png')});
    await shell.locator('.ms-bottom').getByRole('button',{name:'Budget',exact:true}).click();
    await expect(shell.getByText('Bill discrepancies (1)',{exact:true})).toBeVisible();
    expect(seed.writes).toHaveLength(0);
});

test('Daily Ledger Monthly bill edit validates values and updates only its A4 statement', async ({page}, info) => {
    test.setTimeout(65_000);
    const seed=dailyFixture(false,true);
    const base={version:1 as const,date:'2026-12-02',kind:'bill' as const,billType:'electricity' as const,category:'monthlyBillBudget' as const};
    const bill={...base,id:'01234567-1234-4567-8910-100000000001',note:'Sample electricity',amountMinor:'90000',dueDate:'2026-12-20'};
    const paid={...base,id:'01234567-1234-4567-8910-100000000002',note:'Sample paid bill',amountMinor:'50000',dueDate:'2026-12-22'};
    const payment:Command={kind:'billPay',version:1,id:'01234567-1234-4567-8910-100000000003',date:'2026-12-05',note:'',
        obligationId:paid.id,amountMinor:'10000',wallet:'cash'};
    [post(bill),post(paid),post(payment,post(paid))].forEach(entry=>seed.records.push({revision:String(seed.records.length+1),entry}));
    await openDailyShell(page,false,'2026-12-08T06:30:00Z',seed,'₹980.00');
    const shell=page.locator('.module-shell');
    const board=shell.locator('.daily-budget-dashboard');
    const detail=shell.locator('dialog.daily-detail-dialog');
    const edit=detail.getByRole('button',{name:'Edit bill',exact:true});
    const form=detail.getByRole('form',{name:'Edit bill'});
    const amount=form.getByLabel('Amount',{exact:true});
    const due=form.getByLabel('Due date',{exact:true});
    const save=form.getByRole('button',{name:'Save',exact:true});
    const capture=(name:string)=>page.screenshot({path:info.outputPath(name+'.png'),scale:'css',animations:'disabled'});
    await shell.locator('.ms-bottom').getByRole('button',{name:'Budget',exact:true}).click();
    await board.getByRole('button',{name:'Household',exact:true}).click();
    await board.getByRole('button',{name:/^Monthly bills/}).click();
    await detail.getByRole('button',{name:/Sample paid bill/}).click();
    await expect(edit).toHaveCount(0);
    await expect(detail.getByText(/recorded payment.*locked/)).toBeVisible();
    await capture('04-paid-bill-protected');
    await detail.getByRole('button',{name:'Monthly bills',exact:true}).click();
    await detail.getByRole('button',{name:/Sample electricity/}).click();
    const pay=await detail.getByRole('button',{name:'Pay bill',exact:true}).boundingBox();
    const editBox=await edit.boundingBox();
    expect(editBox!.x).toBeGreaterThan(pay!.x+pay!.width-1);
    expect(Math.abs(editBox!.y-pay!.y)).toBeLessThan(4);
    await capture('01-edit-bill-at-right');
    await edit.click();
    await expect(form.getByText('Expense category · Monthly bills',{exact:true})).toBeVisible();
    await save.click();
    await expect(form.getByText('Nothing changed.',{exact:true})).toBeVisible();
    await amount.fill('0');
    await due.fill('2026-12-01');
    await save.click();
    await expect(amount).toHaveAttribute('aria-invalid','true');
    await expect(due).toHaveAttribute('aria-invalid','true');
    expect(seed.writes).toHaveLength(0);
    await amount.fill('950');
    await due.fill('2026-12-24');
    await expect(form.locator('.r3-bill-diff')).toContainText('₹900.00 → ₹950.00');
    await expect(form.locator('.r3-bill-diff')).toContainText('2026-12-20 → 2026-12-24');
    await capture('02-only-changed-values');
    await save.click();
    await expect(detail.getByRole('status')).toHaveText('Bill updated');
    await expect(detail.getByText('2026-12-24',{exact:true})).toBeVisible();
    expect(seed.writes).toHaveLength(2);
    expect(seed.writes[1]).toMatchObject({kind:'bill',amountMinor:'95000',dueDate:'2026-12-24',category:'monthlyBillBudget',correctionOf:bill.id});
    expect(seed.records.slice(-2).flatMap(row=>row.entry.postings)).toEqual([]);
    expect(seed.records.find(row=>row.entry.command.id===payment.id)?.entry).toEqual(post(payment,post(paid)));
    await capture('03-bill-updated');
    await page.evaluate(()=>{
        window.open=()=>null;
        const observer=new MutationObserver(()=>{
            const preview=[...document.querySelectorAll<HTMLElement>('body > div')].find(node=>node.style.left==='-10000px' && node.querySelector('table'));
            if(preview) Object.assign(window,{billPdfText:preview.textContent});
        });
        observer.observe(document.body,{childList:true,subtree:true});
    });
    const pending=page.waitForEvent('download');
    await detail.getByRole('button',{name:'Download PDF',exact:true}).click();
    const pdf=await pending;
    await pdf.saveAs(info.outputPath('Updated-electricity-bill-A4.pdf'));
    expect(readFileSync(info.outputPath('Updated-electricity-bill-A4.pdf')).subarray(0,4).toString()).toBe('%PDF');
    const proof=await page.evaluate(()=>Reflect.get(window,'billPdfText'));
    expect(proof).toMatch(/Sample electricity.*₹950\.00.*2026-12-24/);
    expect(proof).not.toMatch(/Sample paid bill|₹900\.00|2026-12-20/);
});

test('Daily Ledger R3 EMI card opens monthly instalments and isolated statements', async ({page}, info) => {
    test.setTimeout(65_000);
    const seed=dailyFixture();
    const id=(n:number)=>'12345678-9123-4567-8910-'+String(n).padStart(12,'0');
    function bill(n:number,note:string,amountMinor:string,dueDate:string,billType:'emi'|'electricity'='emi'): Command {
        return {kind:'bill',version:1,id:id(n),date:'2026-12-01',billType,category:'monthlyBillBudget',note,amountMinor,dueDate};
    }
    const appliance=bill(1,'Appliance EMI','50000','2026-12-19');
    const scooter=bill(2,'Scooter EMI','75000','2026-12-25');
    const january=bill(3,'January only EMI','40000','2027-01-10');
    const electricity=bill(4,'Power Bill','30000','2026-12-23','electricity');
    const firstPay:Command={kind:'billPay',version:1,id:id(5),date:'2026-12-05',obligationId:id(1),wallet:'cash',amountMinor:'10000',note:'First instalment payment'};
    [post(appliance),post(scooter),post(january),post(electricity),post(firstPay,post(appliance))].forEach(entry=>seed.records.push({revision:String(seed.records.length+1),entry}));
    await openDailyShell(page,false,'2026-12-08T06:30:00Z',seed,'₹980.00');
    const shell=page.locator('.module-shell');
    const budget=shell.locator('.daily-budget-dashboard');
    const detail=shell.locator('dialog.daily-detail-dialog');
    const total=budget.locator('.daily-budget-totals');
    const snapshot=(name:string)=>page.screenshot({path:info.outputPath(name+'.png'),animations:'disabled',scale:'css'});
    await shell.locator('.ms-bottom').getByRole('button',{name:'Budget',exact:true}).click();
    await expect(total.locator('dd').nth(1)).toHaveText('₹750.00');
    await budget.getByRole('button',{name:/^Spending details · /}).click();
    const spending=budget.getByRole('region',{name:'Spending details'});
    await expect(spending.getByRole('button',{name:'EMI ₹100.00'})).toBeVisible();
    await expect(spending.getByRole('button',{name:/Monthly bills/})).toHaveCount(0);
    await budget.getByRole('button',{name:'Household',exact:true}).click();
    const card=budget.getByRole('button',{name:/^EMI\s*₹1,250\.00$/});
    await expect(card.locator('..')).toHaveClass(/r3-budget-card/);
    await expect(card.locator('..')).toContainText(/Paid.*₹100\.00.*Outstanding.*₹1,150\.00/);
    await snapshot('01-emi-household-card');
    await card.click();
    await expect(detail.getByRole('heading',{name:'EMI',exact:true})).toBeVisible();
    await expect(detail.getByRole('button',{name:/Appliance EMI.*2026-12-19.*₹500/})).toBeVisible();
    await expect(detail.getByRole('button',{name:/Scooter EMI.*2026-12-25.*₹750/})).toBeVisible();
    await expect(detail.getByText(/January only|Power Bill/)).toHaveCount(0);
    await expect(detail.locator('.r3-budget-statement-table')).toContainText('First instalment payment');
    await expect(detail.getByRole('button',{name:/Appliance EMI/})).not.toHaveAttribute('data-paid','true');
    await expect(detail.getByRole('button',{name:'Set budget',exact:true})).toHaveCount(0);
    await snapshot('02-emi-month-details');

    await page.evaluate(() => {
        window.open = () => null;
        const results: { text: string; alignment: string; note: number }[] = [];
        Object.assign(window,{__emiProof:results});
        const seen=new WeakSet<Element>();
        new MutationObserver(() => {
            for(const node of document.querySelectorAll('body > div')) {
                if (!(node instanceof HTMLElement) || seen.has(node) || node.style.left !== '-10000px') continue;
                const cells=node.querySelector('table')?.rows[0]?.cells;
                if (!cells?.[2]) continue;
                seen.add(node);
                results.push({text:node.textContent??'',alignment:getComputedStyle(cells[2]).textAlign,note:cells[1].getBoundingClientRect().width});
            }
        }).observe(document.body,{childList:true,subtree:true});
    });
    async function download(name:string) {
        const pending=page.waitForEvent('download');
        await detail.getByRole('button',{name:'Download PDF'}).click();
        const file=await pending;
        await file.saveAs(info.outputPath(name+'.pdf'));
        expect(readFileSync(info.outputPath(name+'.pdf')).subarray(0,4).toString()).toBe('%PDF');
        const proof=await page.evaluate(()=> (Reflect.get(window,'__emiProof') as {text:string;alignment:string;note:number}[]).at(-1)!);
        expect(proof.alignment).toBe('right');
        expect(proof.note).toBeGreaterThan(430);
        return proof.text;
    }
    const monthPdf=await download('EMI-December');
    expect(monthPdf).toContain('2026-12-31');
    expect(monthPdf).toMatch(/2026-12-19.*Appliance EMI.*2026-12-25.*Scooter EMI/);
    expect(monthPdf).not.toMatch(/Power Bill|January only/);
    await detail.getByRole('button',{name:/Appliance EMI.*2026-12-19/}).click();
    await expect(detail.getByText('₹400.00',{exact:true})).toBeVisible();
    await expect(detail.locator('dl > div').filter({hasText:/^Paid/}).locator('dd')).toHaveText('₹100.00');
    await snapshot('03-emi-selected');
    const singlePdf=await download('EMI-Appliance');
    expect(singlePdf).toMatch(/Appliance EMI.*First instalment payment.*Paid: ₹100\.00/);
    expect(singlePdf).not.toMatch(/Scooter|Power Bill|January only/);
    await detail.getByRole('button',{name:'Pay bill',exact:true}).click();
    const pay=shell.locator('form[data-flow=billPay]');
    await pay.locator('[name=amount]').fill('50');
    await pay.getByRole('button',{name:'Save',exact:true}).click();
    await expect(card.locator('..')).toContainText(/Paid.*₹150\.00.*Outstanding.*₹1,100\.00/);
    expect(seed.writes).toHaveLength(1);
    expect(seed.writes[0]).toMatchObject({kind:'billPay',obligationId:id(1),amountMinor:'5000'});
    await card.click();
    await detail.getByRole('button',{name:'Add instalment',exact:true}).click();
    const add=shell.locator('form[data-flow=bill]');
    await expect(add.locator('[name=billType]')).toHaveValue('emi');
    await expect(add.locator('[name=category]')).toHaveValue('monthlyBillBudget');
    await add.locator('[name=amount]').fill('250');
    await add.locator('[name=dueDate]').fill('2026-12-28');
    await add.locator('[name=note]').fill('Phone instalment');
    await add.getByRole('button',{name:'Save',exact:true}).click();
    await expect.poll(()=>seed.writes.length).toBe(2);
    expect(seed.records.at(-1)?.entry.postings).toEqual([]);
    await expect(budget.getByRole('button',{name:/^EMI\s*₹1,500\.00$/})).toBeVisible();
    await budget.getByRole('button',{name:/^EMI\s*₹1,500\.00$/}).click();
    await detail.getByRole('button',{name:/Phone instalment/}).click();
    await detail.getByRole('button',{name:'Pay bill',exact:true}).click();
    await pay.locator('[name=amount]').fill('250');
    await pay.getByRole('button',{name:'Save',exact:true}).click();
    await expect.poll(()=>seed.writes.length).toBe(3);
    await budget.getByRole('button',{name:/^EMI\s*₹1,500\.00$/}).click();
    await expect(detail.getByRole('button',{name:/Phone instalment/})).toHaveAttribute('data-paid','true');
    await expect(detail.getByRole('button',{name:/Phone instalment/}).getByRole('img',{name:'Paid'})).toBeVisible();
    await snapshot('04-emi-paid');
    await detail.getByRole('button',{name:'Cancel',exact:true}).click();

    await budget.getByRole('button',{name:/^Monthly bills/}).click();
    await expect(detail.getByRole('button',{name:/Power Bill/})).toBeVisible();
    await expect(detail.getByText(/Appliance EMI|Scooter EMI|Phone instalment/)).toHaveCount(0);
});

test('R3 Budget master categories preserve stable IDs and never change prior transactions', async ({page}) => {
    const seed = await openDailyShell(page);
    const shell = page.locator('.module-shell');
    const nav = shell.locator('.ms-bottom');
    await nav.getByRole('button', {name:'Budget',exact:true}).click();
    const budget = shell.locator('.daily-budget-dashboard');
    const manage = budget.getByRole('region', {name:'Manage categories'});
    const row = (caption:string) => manage.locator('li').filter({has:page.getByText(caption,{exact:true})});
    const add = manage.getByRole('button',{name:'Add master category',exact:true});
    const form = manage.locator('form');
    const name = form.getByRole('textbox',{name:'Category name'});
    const parent = form.getByRole('combobox',{name:'Parent category'});
    const save = form.getByRole('button',{name:'Save category',exact:true});
    const oldRoot = seed.categories[0];
    const history = structuredClone(seed.records);

    await add.click();
    await expect(parent).toHaveValue('');
    await name.fill('Canceled category');
    await form.getByRole('button',{name:'Cancel',exact:true}).click();
    await expect(form).toHaveCount(0);
    expect(seed.categoryWrites).toHaveLength(0);
    expect(seed.categories).toHaveLength(2);

    await add.click();
    await name.fill('Mapping travel');
    await save.click();
    await expect(row('Mapping travel')).toBeVisible();
    const root = seed.categories.find(r=>r.name==='Mapping travel')!;
    expect(root).toMatchObject({revision:1,parentId:null,retired:false});
    await row('Mapping travel').getByRole('button',{name:'Add subcategory',exact:true}).click();
    await expect(parent).toHaveValue(root.id);
    await name.fill('Bus');
    await save.click();
    await expect(row('Mapping travel › Bus')).toBeVisible();
    const bus = seed.categories.find(r=>r.name==='Bus')!;
    expect(bus).toMatchObject({parentId:root.id,revision:1});

    await add.click();
    await parent.selectOption(root.id);
    await name.fill('Rail');
    await save.click();
    await expect(row('Mapping travel › Rail')).toBeVisible();
    const rail = seed.categories.find(r=>r.name==='Rail')!;
    expect(rail.parentId).toBe(root.id);
    expect(rail.id).not.toBe(bus.id);

    await row(oldRoot.name).getByRole('button',{name:'Rename',exact:true}).click();
    await expect(name).toHaveValue(oldRoot.name);
    await name.fill('Renamed groceries');
    await save.click();
    await expect(row('Renamed groceries')).toBeVisible();
    expect(seed.categories.find(r=>r.id===oldRoot.id)).toMatchObject({name:'Renamed groceries',revision:2});

    const busRow = row('Mapping travel › Bus');
    await busRow.getByRole('button',{name:'Retire',exact:true}).click();
    await busRow.getByRole('button',{name:'Back',exact:true}).click();
    await expect(busRow.getByRole('button',{name:'Confirm retire'})).toHaveCount(0);
    expect(seed.categoryWrites).toHaveLength(4);
    await busRow.getByRole('button',{name:'Retire',exact:true}).click();
    await busRow.getByRole('button',{name:'Confirm retire',exact:true}).click();
    const retired = row('Mapping travel › Bus (Retired)');
    await expect(retired).toBeVisible();
    await expect(retired.getByRole('button',{name:'Rename'})).toHaveCount(0);
    expect(seed.categoryWrites.at(-1)).toEqual({id:bus.id,parentId:root.id,name:'Bus',expectedRevision:1,retire:true});

    await shell.getByRole('button',{name:'Back',exact:true}).click();
    await expect(shell.locator('.ms-cash')).toHaveText('₹1,080.00');
    await shell.locator('.dl-r3-tile[data-action=today]').click();
    await shell.getByRole('region',{name:'Today’s transactions'}).getByRole('button',{name:'Money paid',exact:true}).click();
    const expense = shell.locator('form[data-flow=expense]');
    const choice = expense.getByRole('combobox',{name:'Category',exact:true});
    await expect(choice.getByRole('option',{name:'Renamed groceries'})).toHaveAttribute('value','master:'+oldRoot.id);
    await choice.selectOption('master:'+root.id);
    const children = expense.getByRole('combobox',{name:'Sub-category',exact:true});
    await expect(children.getByRole('option',{name:'Rail',exact:true})).toHaveAttribute('value',rail.id);
    await expect(children.getByRole('option',{name:'Bus',exact:true})).toHaveCount(0);
    await expense.getByRole('button',{name:'Cancel',exact:true}).click();
    expect(seed.writes).toHaveLength(0);
    expect(seed.records).toEqual(history);
});

test('Daily Ledger R3 Household creates and keeps a category card without posting money', async ({page}, info) => {
    const seed=await openDailyShell(page);
    const shell=page.locator('.module-shell');
    const budget=shell.locator('.daily-budget-dashboard');
    const openHouse=async () => {
        await shell.locator('.ms-bottom').getByRole('button',{name:'Budget',exact:true}).click();
        await budget.getByRole('button',{name:'Household',exact:true}).click();
    };
    const capture=(name:string) => page.screenshot({path:info.outputPath(name+'.png'),animations:'disabled',scale:'css'});
    await openHouse();
    const add=budget.getByRole('button',{name:'Add category',exact:true});
    await expect(add.locator('svg')).toBeVisible();
    await capture('01-household-add-category');
    await add.click();
    const create=page.getByRole('dialog',{name:'Add category',exact:true});
    await create.getByRole('textbox',{name:'Category name'}).fill('Health');
    await create.getByRole('button',{name:'Cancel',exact:true}).click();
    expect(seed.categories).toHaveLength(2);
    expect(seed.writes).toHaveLength(0);
    await add.click();
    await create.getByRole('textbox',{name:'Category name'}).fill('Health');
    await capture('02-category-name-form');
    await create.getByRole('button',{name:'Save',exact:true}).click();
    await expect(create).not.toBeVisible();
    const card=budget.getByRole('button',{name:/^Health\s*₹/});
    await expect(card).toBeVisible();
    await expect(card.locator('..')).toContainText('No allocation');
    const saved=seed.categories.find(row=>row.name==='Health')!;
    expect(saved.parentId).toBe(householdCategoryRoot);
    expect(seed.writes).toHaveLength(0);
    await expect(card.locator('..')).toBeInViewport({ratio:.98});
    await capture('03-health-card-added');
    await card.click();
    const detail=shell.locator('.daily-detail-dialog');
    await expect(detail.getByRole('heading',{name:'Health',exact:true})).toBeVisible();
    await detail.getByRole('button',{name:/^Set budget/}).click();
    const plan=shell.locator('form[data-flow=budget]');
    await plan.locator('[name=amount]').fill('1000');
    await plan.getByRole('button',{name:'Save',exact:true}).click();
    await expect(card).toContainText('₹1,000.00');
    expect(seed.writes[0]).toMatchObject({kind:'budget',note:householdBudgetNote(saved.id),amountMinor:'100000'});
    expect(seed.records.at(-1)?.entry.postings).toEqual([]);
    await card.click();
    await detail.getByRole('button',{name:/^Money paid · Health/}).click();
    const expense=shell.locator('form[data-flow=expense]');
    await expect(expense.locator('[name=categoryMasterId]')).toHaveValue(saved.id);
    await expense.locator('[name=amount]').fill('25');
    await expense.getByRole('button',{name:'Save',exact:true}).click();
    await expect(card).toContainText('₹25.00');
    expect(seed.records.at(-1)?.categoryId).toBe(saved.id);
    expect(seed.writes[1]).toMatchObject({kind:'expense',category:'other',amountMinor:'2500'});
    await shell.getByRole('button',{name:'Back',exact:true}).click();
    await budget.getByRole('button',{name:'Other',exact:true}).click();
    await expect(budget.getByRole('button',{name:/^Health\s*₹/})).toHaveCount(0);
    await page.reload();
    const openLedger=page.getByRole('button',{name:/Daily accounts.*Open|Daily Ledger.*Open/i});
    await expect(openLedger.or(shell).first()).toBeVisible();
    if (await openLedger.isVisible()) await openLedger.click();
    await shell.locator('.ms-bottom').getByRole('button',{name:'Budget',exact:true}).click();
    const household=budget.getByRole('button',{name:'Household',exact:true});
    if (await household.isVisible()) await household.click();
    await expect(card).toContainText('₹25.00');
    expect(seed.writes).toHaveLength(2);
});

test('Daily Ledger R3 food: four categories and optional description', async ({page}, info) => {
    test.setTimeout(60_000);
    const seed=dailyFixture();
    const plan:Command={version:1,id:'5c022fff-3457-4cb6-b362-df8dbee4bf91',date:'2026-12-01',note:'',
        kind:'budget',category:'food',amountMinor:'300000'};
    seed.records.push({revision:String(seed.records.length+1),entry:post(plan)});
    await openDailyShell(page,false,'2026-12-08T06:30:00Z',seed);
    const shell=page.locator('.module-shell');
    const nav=shell.locator('.ms-bottom');
    const budget=shell.locator('.daily-budget-dashboard');
    const detail=shell.locator('dialog.daily-detail-dialog');
    const food=detail.getByRole('region',{name:'Food spending type'});
    const entry=shell.locator('form[data-flow=expense]');
    const capture=async (name:string)=>{
        await page.evaluate(()=>document.fonts.ready);
        expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await page.screenshot({path:info.outputPath(name+'.png'),scale:'css',animations:'disabled',fullPage:true});
    };
    await nav.getByRole('button',{name:'Budget',exact:true}).click();
    await budget.getByRole('button',{name:'Household',exact:true}).click();
    await budget.getByRole('button',{name:'Food ₹650.00 / ₹3,000.00',exact:true}).click();
    await expect(detail.getByText('Planned · ₹3,000.00',{exact:true})).toBeVisible();
    await expect(food.getByRole('listitem')).toHaveCount(4);
    await expect(food.getByRole('listitem')).toHaveText(['Groceries₹0.00','Vegetables₹0.00','Eating out₹0.00','Other food₹0.00']);
    await expect(food.getByText('Food without a sub-category · ₹650.00')).toBeVisible();
    await capture('01-food-four-options');
    await food.getByRole('button',{name:'Groceries ₹0.00',exact:true}).click();
    await expect(detail.getByRole('heading',{name:'Food / Groceries'})).toBeVisible();
    await expect(detail.getByRole('button',{name:'Download PDF'})).toBeDisabled();
    await expect(food).toHaveCount(0);
    await detail.getByRole('button',{name:'Money paid · Groceries',exact:true}).click();
    await expect(entry.getByRole('combobox',{name:'Food spending type'})).toHaveValue('foodGroceries');
    const description=entry.getByLabel('Description · Optional',{exact:true});
    await expect(description).toBeEmpty();
    expect(await description.getAttribute('required')).toBeNull();
    await expect(entry.locator('[name=dueDate]')).toHaveCount(0);
    await entry.locator('input[name=amount]').fill('200');
    await capture('02-groceries-optional-description');
    await entry.locator('button[type=submit]').click();
    await expect(entry).not.toBeVisible();
    expect(seed.writes).toHaveLength(1);
    expect(seed.writes[0]).toMatchObject({kind:'expense',category:'food',categoryLabel:'Groceries',amountMinor:'20000',note:''});
    await shell.getByRole('button',{name:'Back',exact:true}).click();
    await budget.getByRole('button',{name:'Record payment / expense',exact:true}).click();
    const chooser=budget.getByRole('region',{name:'Record payment / expense'});
    await chooser.getByRole('button',{name:'Food',exact:true}).click();
    await food.getByRole('button',{name:'Vegetables ₹0.00',exact:true}).click();
    await expect(detail.getByRole('heading',{name:'Food / Vegetables'})).toBeVisible();
    await detail.getByRole('button',{name:'Money paid · Vegetables',exact:true}).click();
    await entry.locator('input[name=amount]').fill('120');
    const firstLine='Sample market stall: fresh seasonal vegetables from the neighborhood shop';
    const fullNote=firstLine+'\nOnly the saved note keeps this second line';
    await entry.getByLabel('Description · Optional',{exact:true}).fill(fullNote);
    await capture('03-vegetables-with-description');
    await entry.locator('button[type=submit]').click();
    await expect(entry).not.toBeVisible();
    expect(seed.writes).toHaveLength(2);
    expect(seed.writes[1]).toMatchObject({kind:'expense',category:'food',categoryLabel:'Vegetables',amountMinor:'12000',note:fullNote});
    await expect(budget.locator('.daily-budget-totals dd')).toHaveText(['₹3,000.00','₹970.00','₹2,030.00']);
    await budget.getByRole('button',{name:'Household',exact:true}).click();
    await budget.getByRole('button',{name:'Food ₹970.00 / ₹3,000.00',exact:true}).click();
    await expect(food.getByRole('button',{name:'Groceries ₹200.00',exact:true})).toBeVisible();
    await expect(food.getByRole('button',{name:'Vegetables ₹120.00',exact:true})).toBeVisible();
    await expect(detail.getByText(/Sample market stall/)).toHaveCount(0);
    await expect(detail.getByRole('button',{name:'Download PDF'})).toBeEnabled();
    await capture('04-food-parent-summary');

    await page.evaluate(() => {
        window.open = () => null;
        const state = { previews: [] as string[], geometry: [] as {width: number; description: number; right: boolean; oneLine: boolean}[], share: '' };
        Object.assign(window, { __foodExportTest: state });
        const observed = new WeakSet<Element>();
        const observer = new MutationObserver(() => {
            for (const node of document.querySelectorAll('body > div')) {
                if (!(node instanceof HTMLElement) || node.style.left !== '-10000px' || observed.has(node) || !node.querySelector('table')) continue;
                observed.add(node);
                state.previews.push(node.textContent ?? '');
                const table = node.querySelector('table')!;
                const [, description, amount] = table.rows[1].cells;
                const rect = table.getBoundingClientRect();
                state.geometry.push({
                    width:rect.width, description:description.getBoundingClientRect().width,
                    right:amount.getBoundingClientRect().right === rect.right && getComputedStyle(amount).textAlign === 'right',
                    oneLine:getComputedStyle(description).textOverflow === 'ellipsis',
                });
            }
        });
        observer.observe(document.body, { childList: true, subtree:true });
        Object.defineProperty(navigator, 'canShare', { configurable:true, value:()=>true });
        Object.defineProperty(navigator, 'share', { configurable:true, value: async (data:ShareData) => {
            const file = data.files?.[0];
            if (!file) return;
            const magic = new TextDecoder().decode(await file.slice(0, 4).arrayBuffer());
            state.share = [file.type, magic, data.title].join('|');
        } });
    });
    const readPdfState = () => page.evaluate(() => Reflect.get(window,'__foodExportTest') as {previews:string[];geometry:{width:number;description:number;right:boolean;oneLine:boolean}[];share:string});
    const download = async (filename:string) => {
        const pending = page.waitForEvent('download');
        await detail.getByRole('button',{name:'Download PDF'}).click();
        const file = await pending;
        expect(file.suggestedFilename()).toMatch(/\.pdf$/);
        await file.saveAs(info.outputPath(filename));
        expect(readFileSync(info.outputPath(filename)).subarray(0,4).toString()).toBe('%PDF');
        await expect(detail.getByRole('button',{name:'Download PDF'})).toBeEnabled();
    };
    await download('Food-all-categories.pdf');
    const all=(await readPdfState()).previews.at(-1);
    expect(all).toContain('₹970.00');
    expect(all).toContain('₹200.00');
    expect(all).toContain(firstLine);
    expect(all).toContain('second line');
    await food.getByRole('button',{name:'Vegetables ₹120.00',exact:true}).click();
    await expect(detail.getByRole('heading',{name:'Food / Vegetables'})).toBeVisible();
    await expect(food).toHaveCount(0);
    const notes=detail.locator('td.r3-food-description');
    await expect(notes).toBeVisible();
    if ((page.viewportSize()?.width ?? 0) <= 680)
        await expect(notes.locator('.daily-single-line-description')).toHaveCSS('text-overflow','ellipsis');
    await expect(notes).toContainText(firstLine);
    await expect(notes).toContainText('second line');
    const wideColumns = async () => detail.getByRole('table').evaluate(table => {
        const cells = table.querySelectorAll('tbody tr:first-child td');
        const [date, note, amount] = [...cells].map(cell => cell.getBoundingClientRect());
        const outer = table.getBoundingClientRect();
        return { width:outer.width, description:note.width, date:date.width, amount:amount.width,
            rightAligned:amount.right === outer.right && getComputedStyle(cells[2]).textAlign === 'end' };
    });
    if ((page.viewportSize()?.width ?? 0) >= 1024) {
        const wide = await wideColumns();
        expect(wide.width).toBeGreaterThan(900);
        expect(wide.description).toBeGreaterThan(wide.date + wide.amount);
        expect(wide.rightAligned).toBe(true);
    }
    await expect(detail.getByText('₹200.00',{exact:true})).toHaveCount(0);
    await capture('05-vegetables-detail');
    if ((page.viewportSize()?.width ?? 0) < 768) {
        const initial=page.viewportSize()!;
        await page.setViewportSize({width:768,height:1024});
        await expect(notes).toBeVisible();
        const tablet = await wideColumns();
        expect(tablet.width).toBeGreaterThan(675);
        expect(tablet.description).toBeGreaterThan(tablet.date + tablet.amount);
        expect(tablet.rightAligned).toBe(true);
        await capture('06-tablet-description');
        await page.setViewportSize(initial);
    }
    await download('Food-Vegetables-only.pdf');
    const leaf=(await readPdfState()).previews.at(-1);
    expect(leaf).toContain('Food / Vegetables');
    expect(leaf).toContain(firstLine);
    for (const table of (await readPdfState()).geometry) {
        expect(table).toMatchObject({width:660,right:true,oneLine:false});
        expect(table.description).toBeGreaterThan(430);
    }
    expect(leaf).toContain('second line');
    expect(leaf).not.toMatch(/₹200\.00|₹650\.00/);
    await detail.getByRole('button',{name:'Share statement'}).click();
    await expect.poll(async ()=>(await readPdfState()).share).toBe('application/pdf|%PDF|Food / Vegetables');
    expect((await readPdfState()).previews.at(-1)).toBe(leaf);
    await detail.getByRole('button',{name:'Back',exact:true}).click();
    await food.getByRole('button',{name:'Groceries ₹200.00',exact:true}).click();
    await expect(detail.getByRole('heading',{name:'Food / Groceries'})).toBeVisible();
    await expect(detail.getByText(/Sample market stall/)).toHaveCount(0);
    await capture('07-groceries-detail');
    expect(seed.writes).toHaveLength(2);
    expect(seed.records.slice(0,seed.before.length)).toEqual(seed.before);
});

test('Daily Ledger party statement: compact preview and selected-party PDF', async ({page}, info) => {
    test.setTimeout(60_000);
    const seed = dailyFixture();
    const emptyId = '73caa444-3457-4cb6-b362-df8dbee4bf95';
    seed.records.push({revision:String(seed.records.length+1),entry:post({
        version:1,id:emptyId,kind:'person',name:'Unrelated fixture',date:'2026-12-01',note:'',
    })});
    const original = structuredClone(seed.records);
    const daily = await openDailyShell(page,false,undefined,seed);
    await page.getByRole('navigation').getByRole('button',{name:'Debts & Dues',exact:true}).click();
    const list = page.locator('.daily-party-list');
    const party = list.getByRole('button',{name:/Fixture Person/});
    const unrelated = list.getByRole('button',{name:/Unrelated fixture/});
    const search = list.getByRole('searchbox');
    await search.fill('unrelated');
    await expect(party).toHaveCount(0);
    await unrelated.click();
    const empty = page.locator('.daily-person-page');
    for (const action of ['Share statement','Download PDF','Print']) {
        await expect(empty.getByRole('button',{name:action,exact:true})).toBeDisabled();
    }
    await empty.getByRole('button',{name:'People',exact:true}).click();
    await search.fill('fixture person');
    await expect(unrelated).toHaveCount(0);
    await expect(party).toBeVisible();
    await search.clear();
    await expect(unrelated).toBeVisible();
    await expect(party).toContainText('₹100.00');
    const payable = page.locator('.daily-people-summary[data-direction=borrow]');
    await expect(payable).toContainText('₹30.00');
    await payable.click();
    await expect(payable).toHaveAttribute('aria-pressed','true');
    await expect(party).toContainText('₹30.00');
    await expect(party).not.toContainText('₹100.00');
    await payable.click();
    await expect(payable).toHaveAttribute('aria-pressed','false');
    await expect(party).toContainText('₹100.00');
    await party.click();
    const statement = page.locator('.daily-person-page');
    await expect(statement.getByRole('heading',{name:'Fixture Person'})).toBeVisible();
    await expect(statement.getByText('Closing balance').locator('..')).toContainText('₹70.00');
    const table = statement.getByRole('table');
    const cash = table.getByRole('row',{name:/03\/12\/26 Cash.*100[.]00/});
    await expect(cash.getByRole('button',{name:'Edit',exact:true})).toBeEnabled();
    await expect(cash.getByRole('button',{name:'Delete',exact:true})).toBeEnabled();
    await expect(table.getByRole('row',{name:/04\/12\/26 Cash.*30[.]00/})).toBeVisible();
    await expect(table.getByRole('columnheader',{name:'Balance',exact:true})).toHaveCount(0);
    expect(await table.evaluate(el => el.scrollWidth <= el.parentElement!.clientWidth + 1)).toBeTruthy();
    await page.screenshot({path:info.outputPath('party-statement.png'),fullPage:true});

    // Exercise the real Web download fallback, not a mocked PDF renderer.
    await page.evaluate(() => { window.open = () => null; });
    const profileRead = page.waitForResponse(r => r.url() === 'https://admin.example.test/api/v1/customer/profile' && r.request().method() === 'GET');
    const download = page.waitForEvent('download');
    await statement.getByRole('button',{name:'Download PDF'}).click();
    const pdf = await download;
    const issuerResponse = await profileRead;
    expect(issuerResponse.ok()).toBeTruthy();
    expect(issuerResponse.request().headers().authorization).toBe('Bearer test.access');
    await expect(statement).not.toContainText('Sample customer');
    expect(pdf.suggestedFilename()).toBe('Fixture-Person-ledger.pdf');
    const output = info.outputPath('party-statement.pdf');
    await pdf.saveAs(output);
    expect(readFileSync(output).subarray(0,5).toString()).toBe('%PDF-');
    await page.evaluate(() => {
        Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>false});
        const original = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype,'contentWindow')!.get!;
        Object.defineProperty(HTMLIFrameElement.prototype,'contentWindow',{configurable:true,get() {
            const frame=original.call(this) as Window | null;
            if (frame) frame.print=()=>{ document.body.dataset.partyPrint=frame.document.body.textContent ?? ''; };
            return frame;
        }});
    });
    const shared = page.waitForEvent('download');
    await statement.getByRole('button',{name:'Share statement',exact:true}).click();
    const sharedFile = await shared;
    expect(sharedFile.suggestedFilename()).toBe(pdf.suggestedFilename());
    expect(readFileSync((await sharedFile.path())!).subarray(0,5).toString()).toBe('%PDF-');
    const print = statement.getByRole('button',{name:'Print',exact:true});
    await print.click();
    await expect.poll(()=>page.locator('body').getAttribute('data-party-print')).toContain('Fixture Person');
    const printText = (await page.locator('body').getAttribute('data-party-print'))!;
    for (const fragment of ['Sample customer','₹100.00','₹30.00','₹70.00']) expect(printText).toContain(fragment);
    expect(printText).not.toContain('Unrelated fixture');
    await expect(print).toBeEnabled();
    await expect(page.locator('iframe')).toHaveCount(0);
    await statement.getByRole('button',{name:'People',exact:true}).click();
    await expect(statement).toHaveCount(0);
    await expect(party).toBeVisible();
    expect(daily.writes).toEqual([]);
    expect(daily.records).toEqual(original);
});

test('Daily Ledger A4 fills available row space and numbers every page', async ({page}, info) => {
    test.setTimeout(75_000);
    const seed = dailyFixture();
    const count = 128;
    const expectedRows: string[] = [];
    for(let n=1;n<=count;n++) {
        const serial=String(n).padStart(3,'0');
        const note='A4 row ' + serial + (n%17===0?' · Full description needs to wrap on paper. No words should be clipped when the line is longer. End of original note.':'');
        expectedRows.push(note);
        const source=post({version:1,id:'86753092-1111-4222-8333-'+serial.padStart(12,'0'),
            date:'2026-12-13',note,kind:'expense',wallet:'cash',category:'food',amountMinor:'100'});
        seed.records.push({revision:String(seed.records.length+1),entry:source});
    }
    await openDailyShell(page,false,'2026-12-13T06:00:00Z',seed,'₹952.00');
    const shell=page.locator('.module-shell');
    await shell.locator('.dl-r3-tile[data-action=today]').click();
    const statement=shell.getByRole('region',{name:'Today’s transactions'});
    await expect(statement.locator('tbody tr')).toHaveCount(15);
    await page.evaluate(() => {
        window.open=()=>null;
        new MutationObserver(() => {
            const wrapper = [...document.querySelectorAll<HTMLElement>('body > div')]
                .find(el=>el.style.left==='-10000px'&&el.querySelector('section table'));
            if (!wrapper) return;
            const sheets = [...wrapper.querySelectorAll('section')].flatMap(sheet=>{
                const table=sheet.querySelector('table');
                if(!table) return [];
                const tableRows=[...table.rows].slice(1);
                return [{
                    rows:tableRows.map(row=>row.cells[1].textContent ?? ''),
                    slack:sheet.offsetHeight-30-(table.getBoundingClientRect().bottom-sheet.getBoundingClientRect().top),
                    firstRowHeight:tableRows[0]?.getBoundingClientRect().height ?? 0,
                    height:sheet.offsetHeight,
                }];
            });
            Reflect.set(window,'__a4NumberedSheets',sheets);
        }).observe(document.body,{childList:true,subtree:true});
    });
    const pending=page.waitForEvent('download');
    await statement.getByRole('button',{name:'Download PDF',exact:true}).click();
    const file=info.outputPath('numbered-A4-statement.pdf');
    await (await pending).saveAs(file);
    const sheets=await page.evaluate(()=>Reflect.get(window,'__a4NumberedSheets') as
        {rows:string[];slack:number;firstRowHeight:number;height:number}[]);
    expect(sheets.flatMap(x=>x.rows)).toEqual(expectedRows);
    expect(sheets.length).toBeGreaterThanOrEqual(4);
    expect(sheets[0].rows.length).toBeGreaterThan(15);
    expect(sheets.every(x=>x.height===1023)).toBeTruthy();
    for (let i=0;i<sheets.length-1;i++) {
        expect(sheets[i].slack).toBeGreaterThanOrEqual(-1);
        expect(sheets[i].slack).toBeLessThan(sheets[i+1].firstRowHeight + 2);
    }
    const pdf=readFileSync(file).toString('latin1');
    expect((pdf.match(/\/Type\s*\/Page\b/gu)??[]).length).toBe(sheets.length);
    const content=[...pdf.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/gu)].map(m=>{
        try {return inflateSync(Buffer.from(m[1],'latin1')).toString('latin1');}
        catch {return m[1];}
    });
    expect(content.flatMap(value=>[...value.matchAll(/\((\d+ \/ \d+)\) Tj/gu)].map(m=>m[1])))
        .toEqual(sheets.map((_,i)=>(i+1)+' / '+sheets.length));
    await expect(statement.locator('tbody tr')).toHaveCount(15);
    expect(seed.writes).toEqual([]);
    writeFileSync(info.outputPath('a4-break-measurements.json'),JSON.stringify(sheets,null,2));
});

test('Daily Ledger transaction pages and complete multi-page statements', async ({page}, info) => {
    test.setTimeout(100_000);
    const seed = dailyFixture();
    const target = '2026-12-13';
    for (let n=1;n<=34;n++) {
        const note = 'Witness row ' + String(n).padStart(2,'0') + ' · Complete description available in the download.';
        const command = {version:1 as const, id:'86753090-1111-4222-8333-'+String(n).padStart(12,'0'),
            date:target,note,kind:'expense' as const,wallet:'cash' as const,category:'food' as const,amountMinor:'100'};
        seed.records.push({revision:String(seed.records.length+1),entry:post(command)});
    }
    await openDailyShell(page,false,'2026-12-13T06:00:00Z',seed,'₹1,046.00');
    const shell=page.locator('.module-shell');
    const nav=shell.locator('.ms-bottom');
    const fullExport = () => page.evaluate(() => {
        window.open=()=>null;
        new MutationObserver(() => {
            const wrapper = [...document.querySelectorAll<HTMLElement>('body > div')].find(el=>el.style.left==='-10000px' && el.querySelector('section table'));
            if (wrapper) Reflect.set(window,'__pagerPdfRows',[...wrapper.querySelectorAll('tr')]
                .map(el=>el.textContent ?? '').filter(line=>line.includes('Witness row')));
        }).observe(document.body,{childList:true,subtree:true});
    });
    await fullExport();
    const visitPages = async (surface:ReturnType<typeof page.locator>, body:ReturnType<typeof page.locator>) => {
        const toolbar=surface.getByRole('navigation',{name:'Transaction pages'});
        await expect(body.getByRole('row')).toHaveCount(15);
        const first=await body.getByRole('row').allTextContents();
        await toolbar.getByRole('button',{name:'Show more',exact:true}).click();
        await expect(toolbar.getByText('Page 2 / 3')).toBeVisible();
        const second=await body.getByRole('row').allTextContents();
        expect(second).toHaveLength(15);
        expect(second.every(value=>!first.includes(value))).toBeTruthy();
        await toolbar.getByRole('button',{name:'Next page',exact:true}).click();
        await expect(body.getByRole('row')).toHaveCount(4);
        expect((await body.getByRole('row').allTextContents()).every(value=>!first.includes(value)&&!second.includes(value))).toBeTruthy();
        await expect(toolbar.getByRole('button',{name:'Next page',exact:true})).toBeDisabled();
        await toolbar.getByRole('button',{name:'Previous page',exact:true}).click();
        expect(await body.getByRole('row').allTextContents()).toEqual(second);
    };
    const pdf = async (surface:ReturnType<typeof page.locator>, filename:string) => {
        const pending=page.waitForEvent('download');
        await surface.getByRole('button',{name:'Download PDF',exact:true}).click();
        await (await pending).saveAs(info.outputPath(filename));
        const captured=await page.evaluate(() => Reflect.get(window,'__pagerPdfRows') as string[]);
        expect(captured).toHaveLength(34);
        for(let n=1;n<=34;n++) expect(captured.filter(x=>x.includes('Witness row '+String(n).padStart(2,'0')))).toHaveLength(1);
        expect(captured.at(-1)).toContain('Complete description available in the download.');
        const bytes=readFileSync(info.outputPath(filename)).toString('latin1');
        expect((bytes.match(/\/Type\s*\/Page\b/gu)??[]).length).toBeGreaterThan(1);
    };
    await shell.locator('.dl-r3-tile[data-action=today]').click();
    const statement=shell.getByRole('region',{name:'Today’s transactions'});
    await visitPages(statement,statement.locator('tbody'));
    const todayPager=statement.getByRole('navigation',{name:'Transaction pages'});
    await todayPager.scrollIntoViewIfNeeded();
    await page.screenshot({path:info.outputPath('today-page-two.png'),scale:'css'});
    await pdf(statement,'today-complete-paged.pdf');
    await statement.getByRole('button',{name:'All transactions',exact:true}).click();
    const history=shell.getByRole('region',{name:'Transaction history',exact:true});
    await history.getByLabel('Month',{exact:true}).fill('2026-12');
    await expect(history.getByLabel('From date')).toHaveValue('2026-12-01');
    await expect(history.getByLabel('Through date')).toHaveValue(target);
    await history.getByLabel('From date').fill(target);
    await expect(history.getByLabel('Month',{exact:true})).toHaveValue('');
    await history.getByLabel('Through date').fill('2026-12-12');
    await expect(history.locator('tbody tr')).toHaveCount(0);
    await history.getByLabel('Through date').fill(target);
    const audit = history.getByRole('checkbox',{name:'Only cancellations and corrections'});
    await audit.check();
    await expect(history.locator('tbody tr')).toHaveCount(0);
    await audit.uncheck();
    await history.getByRole('searchbox').fill('Witness row');
    await visitPages(history,history.locator('tbody'));
    await pdf(history,'month-history-complete.pdf');
    await nav.getByRole('button',{name:'Budget',exact:true}).click();
    const budget=shell.locator('.daily-budget-dashboard');
    await budget.getByRole('combobox',{name:'Budget period'}).selectOption('range');
    await budget.getByLabel('Start date').fill(target);
    await budget.getByLabel('End date').fill(target);
    const list=budget.locator('.daily-range-details');
    if (info.project.name==='central-mobile') await list.locator('summary').click();
    await visitPages(budget,list.locator('tbody'));
    await pdf(budget,'budget-range-complete.pdf');
    await (await dailyMenu(page,true)).getByRole('button',{name:'Reports',exact:true}).click();
    const report=shell.locator('.daily-report-page');
    const detail=report.locator('details').filter({has:page.getByText('Transaction statement',{exact:true})});
    await detail.locator('summary').click();
    await expect(detail.locator('tbody tr')).toHaveCount(15);
    await detail.getByRole('button',{name:'Show more',exact:true}).click();
    await expect(detail.getByText('Page 2 / 3')).toBeVisible();
    await pdf(detail,'report-month-complete.pdf');
    await report.getByRole('button',{name:'Date range',exact:true}).click();
    await report.getByLabel('Start date').fill(target);
    await report.getByLabel('End date').fill(target);
    const rangeDetails=report.locator('.daily-range-details');
    if (info.project.name==='central-mobile') await rangeDetails.locator('summary').click();
    await visitPages(report,rangeDetails.locator('tbody'));
    await pdf(report,'report-range-complete.pdf');
    expect(seed.writes).toEqual([]);
});

test('Daily Ledger R3 Today: responsive statement and scoped A4', async ({page}, info) => {
    test.setTimeout(65_000);
    const seed = dailyFixture();
    const command = (n:number, note:string) => ({
        version:1 as const, id:'01234567-1234-4567-8910-'+String(n).padStart(12,'0'),
        date:'2026-12-13', wallet:'cash' as const, note,
    });
    const longDescription = 'School supplies from the local store, including notebooks and pencils for the December term. Original receipt reference stays at the end.';
    const sameDay: Command[] = [
        {...command(1,'Market cash received'), kind:'income', amountMinor:'20000'},
        {...command(2,longDescription), kind:'expense', category:'education', amountMinor:'3000'},
        {...command(3,'Short-term cash received'), kind:'borrow', personId:seed.personId, amountMinor:'10000'},
    ];
    seed.records.push(...sameDay.map((c,i)=>({revision:String(seed.records.length+i+1),entry:post(c)})));
    await openDailyShell(page,false,'2026-12-13T06:00:00Z',seed,'₹1,350.00');
    const shell = page.locator('.module-shell');
    await shell.locator('.dl-r3-tile[data-action=today]').click();
    const statement = shell.getByRole('region',{name:'Today’s transactions'});
    const body = statement.locator('tbody');
    await expect(statement.locator('header time')).toHaveText('13/12/2026');
    await expect(body.getByRole('row')).toHaveCount(3);
    const mobile = info.project.name==='central-mobile';
    await expect(body.getByText('Fixture Person',{exact:true}).filter({visible:true})).toBeVisible();
    await expect(statement.locator('dl dd')).toHaveText(['₹1,080.00','₹300.00','₹30.00','₹1,350.00','₹200.00','₹30.00']);
    await expect(statement.locator('tfoot tr').first().locator('td').filter({hasText:/₹/u})).toHaveText(['₹300.00','₹30.00']);
    await expect(statement.locator('tfoot tr').last()).toContainText('₹1,350.00');
    await expect(statement).not.toContainText('Fixture opening balance');
    await expect(body.getByRole('row').first()).toHaveCSS('display','table-row');
    await expect(statement.getByRole('columnheader')).toHaveCount(mobile ? 4 : 6);
    const long = body.locator('.daily-today-description').filter({hasText:'Original receipt reference'});
    await expect(long).toHaveText(longDescription);
    if (mobile) {
        await expect(long).toBeHidden();
        await expect(body.getByText('Education',{exact:true}).filter({visible:true})).toBeVisible();
        await expect(body.locator('time').first()).toHaveCSS('white-space','nowrap');
        await page.setViewportSize({width:320,height:744});
        expect(await statement.evaluate(el=>el.scrollWidth <= el.clientWidth+1)).toBeTruthy();
        await page.setViewportSize({width:412,height:839});
    } else {
        await expect(long).toBeVisible();
        await expect(body.getByText('Education',{exact:true}).filter({visible:true})).toBeVisible();
    }
    expect(await statement.evaluate(el=>el.scrollWidth <= el.clientWidth+1)).toBeTruthy();
    const statementWidth = () => statement.evaluate(el=>el.getBoundingClientRect().width / innerWidth);
    expect(await statementWidth()).toBeGreaterThan(mobile ? .90 : .95);
    await page.screenshot({path:info.outputPath('today-statement.png'),fullPage:true,scale:'css'});
    if (!mobile) {
        await page.setViewportSize({width:1024,height:768});
        expect(await statementWidth()).toBeGreaterThan(.95);
        await page.screenshot({path:info.outputPath('today-statement-tablet.png'),fullPage:true,scale:'css'});
        await page.setViewportSize({width:1366,height:900});
    }
    await page.evaluate(()=>{window.open=()=>null;});
    const download = page.waitForEvent('download');
    await statement.getByRole('button',{name:'Download PDF'}).click();
    const pdf = info.outputPath('today-statement.pdf');
    await (await download).saveAs(pdf);
    expect(readFileSync(pdf).subarray(0,5).toString()).toBe('%PDF-');
    expect(seed.writes).toEqual([]);
    for (const [name,flow] of [['Money received','income'],['Money paid','expense']]) {
        await statement.getByRole('button',{name,exact:true}).click();
        const entry = shell.locator('form[data-flow='+flow+']');
        await expect(entry).toBeVisible();
        await entry.getByRole('button',{name:'Cancel',exact:true}).click();
        await expect(entry).toHaveCount(0);
        await expect(statement).toBeVisible();
    }
    expect(seed.writes).toEqual([]);
    await statement.getByRole('button',{name:'All transactions'}).click();
    await expect(shell.getByText('Fixture opening balance',{exact:false}).first()).toBeVisible();
    await expect(shell.locator('.daily-ledger-filters input[type=date]').first()).toHaveValue('');
    await expect(shell.locator('.dl-r3-main')).toHaveCSS('max-width','720px');
});

test('Daily Ledger R3 Home shows three module entrances and retains quick payment', async ({page},info) => {
    const daily=await openDailyShell(page,true,'2026-12-08T06:30:00Z',dailyFixture(true,false,true));
    const shell=page.locator('.module-shell');
    const cards=shell.getByRole('region',{name:'Modules',exact:true});
    const back=shell.getByRole('button',{name:'Back',exact:true});
    await expect(shell).toHaveAttribute('data-page','home');
    await expect(cards.getByText(/Monthly Budget/u)).toBeVisible();
    await expect(cards.getByRole('button',{name:/Debts & Dues/u})).toBeVisible();
    await expect(cards.getByRole('button',{name:/Simple Business Accounts/u})).toBeVisible();
    await expect(shell.locator('[data-action=receive]')).toHaveCount(0);
    await expect(shell.locator('[data-action=payment]')).toHaveCount(0);
    const businessAmounts=cards.locator('.dl-r3-home-summary').filter({hasText:'Money in and out, without bills'});
    await expect(businessAmounts.locator('dd')).toHaveText(['•••','•••']);
    await businessAmounts.getByRole('button',{name:'Show business amounts'}).click();
    await expect(businessAmounts.getByRole('button',{name:'Hide business amounts'})).toBeVisible();
    await expect(businessAmounts.locator('dd')).not.toHaveText(['•••','•••']);
    await businessAmounts.getByRole('button',{name:'Hide business amounts'}).click();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    await page.screenshot({path:info.outputPath('Daily-Ledger-Three-Cards.png'),scale:'css',animations:'disabled'});
    await shell.getByRole('button',{name:'How this balance is calculated',exact:true}).click();
    const explanation=shell.getByRole('region',{name:'How this balance is calculated'});
    await expect(explanation.locator('dd')).toHaveText(['₹1,000.00','₹830.00','₹750.00','₹1,080.00']);
    await expect(explanation.getByText('A past debt added for a person',{exact:false})).toBeVisible();
    await expect(explanation.getByText('Party dues and unpaid household bills',{exact:false})).toBeVisible();
    await expect(explanation.locator('button,input')).toHaveCount(0);
    if (info.project.name==='central-desktop') await expect(shell.locator('.dl-r3-main')).toHaveCSS('max-width','none');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    await page.screenshot({path:info.outputPath('Daily-Ledger-Balance.png'),scale:'css',fullPage:true});
    await back.click();
    await expect(shell).toHaveAttribute('data-page','home');
    await shell.locator('[data-action=today]').click();
    await shell.getByRole('region',{name:'Today’s transactions'}).getByRole('button',{name:'Money received',exact:true}).click();
    const income=shell.locator('form[data-flow=income]');
    await expect(income).toBeVisible();
    await income.getByRole('button',{name:'Search or select name',exact:true}).click();
    await income.getByRole('option',{name:'+ Add party',exact:true}).click();
    const add=page.getByRole('dialog',{name:'Add person',exact:true});
    const prior=add.getByLabel('Prior balance date (optional)');
    await expect(prior).toHaveAttribute('max','2026-12-08');
    await prior.fill('2020-03-17');
    await expect(prior).toHaveValue('2020-03-17');
    expect(daily.writes).toEqual([]);
    await add.getByRole('textbox',{name:'Person’s name'}).fill('Historical fixture');
    await add.getByLabel('Opening due (optional)').fill('42.05');
    await add.getByLabel('Enter the source of the opening balance').selectOption('openingReceivable');
    await add.getByRole('button',{name:'Save',exact:true}).click();
    await expect(add).toHaveCount(0);
    await expect.poll(()=>daily.writes.map(command=>command.kind)).toEqual(['person','openingReceivable']);
    expect(daily.writes[1]).toMatchObject({date:'2020-03-17',amountMinor:'4205'});
    expect(daily.records.at(-1)?.entry.postings.map(row=>row.account)).toEqual(['receivable','openingEquity']);
    await back.click();
    await shell.locator('.dl-r3-bottom').getByRole('button',{name:'Home',exact:true}).click();
    await expect(shell.locator('.ms-cash')).toHaveText('₹1,080.00');
    await expect(cards.locator('.dl-r3-home-summary').filter({hasText:'Who owes what'}).getByText('₹142.05',{exact:true})).toBeVisible();
    const budgetCard=cards.getByRole('button',{name:/Monthly Budget.*Details/u});
    await budgetCard.locator('.dl-r3-budgetbody').click();
    await expect(shell).toHaveAttribute('data-page','budget');
    await back.click();
    await budgetCard.focus();
    await page.keyboard.press('Enter');
    await expect(shell).toHaveAttribute('data-page','budget');
    await back.click();
    await cards.getByRole('button',{name:/Debts & Dues/u}).click();
    await expect(shell).toHaveAttribute('data-page','people');
    await back.click();
    await cards.getByRole('button',{name:/Simple Business Accounts/u}).click();
    await expect(shell).toHaveAttribute('data-page','business');
    await expect(shell.getByRole('region',{name:'Business overview'})).toBeVisible();
    await back.click();
    await shell.locator('[data-action=today]').click();
    await shell.getByRole('region',{name:'Today’s transactions'}).getByRole('button',{name:'Money paid',exact:true}).click();
    await expect(shell.locator('form[data-flow=expense]')).toBeVisible();
    expect(daily.writes).toHaveLength(2);
});

test('Daily Ledger separates ordinary receipts from partial payable settlement', async ({page}) => {
    const daily=await openDailyShell(page);
    const shell=page.locator('.module-shell');
    const bar=shell.getByRole('navigation');
    await shell.locator('[data-action=today]').click();
    await shell.getByRole('region',{name:'Today’s transactions'}).getByRole('button',{name:'Money received',exact:true}).click();
    const receipt=shell.locator('form[data-flow=income]');
    await receipt.locator('[name=amount]').fill('12.50');
    await receipt.getByRole('button',{name:'Save',exact:true}).click();
    await expect(receipt).toHaveCount(0);
    expect(daily.writes).toMatchObject([{kind:'income',amountMinor:'1250',wallet:'cash'}]);
    expect(daily.writes[0]).not.toHaveProperty('obligationId');
    await bar.getByRole('button',{name:'Home',exact:true}).click();
    await expect(shell.locator('.ms-cash')).toHaveText('₹1,092.50');
    await dailyEntryContext(page,'Payment');
    await page.getByRole('dialog').getByRole('button',{name:'Debts & Dues',exact:true}).click();
    const due=shell.locator('.daily-form');
    const save=due.getByRole('button',{name:'Save',exact:true});
    await expect(save).toBeDisabled();
    await due.getByRole('combobox',{name:'Person’s name',exact:true}).selectOption(daily.personId);
    await expect(save).toBeDisabled();
    const obligationId='05755555-3457-4cb6-b362-df8dbee4bf95';
    await due.locator('select').nth(1).selectOption(obligationId);
    await due.locator('[name=amount]').fill('10');
    await save.click();
    await expect(due).toHaveCount(0);
    expect(daily.writes).toMatchObject([{kind:'income',amountMinor:'1250'},
        {kind:'loanRepay',obligationId,amountMinor:'1000',wallet:'cash'}]);
    await expect(shell.locator('.ms-cash')).toHaveText('₹1,082.50');
    const dues=shell.locator('.dl-r3-home-summary').filter({hasText:'Who owes what'});
    await expect(dues.getByText('₹20.00',{exact:true})).toBeVisible();
    expect(daily.records.slice(0,daily.before.length)).toEqual(daily.before);
});

test('Daily Ledger approved shell: real routes, period and safe shortcuts', async ({page},info) => {
    test.setTimeout(60_000);
    const inIndia=info.project.name==='central-mobile';
    const session=await page.context().newCDPSession(page);
    await session.send('Emulation.setTimezoneOverride',{timezoneId:inIndia?'Asia/Kolkata':'Asia/Dhaka'});
    const daily=await openDailyShell(page,false,'2026-12-08T06:15:00Z');
    const shell=page.locator('.module-shell'), bar=shell.getByRole('navigation'), main=page.locator('main.phone');
    await expect(shell.locator('.dl-r3-greeting')).toHaveText(inIndia?'Good morning':'Good afternoon');
    await page.clock.setFixedTime(new Date('2026-12-08T12:00:00Z'));
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    await expect(shell.locator('.dl-r3-greeting')).toHaveText('Good evening');
    await expect(shell.locator('.dl-r3-card')).toHaveCount(2);
    for(const item of [page.locator('body'),main,shell]) {
        await expect(item).toHaveCSS('background-color','rgb(255, 255, 255)');
        await expect(item).toHaveCSS('background-image','none');
    }
    await expect(main).toHaveCSS('border-top-width','0px');
    await expect(main).toHaveCSS('border-top-left-radius','0px');
    await expect(main).toHaveCSS('box-shadow','none');
    await expect(shell.getByRole('combobox',{name:'Date range',exact:true})).toHaveValue('month');
    const inlineMonth=shell.locator('.dl-r3-toolbar .dl-r3-period');
    await expect(inlineMonth).toHaveAccessibleName('December');
    await expect(inlineMonth).toHaveCSS('text-decoration-line','none');
    expect(await inlineMonth.evaluate(button=>getComputedStyle(button,'::after').content)).toBe('""');
    await expect(bar.getByRole('button')).toHaveText(['Home','Business','Budget','Debts & Dues']);
    await expect(bar.getByRole('button',{name:'Home',exact:true})).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
    await expect(bar.getByRole('button',{name:'Home',exact:true})).toHaveCSS('color','rgb(165, 228, 255)');
    await expect(shell.locator('.dl-r3-header')).toHaveCSS('background-image',/r3-header\.png/u);
    await expect(shell.locator('.dl-r3-bottom')).toHaveCSS('background-image',/r3-footer\.png/u);
    await expect(shell.locator('.dl-r3-hero')).toHaveCSS('background-image',/r3-balance\.png/u);
    const geometry=await page.evaluate(()=>{
        const box=(s:string)=>{const r=document.querySelector(s)!.getBoundingClientRect();return [r.x,r.y,r.width,r.height]};
        return {header:box('.ms-header'),brand:box('.dl-r3-orbis'),left:box('.ms-header button:first-child'),
            right:box('.ms-header button:last-child'),toolbar:box('.dl-r3-toolbar'),period:box('.dl-r3-period'),
            summary:box('.dl-r3-hero'),card:box('.dl-r3-card'),bottom:box('.ms-bottom'),height:innerHeight,width:innerWidth};
    });
    expect(geometry.header[0]).toBeLessThan(1);
    expect(geometry.header[2]).toBe(geometry.width);
    expect(geometry.bottom[2]).toBe(geometry.width);
    expect(geometry.left[0]+geometry.left[2]).toBeLessThanOrEqual(geometry.brand[0]);
    expect(geometry.right[0]).toBeGreaterThan(geometry.brand[0]);
    expect(Math.abs(geometry.bottom[1]+geometry.bottom[3]-geometry.height)).toBeLessThan(2);
    expect(geometry.period[1]).toBeGreaterThanOrEqual(geometry.toolbar[1]);
    expect(geometry.period[1]+geometry.period[3]).toBeLessThanOrEqual(geometry.toolbar[1]+geometry.toolbar[3]);
    await fits(page);
    writeFileSync(info.outputPath('approved-shell-geometry.json'),JSON.stringify(geometry,null,2));
    await page.screenshot({scale:'css',path:info.outputPath('approved-shell-home.png')});
    const period = shell.getByRole('combobox',{name:'Date range',exact:true});
    const accounts = shell.getByRole('combobox',{name:'Accounts',exact:true});
    await accounts.selectOption('bank');
    await expect(shell.getByRole('region',{name:'Current balance · Bank'})).toBeVisible();
    await expect(shell.getByText('Dues include all accounts.')).toBeVisible();
    await expect(shell.getByText('No budget set')).toBeVisible();
    await expect(shell.locator('.dl-r3-budgetbody progress')).toHaveCount(0);
    await expect(shell.locator('.dl-r3-hero .ms-cash')).toHaveText('₹0.00');
    await expect(shell.locator('.dl-r3-metric').filter({hasText:'Income'}).locator('strong')).toHaveText('₹0.00');
    await expect(shell.locator('.dl-r3-metric').filter({hasText:'Expenses'}).locator('strong')).toHaveText('₹0.00');
    const dues = shell.locator('.dl-r3-home-summary').filter({hasText:'Who owes what'});
    const businessAmounts = shell.locator('.dl-r3-home-summary').filter({hasText:'Money in and out, without bills'});
    await expect(dues.getByText('₹100.00',{exact:true})).toBeVisible();
    await expect(businessAmounts.locator('dd')).toHaveText(['•••','•••']);
    await dues.getByRole('button',{name:'Hide debt and dues amounts'}).click();
    await expect(dues.locator('dd')).toHaveText(['•••','•••']);
    await expect(businessAmounts.getByRole('button',{name:'Show business amounts'})).toBeVisible();
    await dues.getByRole('button',{name:'Show debt and dues amounts'}).click();
    await expect(dues.getByText('₹100.00',{exact:true})).toBeVisible();
    await expect(shell.locator('.dl-r3-tiles button')).toHaveCount(2);
    await expect(shell.locator('.dl-r3-tiles button').first()).toHaveAttribute('data-action','today');
    expect(await shell.locator('.dl-r3-tiles').evaluate(el=>Boolean(el.compareDocumentPosition(document.querySelector('.dl-r3-home-modules')!)&Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
    await accounts.selectOption('cash');
    await expect(shell.locator('.dl-r3-hero .ms-cash')).toHaveText('₹1,080.00');
    await accounts.selectOption('all');
    await period.selectOption('day');
    await expect(shell.locator('.dl-r3-metric').filter({hasText:'Income'}).locator('strong')).toHaveText('₹0.00');
    await period.selectOption('all');
    await expect(shell.locator('.dl-r3-metric').filter({hasText:'Income'}).locator('strong')).toHaveText('₹800.00');
    await period.selectOption('month');
    await page.getByRole('dialog').getByRole('button',{name:'Apply'}).click();
    await expect(shell.locator('.dl-r3-period')).toHaveText('December');
    await shell.locator('.dl-r3-hero').click();
    await expect(shell).toHaveAttribute('data-page','balances');
    await shell.getByRole('button',{name:'Back',exact:true}).click();
    await shell.locator('.dl-r3-tile[data-action=today]').click();
    await expect(shell).toHaveAttribute('data-page','history');
    const today = shell.getByRole('region',{name:'Today’s transactions'});
    await expect(today.locator('header time')).toHaveText('08/12/2026');
    await expect(today.locator('tfoot tr').last()).toContainText('₹1,080.00');
    await expect(shell.locator('.daily-ledger-filters')).toHaveCount(0);
    await today.getByRole('button',{name:'Money received',exact:true}).click();
    const quick = shell.locator('form[data-flow=income]');
    await expect(quick).toBeVisible();
    await quick.getByRole('button',{name:'Search or select name',exact:true}).click();
    await expect(quick.getByRole('listbox').getByRole('option').first()).toHaveText('+ Add party');
    await quick.getByRole('option',{name:'+ Add party',exact:true}).click();
    const addParty=page.getByRole('dialog',{name:'Add person',exact:true});
    await expect(addParty).toBeVisible();
    await addParty.getByRole('button',{name:'Cancel',exact:true}).click();
    await expect(addParty).toHaveCount(0);
    const party=quick.getByRole('combobox',{name:'Party name',exact:true});
    await expect(quick.getByRole('searchbox')).toHaveCount(0);
    await party.fill('No such party');
    await expect(quick.getByRole('option',{name:'Fixture Person'})).toHaveCount(0);
    await party.fill('Fixture');
    await quick.getByRole('option',{name:'Fixture Person'}).click();
    await expect(party).toHaveValue('Fixture Person');
    const summary=quick.locator('.dl-r3-party-card');
    await expect(summary).toContainText('₹100.00');
    await expect(summary).toContainText('Customer / person');
    await expect(summary).toContainText('Total settled');
    await expect(quick.getByRole('button',{name:'Money received',exact:true}).locator('path')).toHaveAttribute('d','m18 6-12 12M6 9v9h9');
    expect(await party.evaluate(el=>Boolean(el.compareDocumentPosition(document.querySelector('.dl-r3-payment-tabs')!) & Node.DOCUMENT_POSITION_PRECEDING))).toBe(true);
    await party.fill('No match');
    await party.press('Escape');
    await expect(party).toHaveValue('Fixture Person');
    await party.click();
    await quick.getByRole('option',{name:'Clear party selection'}).click();
    await expect(party).toHaveValue('');
    await party.fill('Fixture');
    await party.press('ArrowDown');
    await party.press('ArrowDown');
    await party.press('Enter');
    await expect(party).toHaveValue('Fixture Person');
    expect(daily.writes).toHaveLength(0);
    await page.locator('.ms-scroll').evaluate(e=>{if(document.activeElement instanceof HTMLElement) document.activeElement.blur();e.scrollTop=0});
    const quickSave=quick.getByRole('button',{name:'Save',exact:true});
    await expect(quickSave).toBeInViewport();
    const saveBox=(await quickSave.boundingBox())!;
    expect(saveBox.y+saveBox.height).toBeLessThanOrEqual((await shell.locator('.dl-r3-bottom').boundingBox())!.y);
    await page.screenshot({path:info.outputPath('r3-party-received.png'),animations:'disabled',scale:'css'});
    await quick.getByRole('button',{name:'Money paid',exact:true}).click();
    const paid=shell.locator('form[data-flow=expense]');
    await expect(paid.getByRole('button',{name:'Money paid',exact:true})).toHaveAttribute('aria-pressed','true');
    await expect(paid.getByRole('combobox',{name:'Party name',exact:true})).toHaveValue('Fixture Person');
    await expect(paid.getByRole('button',{name:'Money paid',exact:true}).locator('path')).toHaveAttribute('d','M6 18 18 6M9 6h9v9');
    await expect(paid.locator('.dl-r3-party-card')).toContainText('₹30.00');
    await page.locator('.ms-scroll').evaluate(e=>{if(document.activeElement instanceof HTMLElement) document.activeElement.blur();e.scrollTop=0});
    await page.screenshot({path:info.outputPath('r3-party-paid.png'),animations:'disabled'});
    await expect(paid.getByText('Other payment options',{exact:true})).toHaveCount(0);
    await expect(paid.getByRole('combobox',{name:'Payment category'})).toHaveCount(0);
    await expect(paid.getByText(/Party balance only/)).toHaveCount(0);
    const actionRow=paid.locator('.daily-actions');
    await expect(actionRow.getByRole('button')).toHaveText(['Cancel','Add another','Save']);
    for (const [name,path] of [['Cancel','M4 11a8 8 0 1 1 2 7M4 5v6h6'],['Add another','M12 4v16M4 12h16'],['Save','m4 12 5 5L20 6']]) {
        await expect(actionRow.getByRole('button',{name,exact:true}).locator('path')).toHaveAttribute('d',path);
    }
    await paid.getByRole('button',{name:'Money received',exact:true}).click();
    expect(daily.writes).toHaveLength(0);
    const category=quick.getByRole('combobox',{name:'Category',exact:true});
    await expect(category).toHaveCount(1);
    await expect(category.getByRole('option').first()).toHaveText('+ Add category');
    await category.selectOption('add-root');
    const addCategory=page.getByRole('dialog',{name:'Add category',exact:true});
    await expect(addCategory).toBeVisible();
    await addCategory.getByRole('button',{name:'Cancel',exact:true}).click();

    await expect(quick.getByText('More categories',{exact:true})).toHaveCount(0);
    await expect(quick.getByRole('button',{name:'Add category',exact:true})).toHaveCount(0);
    const sub=quick.getByRole('combobox',{name:'Sub-category',exact:true});
    await expect(sub).toHaveCount(0);
    await category.selectOption({label:'Fixture groceries'});
    expect((await sub.boundingBox())!.y).toBeGreaterThan((await category.boundingBox())!.y);
    await expect(sub.getByRole('option').first()).toHaveText('+ Add sub-category');
    await sub.selectOption('add-child');
    const addSub=page.getByRole('dialog',{name:'Add sub-category',exact:true});
    await expect(addSub).toBeVisible();
    await addSub.getByRole('button',{name:'Cancel',exact:true}).click();

    await sub.selectOption({label:'Fixture produce'});
    await expect(quick.locator('input[name=categoryMasterId]')).toHaveValue('da915555-3457-4cb6-b362-df8dbee4bf95');
    await page.locator('.ms-scroll').evaluate(e=>{if(document.activeElement instanceof HTMLElement)document.activeElement.blur();e.scrollTop=0});
    await page.screenshot({path:info.outputPath('r3-single-category-with-child.png'),animations:'disabled',scale:'css'});
    await quick.getByRole('button',{name:'Search or select name',exact:true}).click();
    await page.screenshot({path:info.outputPath('r3-party-add-at-top.png'),animations:'disabled',scale:'css'});
    await quick.getByRole('combobox',{name:'Party name'}).press('Escape');
    await category.selectOption('base:food');
    await expect(sub).toHaveCount(0);
    await expect(quick.locator('input[name=categoryMasterId]')).toHaveValue('');
    await expect(quick.locator('input[name=category]')).toHaveValue('food');
    await category.selectOption('base:');
    await quick.locator('input[name=amount]').fill('30.25');
    await quick.getByRole('textbox',{name:'Description',exact:true}).fill('Layout fixture note');
    await expect(quick.getByText('Entry preview',{exact:true})).toHaveCount(1);
    await expect(quick.getByRole('button',{name:'Entry preview',exact:true})).toHaveCount(0);
    await expect(quick.locator('.dl-r3-entry-preview output')).toContainText('₹30.25');
    expect(daily.writes).toHaveLength(0);
    await quick.locator('input[name=amount]').fill('35');
    await expect(quick.locator('.dl-r3-entry-preview output')).toContainText('₹35.00');
    await page.evaluate(()=>window.dispatchEvent(new Event('orbis-native-back',{cancelable:true})));
    await expect(shell.locator('form[data-flow=income]')).toHaveCount(0);
    expect(daily.writes).toHaveLength(0);
    await shell.locator('.dl-r3-bottom').getByRole('button',{name:'Home',exact:true}).click();
    await shell.locator('.dl-r3-toolbar .dl-r3-period').click();
    await page.getByRole('dialog').locator('[name=start]').fill('2026-11');
    await page.getByRole('dialog').getByRole('button',{name:'Apply'}).click();
    await expect(shell.locator('.ms-cash')).toHaveText('₹1,000.00');
    await expect(shell.getByRole('region',{name:/Closing balance · .*Nov 2026/u})).toBeVisible();
    await shell.locator('.dl-r3-toolbar .dl-r3-period').click();
    await page.getByRole('dialog').locator('[name=start]').fill('2026-12');
    await page.getByRole('dialog').getByRole('button',{name:'Apply'}).click();
    await expect(shell.locator('.ms-cash')).toHaveText('₹1,080.00');
    await period.selectOption('range');
    const dates=page.getByRole('dialog');
    await expect(dates).toBeVisible();
    await dates.getByRole('button',{name:'Close',exact:true}).click();
    await expect(period).toHaveValue('month');
    await expect(shell.locator('.dl-r3-period')).toHaveText('December');
    await period.selectOption('range');
    await dates.locator('[name=start]').fill('2026-12-02');
    await dates.locator('[name=end]').fill('2026-12-04');
    await dates.getByRole('button',{name:'Apply',exact:true}).click();
    await expect(shell.locator('.dl-r3-period')).toHaveText('02/12/26 – 04/12/26');
    await expect(shell.locator('.dl-r3-metric').filter({hasText:'Income'}).locator('strong')).toHaveText('₹0.00');
    await expect(shell.locator('.dl-r3-metric').filter({hasText:'Expenses'}).locator('strong')).toHaveText('₹650.00');
    await shell.getByRole('combobox',{name:'Date range',exact:true}).selectOption('month');
    await page.getByRole('dialog').getByRole('button',{name:'Apply'}).click();
    await expect(shell.locator('.dl-r3-period')).toHaveText('December');
    await bar.getByRole('button',{name:'Budget',exact:true}).click();
    await expect(page.locator('.daily-budget-dashboard')).toBeVisible();
    const fixed=await bar.boundingBox();
    expect(await shell.locator('.ms-scroll').evaluate(e=>{e.scrollTop=e.scrollHeight;return e.scrollTop})).toBeGreaterThan(0);
    expect(await bar.boundingBox()).toEqual(fixed);
    await (await dailyMenu(page)).getByRole('button',{name:'Reports',exact:true}).click();
    await expect(bar.locator('[aria-current=page]')).toHaveCount(0);
    const overview=shell.getByRole('region',{name:'All accounts overview'});
    await expect(overview.getByRole('heading',{name:'Budget',exact:true})).toBeVisible();
    await expect(overview.getByRole('heading',{name:'Debts & Dues',exact:true})).toBeVisible();
    await expect(overview.getByRole('heading',{name:'Simple Business Accounts',exact:true})).toBeVisible();
    await page.screenshot({scale:'css',animations:'disabled',path:info.outputPath('combined-report.png')});
    const weekly=shell.locator('details').filter({hasText:'Weekly expense breakdown'});
    await expect(weekly).not.toHaveAttribute('open');
    await weekly.locator('summary').click();
    await expect(weekly.locator('li').first()).toBeVisible();
    await page.evaluate(()=>window.dispatchEvent(new Event('orbis-native-back',{cancelable:true})));
    await expect(page.locator('.daily-budget-dashboard')).toBeVisible();
    await shell.getByRole('button',{name:'Back',exact:true}).click();
    await expect(shell.locator('.dl-r3-card')).toHaveCount(2);
    await shell.getByRole('button',{name:'Open navigation'}).click();
    const menu=page.getByRole('dialog');
    await expect(menu.locator('.dl-r3-menurow')).toHaveText(['Daily Ledger','Budget','Debts & Dues','Categories',
        'Simple Business Accounts','Monthly bills','Reports','Accounts','Settings','Help & Tutorials']);
    await expect(menu.locator('details[open]')).toHaveCount(0);
    await menu.getByText('More options',{exact:true}).click();
    await expect(menu.locator('.ms-drawer-body details')).toHaveCount(3);
    await expect(menu.getByRole('button',{name:/Backup & Restore/})).toBeVisible();
    await expect(menu.getByRole('button',{name:/Help & Tutorials/})).toBeVisible();
    const budget=menu.locator('summary').filter({hasText:/^Monthly Budget$/}).locator('..');
    await expect(menu.locator('.ms-drawer-body details[open]')).toHaveCount(0);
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
    await page.getByRole('dialog').getByText('More options',{exact:true}).click();
    await page.getByRole('dialog').getByText('Monthly Budget',{exact:true}).click();
    await page.getByRole('dialog').getByRole('button',{name:'Savings',exact:true}).click();
    await expect(shell.locator('.daily-savings-overview')).toBeVisible();
    await shell.getByRole('button',{name:'Back',exact:true}).click();
    await expect(shell.locator('.dl-r3-card')).toHaveCount(2);
    await (await dailyMenu(page,true)).getByRole('button',{name:/Backup & Restore/}).click();
    await expect(main).toHaveAttribute('data-view','drive-backup');
    await page.goBack();
    await expect(shell.locator('.dl-r3-card')).toHaveCount(2);
    await bar.getByRole('button',{name:'Debts & Dues',exact:true}).click();
    await expect(page.getByRole('button',{name:/Fixture Person/})).toBeVisible();
    await page.getByRole('button',{name:/Fixture Person/}).click();
    await expect(page.locator('.daily-person-page')).toBeVisible();
    await page.evaluate(()=>window.dispatchEvent(new Event('orbis-native-back',{cancelable:true})));
    await expect(page.locator('.daily-person-page')).toHaveCount(0);
    await bar.getByRole('button',{name:'Home',exact:true}).click();
    await bar.getByRole('button',{name:'Business',exact:true}).click();
    await expect(shell.getByRole('region',{name:'Business overview'})).toBeVisible();
    await expect(shell.getByRole('button',{name:'Modules',exact:true})).toHaveCount(0);
    await expect(shell.getByRole('button',{name:'Monthly',exact:true})).toBeVisible();
    await expect(shell.getByRole('heading',{name:'Transaction history'})).toHaveCount(0);
    await page.screenshot({scale:'css',animations:'disabled',path:info.outputPath('business-tab.png')});
    await bar.getByRole('button',{name:'Home',exact:true}).click();
    await dailyEntryContext(page,'Receive');
    await expect(page.getByRole('dialog').getByRole('button',{name:'Simple Business Accounts'})).toBeDisabled();
    await page.getByRole('dialog').getByRole('button',{name:'Debts & Dues',exact:true}).click();
    const form=page.locator('.daily-form');
    await expect(form.getByRole('button',{name:'Save'})).toBeDisabled();
    const partySearch=form.getByRole('searchbox',{name:'Search by name or phone'});
    await partySearch.fill('unknown fixture');
    const personField=form.getByRole('combobox',{name:'Person’s name',exact:true});
    await expect(personField.getByRole('option',{name:'Fixture Person'})).toHaveCount(0);
    await partySearch.fill('fixture person');
    await personField.selectOption(daily.personId);
    await expect(form.locator('.daily-loan-party-summary')).toContainText('₹100.00');
    await expect(form.locator('.daily-loan-party-summary')).toContainText('₹30.00');
    await expect(form.getByRole('button',{name:'Save'})).toBeDisabled();
    const outstanding = form.getByRole('combobox',{name:'Outstanding',exact:true});
    const receivableId = '04755555-3457-4cb6-b362-df8dbee4bf95';
    await expect(outstanding).toHaveValue('');
    await expect(outstanding.locator('option')).toHaveCount(2);
    await expect(outstanding.locator('option').nth(1)).toHaveAttribute('value',receivableId);
    await outstanding.selectOption(receivableId);
    await outstanding.selectOption('');
    await expect(form.getByRole('button',{name:'Save',exact:true})).toBeDisabled();
    expect(daily.writes).toHaveLength(0);
    await outstanding.selectOption(receivableId);
    await form.locator('[name=amount]').fill('25');
    await form.getByRole('button',{name:'Save',exact:true}).click();
    await expect(form).toHaveCount(0);
    expect(daily.writes).toMatchObject([{kind:'loanRepay',obligationId:'04755555-3457-4cb6-b362-df8dbee4bf95',amountMinor:'2500'}]);
    await expect(shell.locator('.ms-cash')).toHaveText('₹1,105.00');
    await shell.locator('.dl-r3-tile[data-action=today]').click();
    await shell.getByRole('region',{name:'Today’s transactions'}).getByRole('button',{name:'Money paid',exact:true}).click();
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
    await bar.getByRole('button',{name:'Home',exact:true}).click();
    await expect(shell.locator('.ms-cash')).toHaveText('₹1,095.00');
    await shell.locator('.dl-r3-tile[data-action=today]').click();
    await shell.getByRole('region',{name:'Today’s transactions'}).getByRole('button',{name:'Money paid',exact:true}).click();
    await form.locator('[name=amount]').fill('5.25');
    await form.getByRole('button',{name:'Add another',exact:true}).click();
    await expect(form.locator('[name=amount]')).toHaveValue('');
    expect(daily.writes).toHaveLength(3);
    expect(daily.writes[2]).toMatchObject({kind:'expense',amountMinor:'525'});
    expect(daily.writes[2]).not.toHaveProperty('personId');
    await form.getByRole('button',{name:'Cancel',exact:true}).click();
    await bar.getByRole('button',{name:'Home',exact:true}).click();
    await expect(shell.locator('.ms-cash')).toHaveText('₹1,089.75');
    expect(daily.records.slice(0,daily.before.length)).toEqual(daily.before);
    await dailyBusiness(page);
    await expect(shell.locator('.ms-business-note')).toContainText('not available yet');
    await expect(shell.getByRole('region',{name:'Net cash profit'})).toContainText('—');
    await expect(shell.getByRole('button',{name:'+ Collection',exact:true})).toBeDisabled();
    await expect(shell.getByRole('button',{name:'+ Expense',exact:true})).toBeDisabled();
    await shell.getByRole('button',{name:'Expenses',exact:true}).click();
    await expect(shell.getByRole('button',{name:'Expenses',exact:true})).toHaveAttribute('aria-pressed','true');
    await fits(page);
    await page.screenshot({scale:'css',path:info.outputPath('v1-business-real-unavailable.png')});
    await page.evaluate(()=>window.dispatchEvent(new Event('orbis-native-back',{cancelable:true})));
    await expect(shell.locator('.dl-r3-card')).toHaveCount(2);
    await dailyBusiness(page);
    await bar.getByRole('button',{name:'Home',exact:true}).click();
    await expect(shell.locator('.dl-r3-card')).toHaveCount(2);
    await bar.getByRole('button',{name:'Home',exact:true}).click();
    await expect(page.getByText(customer.displayId,{exact:true})).toBeVisible();
    expect(daily.writes).toHaveLength(3);
});

test('Daily Ledger approved shell: three languages, narrow screen and launcher', async ({page},info) => {
    await page.setViewportSize({width:320,height:660});
    await openDailyShell(page);
    const main=page.locator('main.phone'), shell=page.locator('.module-shell');
    for (const [language,menu,settings,title] of [
        ['bn','Open navigation','Settings','দৈনিক হিসাব'],
        ['hi','মেনু খুলুন','সেটিংস','दैनिक हिसाब'],
        ['en','मेनू खोलें','सेटिंग्स','Daily Ledger'],
    ]) {
        const opener=shell.getByRole('button',{name:menu,exact:true});
        await opener.press('Enter');
        const drawer=page.getByRole('dialog');
        const summaries=drawer.locator('.dl-r3-menurow');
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
        if(language==='bn') await expect(shell.locator('.ms-cash')).toContainText('১,০৮০');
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
        const heading=page.locator('.ms-dialog .ms-dialog-head strong');
        await expect(heading).toBeVisible();
        expect((await heading.boundingBox())?.x).toBeGreaterThanOrEqual(cutout);
        await page.keyboard.press('Escape');
        await expect(opener).toBeFocused();
    } finally {
        await emulation.send('Emulation.setSafeAreaInsetsOverride',{insets:{}});
        await emulation.detach();
        await page.setViewportSize({width:320,height:660});
    }
    await (await dailyMenu(page,true)).getByRole('button',{name:/^Modules/}).click();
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
            header:query('.ms-header'),content:query('.dl-r3-main'),footer:query('.ms-bottom')};
    });
    expect(Math.abs(geometry.columns[0][0]-geometry.entry[0][0])).toBeLessThan(1);
    expect(Math.abs(geometry.columns[1][0]-geometry.entry[1][0])).toBeLessThan(1);
    expect(geometry.entry[2][0]+geometry.entry[2][2]).toBeLessThanOrEqual(geometry.columns[2][0]+geometry.columns[2][2]+2);
    expect(geometry.content[2]).toBeLessThanOrEqual(960);
    expect(geometry.title[0]).toBeGreaterThan(geometry.header[0]);
    expect(geometry.title[0]+geometry.title[2]).toBeLessThan(geometry.header[0]+geometry.header[2]);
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
    await dailyBusiness(page);
    await shell.getByRole('button',{name:'+ Collection',exact:true}).click();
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
    await dailyBusiness(page);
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
    await expect(direction.getByRole('button',{name:'Payment',exact:true})).toHaveAttribute('aria-pressed','true');
    await direction.getByRole('button',{name:'Receive',exact:true}).click();
    await expect(form.getByRole('button',{name:'Receive',exact:true})).toHaveAttribute('aria-pressed','true');
    await direction.getByRole('button',{name:'Payment',exact:true}).click();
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
    await dailyBusiness(page);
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
    await expect(shell.locator('.dl-r3-hero .ms-cash')).toHaveText('₹7,080.00');
    // Business movements remain in the shared wallet, outside separate Income and budget spend.
    await expect(shell.locator('.dl-r3-metric').filter({hasText:'Income'}).locator('strong')).toHaveText('₹800.00');
    await expect(shell.locator('.dl-r3-budgetbody .dl-r3-spread b').last()).toHaveText('₹650.00');
    const beforeInfo=daily.writes.length;
    await shell.getByRole('button',{name:'How this balance is calculated',exact:true}).click();
    const details=shell.getByRole('region',{name:'How this balance is calculated'});
    await expect(details.getByText('Business receipts and payments change the main balance, but do not count as Income',{exact:false})).toBeVisible();
    await expect(details.locator('dl div').last()).toHaveText(/Closing balance.*₹7,080[.]00/u);
    await page.screenshot({path:info.outputPath('shared-cash-budget-separate.png'),scale:'css',fullPage:true});
    await shell.getByRole('button',{name:'Back',exact:true}).click();
    await shell.locator('[data-action=reports]').click();
    await expect(shell.getByText('Income this month',{exact:false})).toContainText('₹800.00');
    expect(daily.writes).toHaveLength(beforeInfo);
    expect(daily.records.filter(({entry})=>entry.command.kind==='income').map(({entry})=>entry)).toEqual(
        daily.before.filter(({entry})=>entry.command.kind==='income').map(({entry})=>entry));
    expect(daily.records.slice(0,daily.before.length)).toEqual(daily.before);
});

test('Daily Ledger V23 phone approval screenshots preserve the reviewed budget route', async ({page}, info) => {
    const daily=dailyFixture();
    const base=(id:number)=>({version:1 as const,id:'01234567-1234-4567-8910-'+String(id).padStart(12,'0'),date:'2026-12-15',note:''});
    const opening=post({...base(100),kind:'opening',wallet:'cash',amountMinor:'221000'});
    const food=post({...base(101),kind:'budget',category:'food',amountMinor:'500000'});
    const paid=post({...base(102),kind:'bill',billType:'mobileRecharge',category:'monthlyBillBudget',dueDate:'2026-12-15',amountMinor:'34900',note:'Mobile recharge · •••• 3490'});
    const unpaid=post({...base(103),kind:'bill',billType:'internet',category:'monthlyBillBudget',dueDate:'2026-12-23',amountMinor:'79900',note:'Internet'});
    const payment=post({...base(104),kind:'billPay',wallet:'cash',obligationId:paid.command.id,amountMinor:'34900'},paid);
    const emi=post({...base(105),kind:'bill',billType:'emi',category:'monthlyBillBudget',dueDate:'2026-12-15',amountMinor:'50000',note:'ফোনের কিস্তি'});
    const emiDue=post({...base(106),kind:'bill',billType:'emi',category:'monthlyBillBudget',dueDate:'2026-12-25',amountMinor:'75000',note:'স্কুটারের কিস্তি'});
    const fee=post({...base(107),kind:'bill',billType:'school',category:'education',dueDate:'2026-12-15',amountMinor:'90000',note:'স্কুল ফি'});
    const tuition=post({...base(108),kind:'bill',billType:'school',category:'education',dueDate:'2026-12-23',amountMinor:'60000',note:'টিউশন ফি'});
    const emiPay=post({...base(109),kind:'billPay',wallet:'cash',obligationId:emi.command.id,amountMinor:'50000'},emi);
    const feePay=post({...base(110),kind:'billPay',wallet:'cash',obligationId:fee.command.id,amountMinor:'90000'},fee);
    const extra=post({...base(111),kind:'expense',wallet:'cash',category:'education',amountMinor:'30000',note:'বই-খাতা'});
    daily.records.splice(0,daily.records.length,...[opening,food,paid,unpaid,payment,emi,emiDue,fee,tuition,emiPay,feePay,extra].map((entry,index)=>({revision:String(index+1),entry})));
    await openDailyShell(page,false,'2026-12-15T06:00:00Z',daily,'₹161.00');
    const shell=page.locator('.module-shell');
    const shot=async (name:string) => {
        await page.evaluate(()=>document.fonts.ready);
        await fits(page);
        await page.screenshot({path:info.outputPath(name+'.png'),scale:'css',animations:'disabled'});
    };
    await (await dailyMenu(page)).getByRole('button',{name:'Settings'}).click();
    await page.getByRole('dialog').locator('select.lang').selectOption('bn');
    await page.evaluate(()=>window.dispatchEvent(new Event('orbis-native-back',{cancelable:true})));
    await expect(shell.locator('.ms-header h1')).toHaveText('দৈনিক হিসাব');
    const card=shell.locator('.dl-r3-budget-card');
    await card.scrollIntoViewIfNeeded();
    await shot('02-Daily-Ledger-Home');
    await card.locator('.dl-r3-budgetbody').click();
    const budget=shell.locator('.daily-budget-dashboard');
    const controls=budget.locator('.r3-budget-controls');
    const row=async()=>controls.locator('select,input,button').evaluateAll(nodes=>nodes.map(node=>Math.round(node.getBoundingClientRect().top)));
    expect(new Set(await row()).size).toBe(1);
    await page.setViewportSize({width:320,height:720});
    expect(new Set(await row()).size).toBe(1);
    await page.setViewportSize({width:393,height:851});
    await expect(budget.locator('.r3-budget-group')).toHaveText(['সংসার','অন্যান্য','সঞ্চয়']);
    await expect(budget.locator('.daily-budget-totals dd')).toHaveText(['₹৮,৮৯৮.০০','₹২,০৪৯.০০','₹৬,৮৪৯.০০']);
    await shot('03-Month-and-Budget');
    await budget.locator('.r3-budget-groups').scrollIntoViewIfNeeded();
    await shot('04-Budget-Categories');
    await budget.getByRole('button',{name:'সংসার',exact:true}).click();
    await budget.getByRole('button',{name:/^মাসিক বিল/}).click();
    const dialog=shell.getByRole('dialog');
    const paidRow=dialog.getByRole('button',{name:/Mobile recharge/});
    await expect(paidRow).toHaveAttribute('data-paid','true');
    await expect(paidRow).toHaveCSS('background-color','rgb(239, 250, 243)');
    await expect(paidRow.getByRole('img',{name:'পরিশোধ হয়েছে'})).toBeVisible();
    await expect(paidRow.getByText('পরিশোধ হয়েছে',{exact:true})).toHaveCount(0);
    await expect(dialog.locator('.r3-budget-statement .daily-breakdown')).toHaveCount(0);
    await expect(dialog.locator('.r3-budget-statement-table tbody tr')).toHaveCount(1);
    await expect(dialog.getByRole('button',{name:'বাজেট সেট করুন',exact:true})).toHaveCount(0);
    await expect(dialog.getByText(/এখনও ভাগ করা হয়নি/u)).toHaveCount(0);
    await expect(dialog.getByRole('button',{name:/বিল যোগ করুন/u})).toBeVisible();

    await expect(dialog.getByRole('button',{name:/Internet/}).locator('.r3-paid-bill')).toHaveCount(0);
    await shot('05-Monthly-Bills');
    await page.evaluate(()=>window.dispatchEvent(new Event('orbis-native-back',{cancelable:true})));
    await budget.getByRole('button',{name:/^কিস্তি\s/}).click();
    await expect(dialog.getByRole('button',{name:'কিস্তি যোগ করুন',exact:true})).toBeVisible();
    await expect(dialog.getByRole('button',{name:/ফোনের কিস্তি/})).toHaveAttribute('data-paid','true');
    await expect(dialog.getByRole('button',{name:/স্কুটারের কিস্তি/})).not.toHaveAttribute('data-paid','true');
    await expect(dialog.locator('.r3-budget-statement-table tbody tr')).toHaveCount(1);
    await shot('06-EMI');
    await page.evaluate(()=>window.dispatchEvent(new Event('orbis-native-back',{cancelable:true})));
    await budget.getByRole('button',{name:/^পড়াশোনা\s/}).click();
    await expect(dialog.getByRole('button',{name:'ফি যোগ করুন',exact:true})).toBeVisible();
    await expect(dialog.getByRole('button',{name:/স্কুল ফি/})).toHaveAttribute('data-paid','true');
    await expect(dialog.getByRole('button',{name:/টিউশন ফি/})).not.toHaveAttribute('data-paid','true');
    await expect(dialog.locator('.r3-budget-statement-table')).toContainText('বই-খাতা');
    await expect(dialog.getByRole('button',{name:'বাড়তি খরচ লিখুন',exact:true})).toBeVisible();
    await shot('07-Education');
    await dialog.getByRole('button',{name:'ফি যোগ করুন',exact:true}).click();
    const feeForm=shell.locator('form[data-flow=bill]');
    await expect(feeForm.locator('[name=billType]')).toHaveValue('school');
    await expect(feeForm.locator('[name=category]')).toHaveValue('education');
    await feeForm.locator('[name=amount]').fill('300');
    await feeForm.locator('[name=dueDate]').fill('2026-12-27');
    await feeForm.locator('[name=note]').fill('অতিরিক্ত টিউশন ফি');
    await feeForm.locator('button[type=submit]').click();
    await expect.poll(()=>daily.writes.length).toBe(1);
    expect(daily.writes[0]).toMatchObject({kind:'bill',billType:'school',category:'education',amountMinor:'30000'});
    expect(daily.records.at(-1)?.entry.postings).toEqual([]);
    await expect(budget.getByRole('button',{name:/পড়াশোনা.*১,৮০০/})).toBeVisible();
    await budget.getByRole('button',{name:/পড়াশোনা.*১,৮০০/}).click();
    await dialog.getByRole('button',{name:'বাড়তি খরচ লিখুন',exact:true}).click();
    const extraForm=shell.locator('form[data-flow=expense]');
    await extraForm.locator('[name=amount]').fill('25');
    await extraForm.locator('[name=note]').fill('পেন্সিল');
    await extraForm.locator('button[type=submit]').click();
    await expect.poll(()=>daily.writes.length).toBe(2);
    expect(daily.writes[1]).toMatchObject({kind:'expense',category:'education',amountMinor:'2500'});
    await expect(budget.getByRole('button',{name:/পড়াশোনা.*১,২২৫.*১,৮০০/})).toBeVisible();


    await shell.getByRole('navigation').getByRole('button',{name:'হোম',exact:true}).click();
    await shell.getByRole('navigation').getByRole('button',{name:'হোম',exact:true}).click();
    const modules=page.locator('[data-workspace-card]');
    await expect(modules.first()).toBeVisible();
    await expect(page.locator('[data-workspace-card="farm"]')).toHaveCount(0);
    await shot('01-Main-Home');
    expect(daily.writes).toHaveLength(2);
});

test('Daily Ledger household card opens anywhere and guards unsupported live removal', async ({page},info) => {
    const seed=await openDailyShell(page);
    const shell=page.locator('.module-shell');
    const budget=shell.locator('.daily-budget-dashboard');
    await shell.locator('.ms-bottom').getByRole('button',{name:'Budget',exact:true}).click();
    await budget.getByRole('button',{name:'Household',exact:true}).click();
    const card=(name:RegExp)=>budget.getByRole('button',{name});
    await card(/^Food/).locator('small').click();
    await expect(shell.getByRole('dialog')).toBeVisible();
    await shell.getByRole('dialog').getByRole('button',{name:'Cancel',exact:true}).click();
    async function hold(name:RegExp) {
        const box=await card(name).boundingBox();
        if(!box) throw new Error('Missing household card');
        const session=await page.context().newCDPSession(page);
        try {
            await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box.x+30,y:box.y+22}]});
            await expect(shell.locator('.r3-household-card-actions')).toBeVisible();
            await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        } finally { await session.detach(); }
    }
    const actions=shell.locator('.r3-household-card-actions');
    await hold(/^Food/);
    await expect(actions.getByRole('button',{name:'Remove card',exact:true})).toHaveCount(0);
    expect(seed.writes).toEqual([]);
    await page.evaluate(()=>window.dispatchEvent(new Event('orbis-native-back',{cancelable:true})));
    await expect(actions).toHaveCount(0);
    await expect(card(/^Food/)).toBeVisible();
    await card(/^Food/).press('Shift+F10');
    await actions.getByRole('button',{name:'Edit name',exact:true}).click();
    await actions.getByRole('textbox',{name:'Name'}).fill('Meals');
    await actions.getByRole('button',{name:'Save',exact:true}).click();
    await expect(card(/^Meals/)).toBeVisible();
    expect(seed.writes).toEqual([]);
    expect(seed.records.slice(0,seed.before.length)).toEqual(seed.before);
});

test('Daily Ledger reopens with removed household accounting and keeps unrelated entries', async ({page},info) => {
    const seed=await openDailyShell(page,false,'2026-12-08T06:30:00Z',dailyFixture(false,false,false,true));
    const shell=page.locator('.module-shell');
    const budget=shell.locator('.daily-budget-dashboard');
    const household=async()=>{
        await shell.locator('.ms-bottom').getByRole('button',{name:'Budget',exact:true}).click();
        await budget.getByRole('button',{name:'Household',exact:true}).click();
    };
    await household();
    const food=budget.getByRole('button',{name:/^Food/});
    await food.press('Shift+F10');
    const actions=shell.locator('.r3-household-card-actions');
    await actions.getByRole('button',{name:'Delete',exact:true}).click();
    await expect(actions.getByText('Affected records: 1')).toBeVisible();
    await expect(actions.getByRole('alert')).toContainText('Cash, expenses and dues will be recalculated.');
    expect(seed.writes).toEqual([]);
    await page.screenshot({path:info.outputPath('household-live-confirmation.png'),scale:'css'});
    await actions.getByRole('button',{name:'Delete with its records',exact:true}).click();
    await expect(food).toHaveCount(0);
    await expect(budget.getByRole('button',{name:/^Monthly bills/i})).toBeVisible();
    expect(seed.writes).toMatchObject([{kind:'householdRemoval',key:'food',operationIds:[seed.before[3].entry.command.id]}]);
    expect(seed.records.slice(0,seed.before.length)).toEqual(seed.before);
    await shell.getByRole('navigation').getByRole('button',{name:'Home',exact:true}).click();
    await expect(shell.locator('.ms-cash')).toHaveText('₹1,730.00');
    await page.reload();
    await page.getByRole('button',{name:/Daily accounts.*Open|Daily Ledger.*Open/i}).click();
    await expect(shell.locator('.ms-cash')).toHaveText('₹1,730.00');
    await household();
    await expect(food).toHaveCount(0);
    await page.screenshot({path:info.outputPath('household-live-after-removal.png'),scale:'css'});
});

test('Daily Ledger Business stable master rename and retirement preserve the posted history', async ({page}) => {
    const daily=await openDailyShell(page,true,'2026-12-08T06:30:00Z',dailyFixture(true,false,false,false,true));
    const shell=page.locator('.module-shell'), form=shell.locator('.dl-business-entry');
    await dailyBusiness(page);
    await shell.getByRole('button',{name:'+ Collection',exact:true}).click();
    await form.getByRole('button',{name:'+ Add party',exact:true}).click();
    await form.getByLabel('Add party',{exact:true}).fill('Master party');
    await form.getByRole('button',{name:'Add',exact:true}).click();
    await form.getByLabel('Category',{exact:true}).selectOption('add');
    await form.getByLabel('Add category',{exact:true}).fill('Master category');
    await form.getByRole('button',{name:'Add',exact:true}).click();
    await form.getByLabel('Amount (₹)',{exact:true}).fill('100');
    await form.getByRole('button',{name:'Save receipt',exact:true}).click();
    await expect(shell.getByRole('button',{name:/Master party.*₹100/})).toBeVisible();
    const posted = daily.writes.find(row=>row.kind==='businessCash');
    const party = daily.writes.find(row=>row.kind==='businessParty');
    await shell.getByRole('button',{name:'+ Collection',exact:true}).click();
    await form.getByRole('button',{name:'Master party',exact:true}).click();
    await form.getByRole('button',{name:'Rename · Master party',exact:true}).click();
    await form.getByLabel('New name',{exact:true}).fill('Renamed party');
    await expect(form.getByRole('button',{name:'Save receipt',exact:true})).toBeDisabled();
    await form.getByRole('button',{name:'Save changes',exact:true}).click();
    await expect(form.getByLabel('Received from')).toHaveValue('Renamed party');
    await expect(form.getByLabel('Last Balance')).toHaveText('₹100');
    await form.getByLabel('Category',{exact:true}).selectOption({label:'Master category'});
    await form.getByRole('button',{name:'Rename · Master category',exact:true}).click();
    await form.getByLabel('New name',{exact:true}).fill('Renamed category');
    await form.getByRole('button',{name:'Save changes',exact:true}).click();
    await expect(form.getByLabel('Category',{exact:true}).locator('option:checked')).toHaveText('Renamed category');
    await form.getByRole('button',{name:'Retire · Renamed category',exact:true}).click();
    await form.getByRole('button',{name:'Retire',exact:true}).click();
    await expect(form.getByLabel('Category',{exact:true}).getByRole('option',{name:'Renamed category'})).toHaveCount(0);
    await form.getByRole('button',{name:'Retire · Renamed party',exact:true}).click();
    await form.getByRole('button',{name:'Cancel',exact:true}).click();
    await form.getByRole('button',{name:'Retire · Renamed party',exact:true}).click();
    const release = daily.holdNextMasterChange();
    // The option list is hidden while a party is selected, so absence of its
    // button before the asynchronous write proves nothing. Await the exact
    // committed receipt, then verify the acknowledged selection and open list.
    try {
        await form.getByRole('button',{name:'Retire',exact:true}).click();
        await expect(form.getByRole('button',{name:'Save receipt',exact:true})).toBeDisabled();
        await expect(form.getByLabel('Received from')).toHaveValue('Renamed party');
        expect(daily.writes.filter(row=>row.kind==='businessMasterChange')).toHaveLength(3);
    } finally { release(); }
    await expect.poll(()=>daily.writes.filter(row=>row.kind==='businessMasterChange')).toHaveLength(4);
    await expect(form.getByLabel('Received from')).toHaveValue('');
    await expect(form.getByRole('button',{name:'Search by name',exact:true})).toHaveAttribute('aria-expanded','true');
    await expect(form.getByRole('button',{name:'Renamed party',exact:true})).toHaveCount(0);
    expect(daily.writes.filter(row=>row.kind==='businessCash')).toEqual([posted]);
    const metadata=daily.writes.filter(row=>row.kind==='businessMasterChange');
    expect(metadata).toHaveLength(4);
    expect(metadata[0]).toMatchObject({targetId:party?.id,previousId:party?.id,action:'rename'});
    expect(metadata[3]).toMatchObject({targetId:party?.id,previousId:metadata[0].id,action:'retire'});
    await page.reload();
    await page.getByRole('button',{name:/Daily accounts.*Open|Daily Ledger.*Open/i}).click();
    await dailyBusiness(page);
    await expect(shell.getByRole('button',{name:/Renamed party.*₹100/})).toBeVisible();
    await fits(page);
});

test('profile reload recovers an unavailable read without changing central identity',async({page})=>{
 const state=await backend(page);await login(page)
 state.profileUnavailable=true
 const posts:unknown[]=[];page.on('request',r=>{if(r.method()==='POST'&&new URL(r.url()).pathname.endsWith('/profile'))posts.push(r.postDataJSON())})
 await page.getByLabel('More options',{exact:true}).click();await page.getByRole('button',{name:'Profile',exact:true}).click()
 const profile=page.getByRole('region',{name:'Common account profile',exact:true})
 await expect(profile.getByText('Profile could not be loaded or saved. Please retry.',{exact:true})).toBeVisible()
 await expect(profile.getByRole('button',{name:'Edit profile',exact:true})).toHaveCount(0)
 const before=state.paths.filter(p=>p==='profile').length
 state.profileUnavailable=false;await profile.getByRole('button',{name:'Reload',exact:true}).click()
 await expect(profile.getByText('Sample customer',{exact:true}).first()).toBeVisible()
 await expect(profile.getByText('ORBIS ID: '+customer.displayId,{exact:true})).toBeVisible()
 expect(state.paths.filter(p=>p==='profile').length).toBe(before+1);expect(posts).toEqual([])
})

test('simulated Android identity hint failure offers reload and explicit login with guarded native Google chooser',async({page})=>{
 const hint='orbis.khata.android.local.actor.v1'
 const calls:{action:string;body?:unknown}[]=[];let challenges=0
 const headers={'access-control-allow-origin':'http://127.0.0.1:4187','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'content-type,authorization'}
 await page.addInitScript(({hint})=>{
  localStorage.setItem('orbis-khata-ui-language-v1','en');localStorage.setItem(hint,'fixture-invalid-identity')
  const nativeCalls:unknown[]=[]
  Object.assign(window,{androidBridge:{},nativeGoogleFixtureCalls:nativeCalls,Capacitor:{PluginHeaders:[{name:'OrbisGoogleIdentity',methods:[{name:'choose',rtype:'promise'}]}],nativePromise:async(plugin:string,method:string,options:unknown)=>{
   if(plugin!=='OrbisGoogleIdentity'||method!=='choose')throw Error('Fixture plugin unavailable')
   nativeCalls.push(options);if(nativeCalls.length===1)throw Error('Fixture cancelled chooser')
   return {idToken:'fixture-native-google-token'}
  }}})
 },{hint})
 await page.route('https://admin.example.test/**',async r=>{
  if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers})
  const action=new URL(r.request().url()).pathname.split('/').at(-1)!;calls.push({action,body:r.request().postDataJSON()??undefined})
  if(action==='challenge'){challenges++;return r.fulfill({headers,json:{clientId:'123-fixture.apps.googleusercontent.com',nonce:'n'.repeat(42)+challenges,nonceDigest:'d'.repeat(63)+challenges}})}
  if(action==='google')return r.fulfill({headers,status:401,json:{error:'CUSTOMER_GOOGLE_LINK_REQUIRED'}})
  return r.fulfill({headers,status:401,json:{error:'CUSTOMER_LOGIN_REQUIRED'}})
 })
 await page.route('https://accounts.google.com/**',r=>r.abort())
 await page.goto('/')
 const diagnostic=page.getByTestId('native-auth-diagnostic'),online=page.getByRole('button',{name:'Sign in again online',exact:true})
 await expect(diagnostic).toHaveText('Error code: OFFLINE_RESTORE / ANDROID_LOCAL_IDENTITY_HINT_INVALID')
 const reload=page.waitForEvent('framenavigated',f=>f===page.mainFrame())
 await page.getByRole('button',{name:'Retry',exact:true}).click();await reload
 await expect(diagnostic).toHaveText('Error code: OFFLINE_RESTORE / ANDROID_LOCAL_IDENTITY_HINT_INVALID')
 expect(await page.evaluate(key=>localStorage.getItem(key),hint)).toBe('fixture-invalid-identity')
 await online.click()
 await expect(page.getByRole('form',{name:'Log in',exact:true})).toBeVisible()
 await expect(diagnostic).toHaveCount(0)
 const google=page.getByRole('button',{name:'Continue with Google',exact:true})
 await google.click();await expect(page.getByText(/Could not continue with Google/)).toBeVisible()
 expect(calls.filter(c=>c.action==='google')).toEqual([])
 await google.click();await expect.poll(()=>calls.filter(c=>c.action==='google').length).toBe(1)
 expect(calls.filter(c=>c.action==='google')[0].body).toEqual({nonce:'n'.repeat(42)+'2',idToken:'fixture-native-google-token'})
 expect(await page.evaluate(()=>Reflect.get(window,'nativeGoogleFixtureCalls'))).toEqual([
  {clientId:'123-fixture.apps.googleusercontent.com',nonce:'d'.repeat(63)+'1'},
  {clientId:'123-fixture.apps.googleusercontent.com',nonce:'d'.repeat(63)+'2'}
 ])
 await expect(page.getByText(/Could not continue with Google/)).toBeVisible()
 expect(await page.evaluate(key=>localStorage.getItem(key),hint)).toBe('fixture-invalid-identity')
 await expect(page.getByText(customer.displayId,{exact:true})).toHaveCount(0)
})

test('signed-in Lottery module picker and header customer shortcut preserve existing actor',async({page})=>{
 const state=await backend(page);await login(page)
 await page.locator('[data-workspace-card="lottery"]').getByRole('button',{name:/Lottery.*Open/}).click()
 const lottery=page.getByRole('region',{name:'Lottery accounts',exact:true})
 await expect(lottery).toBeVisible()
 await lottery.locator('.module-picker > summary').click()
 await lottery.getByRole('navigation',{name:'Choose module'}).getByRole('button',{name:/Customer view/i}).click()
 await expect(page.getByRole('heading',{name:'Customer view',exact:false})).toBeVisible()
 await page.getByRole('navigation',{name:'Customer view navigation'}).getByRole('button',{name:'Lottery',exact:true}).click()
 await expect(lottery).toBeVisible()
 await lottery.getByLabel('More options',{exact:true}).click()
 await lottery.locator('.workspace-menu-panel').getByRole('button',{name:/Customer view/i}).click()
 await expect(page.getByRole('heading',{name:'Customer view',exact:false})).toBeVisible()
 expect(state.data.some(b=>b.operation==='lottery')).toBe(true)
 expect(state.data.every(b=>['party-sharing','lottery','companies','workspace','masters','inventory-report','expense-report','report','retired-companies','drive-recovery'].includes(String(b.operation)))).toBe(true)
})
