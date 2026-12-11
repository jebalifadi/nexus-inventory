import { defineConfig } from '@playwright/test'
import base from './playwright.config.ts'

// The README screenshots: the same servers as the browser tests, one story with demo data.
export default defineConfig({
  ...base,
  testDir: './screenshots',
  timeout: 120_000,
  use: { ...base.use, viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, trace: 'off' },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
})
