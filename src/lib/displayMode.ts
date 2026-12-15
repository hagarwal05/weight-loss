export type DisplayMode = 'standalone' | 'fullscreen' | 'minimal-ui' | 'window-controls-overlay' | 'browser'

const MODES: readonly Exclude<DisplayMode, 'browser'>[] = [
  'standalone',
  'fullscreen',
  'minimal-ui',
  'window-controls-overlay',
]

function matches(query: string): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(query).matches
    : false
}

/** Current display mode. iOS Safari also reports Home Screen launches via `navigator.standalone`. */
export function getDisplayMode(): DisplayMode {
  for (const mode of MODES) {
    if (matches(`(display-mode: ${mode})`)) return mode
  }
  if (typeof navigator !== 'undefined' && navigator.standalone === true) return 'standalone'
  return 'browser'
}

/** True when launched as an installed (Home Screen) app. */
export function isStandalone(): boolean {
  return getDisplayMode() === 'standalone' || getDisplayMode() === 'fullscreen'
}

/** Subscribe to display-mode changes (e.g. a desktop PWA window being popped out). */
export function onDisplayModeChange(listener: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {}
  const lists = MODES.map((mode) => window.matchMedia(`(display-mode: ${mode})`))
  for (const list of lists) list.addEventListener?.('change', listener)
  return () => {
    for (const list of lists) list.removeEventListener?.('change', listener)
  }
}
