import fs from 'node:fs'
import { defineConfig, devices } from '@playwright/test'

const previewPort = Number(process.env.WEB_PREVIEW_PORT || 4173)
const baseURL = `http://127.0.0.1:${previewPort}`

const hasSystemChrome =
  !process.env.CI &&
  process.platform === 'win32' &&
  [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
  ].some((candidate) => fs.existsSync(candidate))

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: {
    baseURL,
    trace: 'on-first-retry'
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        ...(hasSystemChrome ? { channel: 'chrome' as const } : {})
      }
    }
  ],
  webServer: {
    command: `npx vite preview --host 127.0.0.1 --port ${previewPort} --strictPort`,
    url: baseURL,
    reuseExistingServer: process.env.PW_REUSE_SERVER === '1',
    timeout: 60_000
  }
})
