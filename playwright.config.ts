import { defineConfig } from '@playwright/test'
const baseURL = process.env.VELL_TEST_URL || 'http://localhost:1420'
// WebKit trace screenshots can exhaust WindowServer while the display sleeps (microsoft/playwright#43066).
// Workers reload this config without the runner's --browser argument, so pass the decision to them.
const includesWebKit = process.argv.some((arg, i) =>
  /^--browser=(webkit|all)$/i.test(arg) || (arg === '--browser' && /^(webkit|all)$/i.test(process.argv[i + 1])),
)
if (process.platform === 'darwin' && includesWebKit) process.env.VELL_DISABLE_TRACE_SCREENSHOTS = '1'

export default defineConfig({
  testDir: 'e2e',
  timeout: 40000,
  expect: { timeout: 8000 },
  use: {
    baseURL,
    // Module workflows exercise named links, recent items and the save status in the full sidebar.
    // Window chrome tests start with empty storage to check the actual startup layout.
    storageState: {
      cookies: [],
      origins: [
        { origin: new URL(baseURL).origin, localStorage: [{ name: 'vell-sidebar-startup', value: 'full' }] },
      ],
    },
    viewport: { width: 1440, height: 900 },
    screenshot: 'only-on-failure',
    trace: { mode: 'retain-on-failure', screenshots: process.env.VELL_DISABLE_TRACE_SCREENSHOTS !== '1' },
  },
  webServer: process.env.VELL_TEST_URL
    ? undefined
    : { command: 'pnpm dev', url: baseURL, reuseExistingServer: !process.env.CI, timeout: 45000 },
})
