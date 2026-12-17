import { useSyncExternalStore } from 'react'

const QUERY = '(prefers-reduced-motion: reduce)'

function subscribe(onChange: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {}
  const mq = window.matchMedia(QUERY)
  mq.addEventListener('change', onChange)
  return () => mq.removeEventListener('change', onChange)
}

const snapshot = (): boolean =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(QUERY).matches

/**
 * Live prefers-reduced-motion. Read straight from matchMedia (not Motion's cached copy) so a settings
 * change takes effect immediately and tests can mock it per case. The server snapshot is "no motion":
 * static markup (sheets, tests) never contains animation.
 */
export const usePrefersReducedMotion = (): boolean => useSyncExternalStore(subscribe, snapshot, () => true)
