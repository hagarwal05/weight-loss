import { defineConfig, devices } from '@playwright/test'

/**
 * Private config for the Home screenshots: its own build dir and port so it never touches the shared
 * dist/ or 4173. Build first: BASE_PATH=/weight-loss/ npx vite build --outDir /tmp/mirror-home-dist --emptyOutDir
 */
const PORT = 4192
const iPhone = devices['iPhone 17 Pro']

export default defineConfig({
  testDir: '.',
  outputDir: '/tmp/mirror-home-results',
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
    command: `npx vite preview --outDir /tmp/mirror-home-dist --port ${PORT} --strictPort`,
    // Playwright runs this from the config's directory; vite needs the project root to find vite.config.ts.
    cwd: '../..',
    env: { BASE_PATH: '/weight-loss/' },
    url: `http://localhost:${PORT}/weight-loss/`,
    reuseExistingServer: true,
    timeout: 60_000,
  },
})
