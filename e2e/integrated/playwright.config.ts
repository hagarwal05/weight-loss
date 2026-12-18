import { resolve } from 'node:path'
import { defineConfig, devices } from '@playwright/test'

/**
 * Integrated screenshot run: its own build dir and port, so it never touches the shared dist/ or 4173.
 *   BASE_PATH=/weight-loss/ npx vite build --outDir /tmp/mirror-integrated-dist --emptyOutDir
 *   npx playwright test -c e2e/integrated/playwright.config.ts
 */
const PORT = Number(process.env.INTEGRATED_E2E_PORT ?? 4195)
const BASE_PATH = '/weight-loss/'
const DIST = process.env.INTEGRATED_E2E_DIST ?? '/tmp/mirror-integrated-dist'
const iPhone = devices['iPhone 17 Pro']

export default defineConfig({
  testDir: '.',
  testMatch: /integrated\.spec\.ts/,
  outputDir: '/tmp/mirror-integrated-results',
  workers: 3,
  retries: 0,
  reporter: 'list',
  timeout: 90_000,
  use: {
    ...iPhone,
    browserName: 'webkit',
    viewport: { width: 390, height: 844 },
    screen: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    baseURL: `http://localhost:${PORT}${BASE_PATH}`,
    // page.route can't see requests a service worker handles, and nothing here needs the worker.
    serviceWorkers: 'block',
  },
  webServer: {
    command: `npx vite preview --outDir ${DIST} --port ${PORT} --strictPort --bypass-lock`,
    cwd: resolve(import.meta.dirname, '../..'),
    env: { BASE_PATH },
    url: `http://localhost:${PORT}${BASE_PATH}`,
    reuseExistingServer: false,
    timeout: 60_000,
    stdout: 'pipe',
  },
})
