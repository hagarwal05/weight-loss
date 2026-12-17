import 'fake-indexeddb/auto'
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createAppRouter } from '../router'
import { FAB_LABEL } from '../tabs'

async function renderAt(path: string) {
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }))
  await act(async () => {
    await router.load()
  })
  // Render into #root like the real app (src/main.tsx), so the drawer's inert handling applies.
  const container = document.body.appendChild(Object.assign(document.createElement('div'), { id: 'root' }))
  render(<RouterProvider router={router} />, { container })
  await screen.findByRole('navigation', { name: 'Main' })
  return router
}

import { disposeDb, useOnboardedAppDb } from '@/test/db'
import type { MirrorDB } from '@/db'

let testDb: MirrorDB
beforeEach(async () => {
  testDb = await useOnboardedAppDb()
})
afterEach(async () => {
  await disposeDb(testDb)
})

describe('TabBar', () => {
  it('renders four labelled tab links and a FAB with an accessible name', async () => {
    await renderAt('/')
    const nav = screen.getByRole('navigation', { name: 'Main' })
    const links = within(nav).getAllByRole('link')
    expect(links.map((link) => link.textContent?.trim())).toEqual(['Home', 'Log', 'Calendar', 'You'])
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/', '/log', '/calendar', '/you'])
    // The FAB sits in the middle of the bar: Home · Log · (+) · Calendar · You.
    const fab = within(nav).getByRole('button', { name: FAB_LABEL })
    const order = [...nav.querySelectorAll('a, button')].map((el) => el.textContent?.trim() || el.getAttribute('aria-label'))
    expect(order).toEqual(['Home', 'Log', FAB_LABEL, 'Calendar', 'You'])
    expect(fab).toHaveAttribute('aria-expanded', 'false')
  })

  it('marks the active tab with aria-current, not just colour', async () => {
    await renderAt('/calendar')
    const nav = screen.getByRole('navigation', { name: 'Main' })
    const active = within(nav).getByRole('link', { current: 'page' })
    expect(active).toHaveTextContent('Calendar')
    expect(within(nav).getAllByRole('link').filter((link) => link.getAttribute('aria-current') === 'page')).toHaveLength(1)
  })

  it('navigates between tabs', async () => {
    const router = await renderAt('/')
    const user = userEvent.setup()
    const nav = screen.getByRole('navigation', { name: 'Main' })
    await user.click(within(nav).getByRole('link', { name: 'Log' }))
    expect(router.state.location.pathname).toBe('/log')
    expect(await screen.findByRole('heading', { level: 1, name: 'Log' })).toBeInTheDocument()
  })

  it('opens the log sheet from the FAB with the four actions', async () => {
    await renderAt('/')
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: FAB_LABEL }))
    const dialog = await screen.findByRole('dialog')
    for (const label of ['Weigh in', 'Photo', 'Describe', 'Search / Quick add']) {
      expect(within(dialog).getByRole('button', { name: new RegExp(label.replace('/', '\\/')) })).toBeInTheDocument()
    }
    // The app behind the modal sheet can't take focus (the sheet portals outside #root).
    expect(document.getElementById('root')?.inert).toBe(true)
    await user.click(within(dialog).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(document.getElementById('root')?.inert).toBe(false)
  })
})
