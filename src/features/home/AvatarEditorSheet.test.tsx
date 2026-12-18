import 'fake-indexeddb/auto'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Drawer, DrawerContent } from '@/components/ui/drawer'
import { closeSheet, openSheet, sheetStore } from '@/app/sheets'
import { DEFAULT_AVATAR_LOOK, DEFAULT_AVATAR_SETTINGS } from '@/avatar'
import { avatarRepo, type MirrorDB } from '@/db'
import { disposeDb, useOnboardedAppDb } from '@/test/db'
import { AvatarEditorSheet, BODY_BASE_LABELS } from './AvatarEditorSheet'

let db: MirrorDB
beforeEach(async () => {
  closeSheet()
  db = await useOnboardedAppDb()
})
afterEach(async () => {
  closeSheet()
  await disposeDb(db)
})

async function renderEditor() {
  openSheet({ kind: 'avatar-editor' })
  const container = document.body.appendChild(Object.assign(document.createElement('div'), { id: 'root' }))
  render(
    <Drawer open>
      <DrawerContent>
        <AvatarEditorSheet />
      </DrawerContent>
    </Drawer>,
    { container },
  )
  await screen.findByRole('heading', { name: 'Edit avatar' })
  // Done is disabled until the stored look has loaded.
  await waitFor(() => expect(screen.getByRole('button', { name: 'Done' })).toBeEnabled())
}

const pressed = (name: string | RegExp) => screen.getByRole('button', { name })

describe('AvatarEditorSheet', () => {
  it('shows a live preview and a row for every category, with the stored look selected', async () => {
    await avatarRepo.patch({ look: { skinTone: 'tan', hat: 'beanie' } })
    await renderEditor()
    expect(screen.getByRole('img', { name: 'Preview of your avatar' })).toBeInTheDocument()
    const labels = screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.firstChild?.textContent)
    expect(labels).toEqual(['Skin', 'Hair', 'Hair colour', 'Facial hair', 'Glasses', 'Hat', 'Outfit colour', 'Background'])
    expect(screen.getByRole('group', { name: 'Body base' })).toBeInTheDocument()
    expect(pressed('Tan skin')).toHaveAttribute('aria-pressed', 'true')
    expect(pressed('Honey skin')).toHaveAttribute('aria-pressed', 'false')
    expect(pressed('Beanie')).toHaveAttribute('aria-pressed', 'true')
  })

  it('names every swatch so colour is never the only cue', async () => {
    await renderEditor()
    expect(screen.getByRole('button', { name: 'Teal outfit colour' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ginger hair colour' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Mint background' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Time of day background' })).toBeInTheDocument()
  })

  it('labels the body bases in plain words', async () => {
    await renderEditor()
    for (const label of Object.values(BODY_BASE_LABELS)) expect(pressed(label)).toBeInTheDocument()
    expect(BODY_BASE_LABELS['belly-forward']).toBe('Carries weight around the middle')
    expect(BODY_BASE_LABELS['hip-forward']).toBe('Carries weight around the hips')
    expect(BODY_BASE_LABELS.neutral).toBe('In between')
  })

  it('Done saves exactly the picked options and closes the sheet', async () => {
    await renderEditor()
    const user = userEvent.setup()
    await user.click(pressed('Rose skin'))
    await user.click(pressed('Bob'))
    await user.click(pressed('Sunglasses'))
    await user.click(pressed('Plum outfit colour'))
    await user.click(pressed('Carries weight around the hips'))
    await user.click(pressed('Lavender background'))
    expect(pressed('Rose skin')).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(sheetStore.get().current).toBeNull())
    const saved = await avatarRepo.get()
    expect(saved.look).toEqual({
      ...DEFAULT_AVATAR_LOOK,
      skinTone: 'rose', hairStyle: 'bob', accessory: 'shades', clothingColor: 'plum', bodyBase: 'hip-forward', background: 'lavender',
    })
    // Behaviour settings are untouched by the look editor.
    expect(saved.settings).toEqual(DEFAULT_AVATAR_SETTINGS)
  })

  it('Cancel discards every change', async () => {
    await avatarRepo.patch({ look: { hairStyle: 'afro' } })
    await renderEditor()
    const user = userEvent.setup()
    await user.click(pressed('Bald'))
    await user.click(pressed('Navy outfit colour'))
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(sheetStore.get().current).toBeNull()
    const after = await avatarRepo.get()
    expect(after.look.hairStyle).toBe('afro')
    expect(after.look.clothingColor).toBe('teal')
  })

  it('Done without edits leaves the stored look (and its settings) exactly as they were', async () => {
    await avatarRepo.patch({ look: { skinTone: 'dark' }, settings: { expressionMode: 'gentle', bodyChanges: 'subtle' } })
    await renderEditor()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(sheetStore.get().current).toBeNull())
    const after = await avatarRepo.get()
    expect(after.look.skinTone).toBe('dark')
    expect(after.settings.expressionMode).toBe('gentle')
    expect(after.settings.bodyChanges).toBe('subtle')
  })

  it('repairs an unknown stored id in the draft instead of crashing', async () => {
    await db.avatar.put({ userId: 'local', updatedAt: Date.now(), config: { look: { ...DEFAULT_AVATAR_LOOK, hat: 'from-the-future' }, settings: (await avatarRepo.get()).settings } })
    await renderEditor()
    const hats = screen.getAllByRole('heading', { level: 3 }).find((heading) => heading.firstChild?.textContent === 'Hat')!.closest('section') as HTMLElement
    expect(within(hats).getByRole('button', { name: 'None' })).toHaveAttribute('aria-pressed', 'true')
  })
})

// Silence "act" noise from the live query settling after the last assertion.
afterEach(async () => {
  await act(async () => {})
})
