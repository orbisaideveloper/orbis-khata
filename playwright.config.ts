import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  outputDir: 'test-results/smoke',
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: { baseURL: 'http://127.0.0.1:4173', trace: 'retain-on-failure', launchOptions: process.env.KHATA_CHROMIUM_EXECUTABLE ? { executablePath: process.env.KHATA_CHROMIUM_EXECUTABLE } : undefined },
  projects: [{ name: 'chromium-mobile', use: { ...devices['Pixel 7'] } }],
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: false,
    env: { VITE_KHATA_GUEST_UI: 'true', VITE_ORBIS_CUSTOMER_API_URL: '', VITE_KHATA_DATA_URL: '' },
    timeout: 60_000,
  },
})
