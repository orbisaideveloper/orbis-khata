import { defineConfig } from '@playwright/test'
import central from './playwright.central.config'

export default defineConfig({
  ...central,
  testDir: './e2e-google',
  outputDir: 'test-results/google',
  use: { ...central.use, baseURL: 'http://127.0.0.1:4189' },
  webServer: {
    command: 'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 4189 --strictPort',
    url: 'http://127.0.0.1:4189',
    reuseExistingServer: false,
    timeout: 60_000,
    env: { VITE_ORBIS_CUSTOMER_API_URL: 'https://admin.example.test', VITE_KHATA_DATA_URL: 'https://data.example.test/khata',
      VITE_KHATA_GUEST_UI: 'false', VITE_KHATA_GOOGLE_SIGN_IN: 'enabled' },
  },
})
