import { resolve } from 'node:path'
import { defineConfig, devices } from '@playwright/test'

/**
 * Private config for the AI screenshots: its own build dir (/tmp/mirror-ai-dist, built with
 * BASE_PATH=/weight-loss/) and its own port, so it never touches the shared dist/ or port 4173.
 *   BASE_PATH=/weight-loss/ npx vite build --outDir /tmp/mirror-ai-dist --emptyOutDir
 *   npx playwright test -c e2e/ai/playwright.config.ts
 */
const PORT = Number(process.env.AI_E2E_PORT ?? 4194)
const BASE_PATH = '/weight-loss/'
const DIST = process.env.AI_E2E_DIST ?? '/tmp/mirror-ai-dist'
const iPhone = devices['iPhone 17 Pro']

export default defineConfig({
  testDir: '.',
  testMatch: /ai-screenshots\.spec\.ts/,
  outputDir: '/tmp/mirror-ai-results',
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
