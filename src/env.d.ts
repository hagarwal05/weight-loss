/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/vanillajs" />

/** package.json version, injected at build time (vite.config.ts `define`). */
declare const __APP_VERSION__: string
/** Short GITHUB_SHA in CI, otherwise `local-<utc timestamp>`. */
declare const __BUILD_ID__: string
/** ISO timestamp of the build. */
declare const __BUILD_TIME__: string

interface Navigator {
  /** iOS Safari: true when launched from the Home Screen. */
  readonly standalone?: boolean
}
