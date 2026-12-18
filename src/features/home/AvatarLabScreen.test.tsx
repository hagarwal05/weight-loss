import 'fake-indexeddb/auto'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createAppRouter } from '@/app/router'
import type { MirrorDB } from '@/db'
import { disposeDb, useOnboardedAppDb } from '@/test/db'

let db: MirrorDB
beforeEach(async () => {
  db = await useOnboardedAppDb()
})
afterEach(async () => {
  vi.unstubAllEnvs()
  await disposeDb(db)
})

async function openLab() {
  const router = createAppRouter(createMemoryHistory({ initialEntries: ['/lab'] }))
  await act(async () => {
    await router.load()
  })
  render(<RouterProvider router={router} />, { container: document.body.appendChild(document.createElement('div')) })
  await screen.findByRole('heading', { name: 'Avatar lab' })
  return document.querySelector('main') as HTMLElement
}

describe('the avatar lab', () => {
  it('hides the developer readouts (raw band name, f/m/h, FPS) from a release build', async () => {
    vi.stubEnv('DEV', false)
    const main = await openLab()
    // The readout list is in the DOM for the developer, but hidden for everyone else (and for assistive tech).
    const readout = main.querySelector('dl') as HTMLElement
    expect(readout.closest('.\\[\\&_dl\\]\\:hidden')).not.toBeNull()
    expect(screen.getByRole('link', { name: 'Back to You' })).toBeVisible()
  })

  it('keeps them for the developer', async () => {
    vi.stubEnv('DEV', true)
    const main = await openLab()
    expect(main.querySelector('dl')!.closest('.\\[\\&_dl\\]\\:hidden')).toBeNull()
  })
})
