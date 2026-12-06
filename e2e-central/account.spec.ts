import { emptyStatementRelay } from './statement-relay-fixture';
import { expect, test, type Page } from '@playwright/test';
// These test-only protocol responses prove browser wiring, never live Auth or SQL.
const customer = { orbisIdentityId: '11111111-1111-7111-8111-111111111111', displayId: 'ORB-U-23456789' };
const session = { version: 'orbis.customer.v1', customer, session: { accessToken: 'test.access', refreshToken: 'test.refresh', expiresIn: 3600 } };
async function backend(page: Page) {
    const state = { revoked: false, paths: [] as string[], data: [] as Record<string, unknown>[], companies: [] as {
            id: string;
            name: string;
        }[] };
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
        if(await emptyStatementRelay(route)) return;

        if (route.request().method() === 'OPTIONS') {
            await route.fulfill({ status: 204, headers });
            return;
        }
        expect(route.request().headers().authorization).toBe('Bearer test.access');
        const body = route.request().postDataJSON() as Record<string, unknown>;
        state.data.push(body);
        expect(body.version).toBe('orbis.khata.data.v1');
        const input = body.input as Record<string, unknown>;
        expect(['companies', 'create', 'workspace', 'retired-companies', 'masters', 'inventory-report', 'expense-report', 'report']).toContain(body.operation);
        let data: unknown = state.companies;
        if (body.operation === 'workspace') {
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
    return state;
}
async function openLogin(page: Page) {
    await page.goto('/');
    await page.getByRole('combobox', { name: 'ভাষা নির্বাচন' }).selectOption('en');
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
test('same signup source on mobile/desktop; session reload and gateway ownership', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    const state = await backend(page);
    await openLogin(page);
    await page.getByRole('button', { name: 'Create account', exact: true }).click();
    await page.getByLabel('First name', { exact: true }).fill('Test');
    await page.getByLabel('Last name', { exact: true }).fill('Customer');
    await page.locator('input[name="email"]').fill('customer@example.test');
    await page.locator('input[name="password"]').fill('test-password');
    await fits(page);
    await page.getByRole('form', { name: 'Create account', exact: true }).getByRole('button', { name: 'Create account', exact: true }).click();
    await expect(page.getByText(customer.displayId, { exact: true })).toBeVisible();
    expect(state.paths).toContain('signup');
    await page.reload();
    await expect(page.getByText(customer.displayId, { exact: true })).toBeVisible();
    expect(state.paths).toContain('session');
    await page.getByRole('button', { name: /Khata Boi.*Open/ }).click();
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
    const state = await backend(page);
    await login(page);
    await fits(page);
    await page.getByLabel('More options', { exact: true }).click();
    await page.getByRole('button', { name: 'Log out', exact: true }).click();
    await expect(page.getByText(customer.displayId, { exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('orbis.central.customer.v1'))).toBeNull();
    expect(state.paths).toContain('logout');
    await page.reload();
    await expect(page.getByRole('button', { name: 'Get started →', exact: true })).toBeVisible();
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
    await page.goto('/?orbis_recovery=1#token_hash=' + 'a'.repeat(64) + '&type=recovery');
    await expect(page.getByRole('button', { name: 'Save password', exact: true })).toBeVisible();
    expect(page.url()).not.toContain('token_hash');
    await page.locator('input[name="password"]').fill('changed-password');
    await fits(page);
    await page.getByRole('button', { name: 'Save password', exact: true }).click();
    await expect(page.getByText(customer.displayId, { exact: true })).toBeVisible();
    expect(state.paths).toContain('recovery');
    expect(state.paths).toContain('password');
});
test('shared profile save and reload preserve the central ID', async ({ page }) => {
    await backend(page);
    await login(page);
    await page.getByLabel('More options', { exact: true }).click();
    await page.getByRole('button', { name: 'Account & Profile', exact: true }).click();
    const profile = page.getByRole('region', { name: 'Common account profile', exact: true });
    const heading = page.getByRole('heading', { name: 'Account & Profile', exact: true });
    await expect(heading).toBeVisible();
    await expect(profile.getByText('Your Profile', { exact: true })).toBeVisible();
    await expect(profile.getByText('customer@example.test', { exact: true })).toBeVisible();
    await expect(page.getByLabel('More options', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('region', {name:'Privacy and account deletion',exact:true})).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath('account-settings.png'), fullPage: true });

    await profile.getByText('Edit profile', { exact: true }).click();
    await profile.getByLabel('Name', { exact: true }).fill('Updated customer');
    await profile.getByLabel('Address', { exact: true }).fill('Test address');
    await profile.getByRole('button', { name: 'Save profile', exact: true }).click();
    await expect(profile.getByText('Profile saved to your central account.')).toBeVisible();
    await page.reload();
    await page.getByLabel('More options', { exact: true }).click();
    await page.getByRole('button', { name: 'Account & Profile', exact: true }).click();
    await expect(profile.getByText('Updated customer', { exact: true })).toBeVisible();
    await profile.getByText('Edit profile', { exact: true }).click();
    await expect(profile.getByLabel('Name', { exact: true })).toHaveValue('Updated customer');
    await expect(profile.getByLabel('Address', { exact: true })).toHaveValue('Test address');
    await expect(page.getByText(customer.displayId, { exact: true })).toBeVisible();
    await fits(page);
});


test('workspace help supports keyboard guidance, skip and replay', async ({ page }) => {
    await backend(page);
    await login(page);
    await page.getByLabel('More options', { exact: true }).click();
    await page.getByRole('button', { name: 'Help & Tutorials', exact: true }).click();
    await page.getByRole('checkbox', { name: /Show tutorial hints/i }).check();
    const guide = page.locator('.guided-tutorial');
    const open = guide.getByText('Help & Tutorials', { exact: true });
    await open.focus();
    await page.keyboard.press('Enter');
    await expect(guide).toContainText('Open the module you want to use.');
    await expect(guide.getByRole('button', { name: 'Back', exact: true })).toBeDisabled();
    await page.screenshot({ path: test.info().outputPath('workspace-tutorial.png'), fullPage: true });
    await guide.getByRole('button', { name: 'Next' }).click();
    await expect(guide).toContainText('Return to Main home');
    await guide.getByRole('button', { name: 'Back', exact: true }).click();
    await guide.getByRole('button', { name: 'Skip' }).click();
    await guide.getByRole('button', { name: 'Replay tutorial' }).click();
    await expect(guide).toContainText('Open the module you want to use.');
    await guide.getByRole('button', { name: 'Next' }).click();
    await guide.getByRole('button', { name: 'Finish' }).click();
    await expect(guide.getByRole('button', { name: 'Replay tutorial' })).toBeVisible();
});

test('main menu has one ordered route per settings page', async ({ page }) => {
    await backend(page);
    await login(page);
    const menu = page.getByLabel('More options', { exact: true });
    const names = ['Account & Profile', 'Switch account', 'Security & sign-in', 'Backup & Restore',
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
