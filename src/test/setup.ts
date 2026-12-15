import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach, vi } from 'vitest'

afterEach(() => {
  cleanup()
})

// jsdom lacks matchMedia; default to "browser tab, light, no reduced-motion".
if (typeof window !== 'undefined' && typeof window.matchMedia !== 'function') {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(() => false),
    })),
  })
}

// Build-time constants injected by vite `define` (vitest merges vite.config.ts, but keep a fallback).
const globals = globalThis as Record<string, unknown>
globals.__APP_VERSION__ ??= '0.0.0-test'
globals.__BUILD_ID__ ??= 'test'
globals.__BUILD_TIME__ ??= '1970-01-01T00:00:00.000Z'

// jsdom doesn't implement scrolling; the router's scroll restoration calls it.
if (typeof window !== 'undefined') {
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
}
