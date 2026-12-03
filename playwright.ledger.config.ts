import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './e2e-ledger', workers: 1, retries: 0, timeout: 45_000,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report/ledger' }]],
  outputDir: 'test-results/ledger',
  use: { baseURL: 'http://127.0.0.1:4191', trace: 'retain-on-failure', screenshot: 'only-on-failure',
    launchOptions: process.env.KHATA_CHROMIUM_EXECUTABLE ? { executablePath: process.env.KHATA_CHROMIUM_EXECUTABLE } : undefined },
  projects: [
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
    { name: 'tablet', use: { ...devices['Desktop Chrome'], viewport: { width: 768, height: 1024 }, hasTouch: true } },
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 900 } } },
  ],
  webServer: process.env.KHATA_LEDGER_INLINE_FIXTURE === '1' ? undefined : { command: 'node node_modules/vite/bin/vite.js --config vite.daily-ledger-preview.config.ts --host 127.0.0.1 --port 4191 --strictPort',
    url: 'http://127.0.0.1:4191', reuseExistingServer: false, timeout: 60_000 },
})
