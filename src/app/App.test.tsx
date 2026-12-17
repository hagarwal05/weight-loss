import 'fake-indexeddb/auto'
import { createMemoryHistory } from '@tanstack/react-router'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from './App'
import { createAppRouter } from './router'
import { FAB_LABEL } from './tabs'

async function renderApp() {
  const router = createAppRouter(createMemoryHistory({ initialEntries: ['/'] }))
  await act(async () => {
    await router.load()
  })
  // Mount into #root exactly like src/main.tsx, so the drawer's inert handling applies.
  const root = document.body.appendChild(Object.assign(document.createElement('div'), { id: 'root' }))
  render(<App router={router} />, { container: root })
  await screen.findByRole('navigation', { name: 'Main' })
  return root
}

afterEach(() => {
  act(() => {
    toast.dismiss()
  })
  document.getElementById('root')?.remove()
})

import { disposeDb, useOnboardedAppDb } from '@/test/db'
import type { MirrorDB } from '@/db'

let testDb: MirrorDB
beforeEach(async () => {
  testDb = await useOnboardedAppDb()
})
afterEach(async () => {
  await disposeDb(testDb)
})

describe('App toast layer', () => {
  it('renders the toaster outside #root, as a direct child of <body>', async () => {
    const root = await renderApp()
    const region = document.querySelector('section[aria-live]')
    expect(region).not.toBeNull()
    expect(region?.parentElement).toBe(document.body)
    expect(root.contains(region)).toBe(false)
  })

  it('keeps a toast raised while the sheet is open outside the inert app, and its action works', async () => {
    const root = await renderApp()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: FAB_LABEL }))
    const dialog = await screen.findByRole('dialog')
    expect(root.inert).toBe(true)

    const onReload = vi.fn()
    act(() => {
      toast('Update available', { id: 'test-action-toast', duration: Number.POSITIVE_INFINITY, action: { label: 'Reload', onClick: onReload } })
    })
    const item = (await screen.findByText('Update available')).closest('[data-sonner-toast]') as HTMLElement
    expect(item).not.toBeNull()
    expect(root.contains(item)).toBe(false)
    expect(item.closest('[aria-hidden="true"]')).toBeNull()

    await user.click(within(item).getByRole('button', { name: 'Reload' }))
    expect(onReload).toHaveBeenCalledTimes(1)
    // Tapping the toast doesn't dismiss the sheet behind it.
    expect(dialog).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument())
  })
})
