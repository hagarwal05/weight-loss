import { defineConfig, devices } from '@playwright/test'

/**
 * Private config for the diary/calendar screenshots: its own build dir (/tmp/mirror-diary-dist)
 * and port (4193) so it never touches the shared dist/ or the main e2e server.
 *   BASE_PATH=/weight-loss/ npx vite build --outDir /tmp/mirror-diary-dist --emptyOutDir
 *   npx playwright test -c e2e/diary/playwright.config.ts
 */
const PORT = 4193
const BASE = '/weight-loss/'

export default defineConfig({
  testDir: '.',
  testMatch: /diary\.spec\.ts/,
  outputDir: '/tmp/mirror-diary-results',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  timeout: 90_000,
  use: {
    ...devices['iPhone 17 Pro'],
    browserName: 'webkit',
    viewport: { width: 390, height: 844 },
    screen: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    baseURL: `http://localhost:${PORT}${BASE}`,
    serviceWorkers: 'block',
  },
  webServer: {
    command: 'sh serve.sh',
    url: `http://localhost:${PORT}${BASE}`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
})
