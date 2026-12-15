import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { aiOriginsPattern } from './src/lib/aiOrigins.ts'

/**
 * Base path. GitHub Pages serves the app from /<repo-name>/, so CI sets BASE_PATH=/<repo-name>/.
 * Locally (and on Vercel later) it defaults to '/'.
 */
function normaliseBase(raw: string): string {
  let base = raw.trim() || '/'
  if (!base.startsWith('/')) base = `/${base}`
  if (!base.endsWith('/')) base = `${base}/`
  return base
}

const base = normaliseBase(process.env.BASE_PATH ?? '/')

const pkg = JSON.parse(readFileSync(resolve(import.meta.dirname, 'package.json'), 'utf8')) as {
  version: string
  description: string
}

const buildTime = new Date().toISOString()
/** Short commit SHA in CI (GitHub Actions or Vercel), otherwise a local build timestamp (UTC). */
const commitSha = process.env.GITHUB_SHA || process.env.VERCEL_GIT_COMMIT_SHA
const buildId = commitSha ? commitSha.slice(0, 7) : `local-${buildTime.replace(/[-:T]/g, '').slice(0, 14)}`

const LIGHT_BG = '#fcf8f1' // oklch(98% 0.01 80)

/**
 * Emits dist/version.json. The update flow fetches it with `cache: 'no-store'` to learn whether a
 * newer build is deployed before calling registration.update(), and to tell real updates from the
 * iOS "same worker reinstalled" loop. It is deliberately NOT precached.
 */
function buildInfoPlugin(): Plugin {
  return {
    name: 'mirror:build-info',
    apply: 'build',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: `${JSON.stringify({ version: pkg.version, buildId, builtAt: buildTime }, null, 2)}\n`,
      })
    },
  }
}

/**
 * The CSP <meta> in index.html is written for the production bundle (script-src 'self').
 * Vite's dev server needs an inline React Refresh preamble and a ws: HMR socket, so the tag is
 * stripped only in `vite dev`. `vite build` / `vite preview` keep it.
 */
function stripCspInDev(): Plugin {
  return {
    name: 'mirror:strip-csp-in-dev',
    apply: 'serve',
    transformIndexHtml(html) {
      return html.replace(/<meta\s+http-equiv="Content-Security-Policy"[^>]*>\s*/i, '')
    },
  }
}

export default defineConfig({
  base,
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __BUILD_ID__: JSON.stringify(buildId),
    __BUILD_TIME__: JSON.stringify(buildTime),
  },
  resolve: {
    alias: {
      '@': resolve(import.meta.dirname, './src'),
    },
  },
  server: {
    port: 5173,
  },
  preview: {
    port: 4173,
    strictPort: true,
  },
  build: {
    target: 'es2022',
    // Third-party licence notices (MIT/ISC/Apache-2.0/OFL) travel with the bundle, since the
    // minifier strips @license banners. Markdown content in a .txt file, so iOS Safari displays
    // it as text; served at <base>licenses.txt (not a dot-directory, which Pages may skip).
    license: { fileName: 'licenses.txt' },
    rolldownOptions: {
      output: {
        // Long-lived vendor chunks, so an app-only deploy doesn't make the phone re-download React.
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 30 },
            { name: 'router', test: /node_modules[\\/]@tanstack[\\/]/, priority: 20 },
            {
              name: 'ui',
              test: /node_modules[\\/](@base-ui|@floating-ui|sonner|lucide-react|cn|class-variance-authority|tabbable|use-sync-external-store|reselect)[\\/]/,
              priority: 10,
            },
          ],
        },
      },
    },
  },
  plugins: [
    react(),
    tailwindcss(),
    stripCspInDev(),
    buildInfoPlugin(),
    VitePWA({
      strategies: 'generateSW',
      registerType: 'prompt',
      // Registration happens in app code (src/pwa/updates.ts) via `virtual:pwa-register`, so no
      // inline register script is injected into index.html (it would violate script-src 'self').
      injectRegister: false,
      // public/ icons are already matched by workbox.globPatterns below, and the plugin adds
      // manifest.webmanifest to the precache itself; letting it add the icons again
      // (includeAssets / includeManifestIcons) would duplicate precache entries.
      includeManifestIcons: false,
      manifest: {
        id: base,
        name: 'Mirror',
        short_name: 'Mirror',
        description: pkg.description,
        lang: 'en',
        dir: 'ltr',
        start_url: base,
        scope: base,
        display: 'standalone',
        orientation: 'portrait',
        theme_color: LIGHT_BG,
        background_color: LIGHT_BG,
        categories: ['health', 'fitness', 'lifestyle'],
        // Relative to the manifest URL, so they resolve under any base path.
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          {
            src: 'maskable-icon-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // App shell only. User data lives in IndexedDB (M2+), never in the Cache API.
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
        globIgnores: [
          'version.json',
          'licenses.txt',
          // Only precache the latin font subsets; others stay on the network if ever needed.
          '**/*-{cyrillic,cyrillic-ext,greek,greek-ext,vietnamese}-wght-*.woff2',
          '**/*-wght-italic.woff2',
        ],
        // Relative to the SW location, so it resolves to <base>index.html.
        navigateFallback: 'index.html',
        // Real files that may be opened directly must not be answered with the app shell.
        navigateFallbackDenylist: [/\/licenses\.txt$/, /\/version\.json$/],
        cleanupOutdatedCaches: true,
        // Prompt mode: a new worker waits until the user accepts (SKIP_WAITING message).
        skipWaiting: false,
        clientsClaim: true,
        runtimeCaching: [
          // AI provider calls must never be cached (they carry keys and meal photos).
          { urlPattern: aiOriginsPattern(), handler: 'NetworkOnly', method: 'GET' },
          { urlPattern: aiOriginsPattern(), handler: 'NetworkOnly', method: 'POST' },
        ],
      },
      devOptions: {
        enabled: false,
      },
    }),
  ],
})
