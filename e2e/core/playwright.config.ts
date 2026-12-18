import { resolve } from 'node:path'
import { defineConfig, devices } from '@playwright/test'

/**
 * Private config for the onboarding / weigh-in / You screenshots: its own build dir and port (4191),
 * so it never touches dist/ or the shared 4173 preview. Run:
 *   BASE_PATH=/weight-loss/ npx vite build --outDir /tmp/mirror-core-dist --emptyOutDir
 *   npx playwright test -c e2e/core/playwright.config.ts
 */
const PORT = 4191
const iPhone = devices['iPhone 17 Pro']

export default defineConfig({
  testDir: '.',
  testMatch: /.*\.spec\.ts/,
  outputDir: '/tmp/mirror-core-results',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    ...iPhone,
    browserName: 'webkit',
    viewport: { width: 390, height: 844 },
    screen: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    baseURL: `http://localhost:${PORT}/weight-loss/`,
    serviceWorkers: 'block',
  },
  webServer: {
    // Playwright runs this from the config's directory by default, where vite finds no vite.config.ts
    // and serves with base '/', so every /weight-loss/assets/... request 404s. Run from the project root.
    // BASE_PATH must reach vite too (vite.config derives `base` from it). --bypass-lock: other agents
    // run their own previews and Vite allows only one per project by default.
    cwd: resolve(import.meta.dirname, '../..'),
    command: `npx vite preview --outDir /tmp/mirror-core-dist --port ${PORT} --strictPort --bypass-lock`,
    env: { BASE_PATH: '/weight-loss/' },
    url: `http://localhost:${PORT}/weight-loss/`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
})
