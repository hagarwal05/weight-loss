/**
 * Shared test harness for the onboarding / weigh-in / You tests: render the whole app on a memory
 * router (so sheets, toasts and the gate behave as in production), emulate display mode, seed weights.
 * Test-only: nothing in the app imports this.
 */
import { createMemoryHistory } from '@tanstack/react-router'
import { act, render } from '@testing-library/react'
import { toast } from 'sonner'
import { vi } from 'vitest'
import { App } from '@/app/App'
import { closeSheet } from '@/app/sheets'
import { createAppRouter } from '@/app/router'
import { weightRepo } from '@/db'
import { addDaysKey, toDayKey } from '@/domain'

export async function renderApp(path = '/'): Promise<HTMLElement> {
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }))
  await act(async () => {
    await router.load()
  })
  // Mount into #root exactly like src/main.tsx, so the drawer's inert handling applies.
  const root = document.body.appendChild(Object.assign(document.createElement('div'), { id: 'root' }))
  render(<App router={router} />, { container: root })
  return root
}

export function cleanupApp(): void {
  act(() => {
    toast.dismiss()
    closeSheet()
  })
  document.getElementById('root')?.remove()
}

const realMatchMedia = typeof window !== 'undefined' ? window.matchMedia : undefined

/** Emulate launching from the Home Screen (standalone) or from a browser tab. */
export function mockStandalone(standalone: boolean): void {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn((query: string) => ({
      matches: standalone && query === '(display-mode: standalone)',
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

export function restoreMatchMedia(): void {
  if (realMatchMedia) Object.defineProperty(window, 'matchMedia', { writable: true, configurable: true, value: realMatchMedia })
}

/** The app's "today" for a test profile with the default 03:00 cutoff. */
export const testToday = (): string => toDayKey(new Date(), { cutoffHour: 3 })

/**
 * Weigh-ins (oldest first) ending `lastDaysAgo` days before today (default 0 = the last one is today).
 * Goes through the repo, like the app. Returns the day keys.
 */
export async function seedWeights(kgs: readonly number[], options: { lastDaysAgo?: number } = {}): Promise<string[]> {
  const last = addDaysKey(testToday(), -(options.lastDaysAgo ?? 0))
  const dates: string[] = []
  for (let i = 0; i < kgs.length; i++) {
    const date = addDaysKey(last, i - (kgs.length - 1))
    await weightRepo.upsert({ date, kg: kgs[i]! })
    dates.push(date)
  }
  return dates
}
