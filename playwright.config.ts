import { defineConfig, devices } from '@playwright/test'

/**
 * e2e runs against `vite preview` of a production build served under the GitHub Pages subpath,
 * so base-path, manifest and service-worker behaviour match the deployed site.
 */
const BASE_PATH = process.env.E2E_BASE_PATH ?? '/weight-loss/'
const PORT = Number(process.env.E2E_PORT ?? 4173)
const iPhone = devices['iPhone 17 Pro']

export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}${BASE_PATH}`,
    trace: 'retain-on-failure',
    serviceWorkers: 'allow',
  },
  projects: [
    {
      // The shared gate (deploy.yml): top-level specs only. The feature folders (e2e/core, home,
      // diary, ai) have their own configs, private build dirs and ports for their screenshot runs.
      name: 'iphone',
      testMatch: /e2e\/[^/]+\.spec\.ts$/,
      testIgnore: /e2e\/(screenshots|update-flow)\.spec\.ts$/,
      use: { ...iPhone, browserName: 'webkit' },
    },
    {
      // Opt-in (`npm run e2e:update`): rebuilds dist/ mid-test to simulate a redeploy.
      name: 'update-flow',
      testMatch: /e2e\/update-flow\.spec\.ts$/,
      fullyParallel: false,
      use: { ...iPhone, browserName: 'webkit' },
    },
    {
      // iPhone 12-17 logical size (390x844 @3x) for the design-review screenshots in artifacts/m1.
      name: 'screenshots',
      testMatch: /e2e\/screenshots\.spec\.ts$/,
      use: {
        ...iPhone,
        browserName: 'webkit',
        viewport: { width: 390, height: 844 },
        screen: { width: 390, height: 844 },
        deviceScaleFactor: 3,
      },
    },
  ],
  webServer: {
    command: `npx vite build && npx vite preview --port ${PORT} --strictPort`,
    env: { BASE_PATH },
    url: `http://localhost:${PORT}${BASE_PATH}`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    stdout: 'pipe',
  },
})
