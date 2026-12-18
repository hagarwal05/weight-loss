import 'fake-indexeddb/auto'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Drawer, DrawerContent } from '@/components/ui/drawer'
import { closeSheet, openSheet, sheetStore } from '@/app/sheets'
import { DEFAULT_AVATAR_LOOK, DEFAULT_AVATAR_SETTINGS } from '@/avatar'
import { BODY_TEMPLATES } from '@/avatar/body/templates'
import { avatarRepo, weightRepo, type MirrorDB } from '@/db'
import { addDaysKey, toDayKey } from '@/domain'
import { disposeDb, useOnboardedAppDb } from '@/test/db'
import { AvatarEditorSheet, BODY_BASE_LABELS, CHEST_LABELS } from './AvatarEditorSheet'

let db: MirrorDB
beforeEach(async () => {
  closeSheet()
  db = await useOnboardedAppDb()
})
afterEach(async () => {
  closeSheet()
  await disposeDb(db)
})

async function renderEditor(tab?: 'look' | 'body') {
  openSheet({ kind: 'avatar-editor', tab })
  const container = document.body.appendChild(Object.assign(document.createElement('div'), { id: 'root' }))
  render(
    <Drawer open>
      <DrawerContent>
        <AvatarEditorSheet tab={tab} />
      </DrawerContent>
    </Drawer>,
    { container },
  )
  await screen.findByRole('heading', { name: 'Edit avatar' })
  // Done is disabled until the stored look has loaded.
  await waitFor(() => expect(screen.getByRole('button', { name: 'Done' })).toBeEnabled())
}

const pressed = (name: string | RegExp) => screen.getByRole('button', { name })
const openBody = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByRole('tab', { name: 'Body' }))
  await screen.findByRole('group', { name: 'Where you carry weight' })
}

describe('AvatarEditorSheet', () => {
  it('shows a live preview and a row for every category, with the stored look selected', async () => {
    await avatarRepo.patch({ look: { skinTone: 'tan', hat: 'beanie' } })
    await renderEditor()
    expect(screen.getByRole('img', { name: 'Preview of your avatar' })).toBeInTheDocument()
    const labels = screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.firstChild?.textContent)
    expect(labels).toEqual(['Skin', 'Hair', 'Hair colour', 'Facial hair', 'Glasses', 'Hat', 'Outfit colour', 'Background'])
    expect(screen.getByRole('tab', { name: 'Look', selected: true })).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Where you carry weight' })).toBeNull()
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
    await openBody(userEvent.setup())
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
    await user.click(pressed('Lavender background'))
    expect(pressed('Rose skin')).toHaveAttribute('aria-pressed', 'true')
    await openBody(user)
    await user.click(pressed('Carries weight around the hips'))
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

describe('the Body tab', () => {
  const previewSvg = () => screen.getByRole('img', { name: 'Preview of your avatar' })
  const viewBoxHeight = () => Number(previewSvg().getAttribute('viewBox')?.split(' ')[3])
  const slider = (name: string) => screen.getByRole('slider', { name })

  it('opens on the Look tab by default and on the Body tab when asked', async () => {
    await renderEditor()
    expect(screen.getByRole('tab', { name: 'Look', selected: true })).toBeInTheDocument()
    expect(screen.queryByRole('slider', { name: 'Height' })).toBeNull()
  })

  it('opens on the Body tab for tab: "body"', async () => {
    await renderEditor('body')
    expect(screen.getByRole('tab', { name: 'Body', selected: true })).toBeInTheDocument()
    expect(await screen.findByRole('slider', { name: 'Height' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Tan skin' })).toBeNull()
  })

  it('lays out the body controls top to bottom, with the plain-words copy', async () => {
    await renderEditor('body')
    const root = (await screen.findByRole('group', { name: 'Where you carry weight' })).closest('[role="tabpanel"]') as HTMLElement
    const text = root.textContent ?? ''
    const order = ['Where you carry weight', 'Chest', 'Height', 'Shoulders', 'Hips', 'Build at your weight', 'Reset body']
    const positions = order.map((label) => text.indexOf(label))
    expect(positions.every((p) => p >= 0)).toBe(true)
    expect([...positions].sort((a, b) => a - b)).toEqual(positions)
    expect(screen.getByRole('button', { name: 'No bust' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Bust' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByRole('button', { name: 'Flat' })).toBeNull()
    expect(screen.getByText(/Does your avatar look heavier or lighter than you\? Nudge this\. It still changes as your weight does, and it never changes your numbers\./)).toBeInTheDocument()
    for (const word of ['Shorter', 'Taller', 'Narrower', 'Broader', 'Wider', 'Slimmer', 'Fuller']) expect(within(root).getAllByText(word).length).toBeGreaterThan(0)
  })

  it('shows the FULL figure on the Body tab (taller viewBox is not cropped) and the head-to-hips crop on Look', async () => {
    await renderEditor()
    const lookWindow = previewSvg().parentElement as HTMLElement
    expect(lookWindow.style.height).toBe('184px')
    await userEvent.setup().click(screen.getByRole('tab', { name: 'Body' }))
    await screen.findByRole('slider', { name: 'Height' })
    const bodyWindow = previewSvg().parentElement as HTMLElement
    expect(bodyWindow.style.height).toBe('')
    expect(previewSvg().style.height).toBe('276px')
  })

  it('moves a slider with the keyboard and the preview follows (draft only: nothing saved yet)', async () => {
    await renderEditor('body')
    const user = userEvent.setup()
    expect(viewBoxHeight()).toBe(2730)
    const height = await screen.findByRole('slider', { name: 'Height' })
    expect(height).toHaveAttribute('aria-valuetext', 'average')
    height.focus()
    await user.keyboard('{ArrowRight}')
    expect(height).toHaveValue('0.05')
    await user.keyboard('{End}')
    expect(height).toHaveValue('1')
    expect(height).toHaveAttribute('aria-valuetext', 'much taller')
    expect(viewBoxHeight()).toBeGreaterThan(2730)
    await user.keyboard('{Home}')
    expect(viewBoxHeight()).toBeLessThan(2730)
    expect((await avatarRepo.get()).look.height).toBe(0)

    const hips = slider('Hips')
    hips.focus()
    await user.keyboard('{PageUp}')
    expect(hips).toHaveAttribute('aria-valuetext', 'a little wider')
    expect(slider('Shoulders')).toHaveAttribute('aria-valuetext', 'average')
  })

  it('Done persists every body field, and the editor reads them back', async () => {
    await renderEditor('body')
    const user = userEvent.setup()
    await user.click(pressed('Bust'))
    await user.click(pressed('Carries weight around the hips'))
    for (const [name, key, count] of [['Height', '{ArrowRight}', 4], ['Shoulders', '{ArrowLeft}', 2], ['Hips', '{PageUp}', 1], ['Build at your weight', '{ArrowRight}', 3]] as const) {
      slider(name).focus()
      for (let i = 0; i < count; i++) await user.keyboard(key)
    }
    await user.click(screen.getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(sheetStore.get().current).toBeNull())
    const saved = await avatarRepo.get()
    expect(saved.look).toMatchObject({ chest: 'bust', bodyBase: 'hip-forward', height: 0.2, shoulders: -0.1, hips: 0.25, build: 1.5 })
  })

  it('Cancel discards the body edits', async () => {
    await avatarRepo.patch({ look: { height: 0.5 } })
    await renderEditor('body')
    const user = userEvent.setup()
    const height = await screen.findByRole('slider', { name: 'Height' })
    expect(height).toHaveValue('0.5')
    height.focus()
    await user.keyboard('{End}')
    await user.click(pressed('Bust'))
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    const after = await avatarRepo.get()
    expect(after.look).toMatchObject({ height: 0.5, chest: 'flat' })
  })

  it('Reset body puts the body fields back to defaults and leaves the look alone', async () => {
    await avatarRepo.patch({ look: { height: -0.5, hips: 1, build: -2, chest: 'bust', skinTone: 'tan', bodyBase: 'neutral' } })
    await renderEditor('body')
    const user = userEvent.setup()
    await screen.findByRole('slider', { name: 'Height' })
    await waitFor(() => expect(slider('Height')).toHaveValue('-0.5'))
    await user.click(screen.getByRole('button', { name: 'Reset body' }))
    expect(slider('Height')).toHaveValue('0')
    expect(slider('Hips')).toHaveValue('0')
    expect(screen.getByRole('button', { name: 'No bust' })).toHaveAttribute('aria-pressed', 'true')
    expect(pressed('Carries weight around the middle')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Reset body' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(sheetStore.get().current).toBeNull())
    expect((await avatarRepo.get()).look).toEqual({ ...DEFAULT_AVATAR_LOOK, skinTone: 'tan' })
  })

  it('marks the average with a tick, and gives the thumb a 44 px hit area', async () => {
    await renderEditor('body')
    const thumb = (await screen.findByRole('slider', { name: 'Shoulders' })).closest('[data-index]') as HTMLElement
    expect(thumb.className).toContain('size-7')
    expect(thumb.className).toContain('after:-inset-2')
    const control = thumb.parentElement as HTMLElement
    expect(control.className).toContain('h-11')
  })

  describe('in the low range', () => {
    const settle = async () => act(async () => {})
    const NOTE = 'Paused while your trend is in the low range.'
    const lowRangeWeights = async () => {
      const today = toDayKey(new Date(), { cutoffHour: 3 })
      // 54 kg at 175 cm is BMI 17.6.
      for (let i = 0; i < 8; i++) await weightRepo.upsert({ date: addDaysKey(today, -7 + i), kg: 54, note: null })
    }

    it('keeps every slider enabled in the normal range, with no pause note', async () => {
      await weightRepo.upsert({ date: toDayKey(new Date(), { cutoffHour: 3 }), kg: 70, note: null })
      await renderEditor('body')
      await settle()
      for (const name of ['Height', 'Shoulders', 'Hips', 'Build at your weight']) expect(await screen.findByRole('slider', { name })).toBeEnabled()
      expect(screen.queryByText(NOTE, { exact: false })).toBeNull()
    })

    it('pauses Shoulders, Hips and Build (not Height) with one plain note, and shows what is stored', async () => {
      await avatarRepo.patch({ look: { build: 3, hips: 0.4, shoulders: -0.5, height: 0.3 } })
      await lowRangeWeights()
      await renderEditor('body')
      const build = await screen.findByRole('slider', { name: 'Build at your weight' })
      await waitFor(() => expect(build).toBeDisabled())
      expect(screen.getByRole('slider', { name: 'Hips' })).toBeDisabled()
      expect(screen.getByRole('slider', { name: 'Shoulders' })).toBeDisabled()
      expect(screen.getByRole('slider', { name: 'Height' })).toBeEnabled()
      expect(screen.getAllByText(NOTE, { exact: false })).toHaveLength(1)
      expect(screen.getByText(/come back once it is out of that range/)).toBeInTheDocument()
      // The stored values are shown, not a misleading 0, and each paused slider reads the note out.
      expect(build).toHaveValue('3')
      expect(screen.getByRole('slider', { name: 'Hips' })).toHaveValue('0.4')
      expect(screen.getByRole('slider', { name: 'Shoulders' })).toHaveAttribute('aria-describedby', expect.stringMatching(/\S/))
      expect(build).toHaveAccessibleDescription(expect.stringContaining('Paused while your trend is in the low range.'))
      await userEvent.setup().click(screen.getByRole('button', { name: 'Done' }))
      await waitFor(() => expect(sheetStore.get().current).toBeNull())
      expect((await avatarRepo.get()).look).toMatchObject({ build: 3, hips: 0.4, shoulders: -0.5, height: 0.3 })
    })

    it('draws the figure without the paused tweaks, the same flag that shows the prompt', async () => {
      // Ids differ per instance (useId), so compare the geometry: every path's `d`.
      const geometry = () => [...screen.getByRole('img', { name: 'Preview of your avatar' }).querySelectorAll('[data-part="torso"] path, [data-part="lower-body"] path')].map((el) => el.getAttribute('d')).join('|')
      await avatarRepo.patch({ look: { shoulders: 1, hips: 1, build: 5 } })
      await lowRangeWeights()
      await renderEditor('body')
      await waitFor(() => expect(screen.getByRole('slider', { name: 'Hips' })).toBeDisabled())
      const low = geometry()
      expect(low.length).toBeGreaterThan(1000)
      cleanup()
      closeSheet()
      await avatarRepo.patch({ look: { shoulders: 0, hips: 0, build: 0 } })
      await renderEditor('body')
      await waitFor(() => expect(screen.getByRole('slider', { name: 'Hips' })).toHaveValue('0'))
      expect(geometry()).toBe(low)
    })

    it('Reset body is still available: it clears the stored values too', async () => {
      await avatarRepo.patch({ look: { build: 3 } })
      await lowRangeWeights()
      await renderEditor('body')
      await waitFor(() => expect(screen.getByRole('slider', { name: 'Build at your weight' })).toBeDisabled())
      const reset = screen.getByRole('button', { name: 'Reset body' })
      expect(reset).toBeEnabled()
      await userEvent.setup().click(reset)
      expect(screen.getByRole('slider', { name: 'Build at your weight' })).toHaveValue('0')
      expect(reset).toBeDisabled()
    })
  })

  it('names the neutral chest drawings without a judgement on the body', async () => {
    await renderEditor('body')
    expect(CHEST_LABELS).toEqual({ flat: 'No bust', bust: 'Bust' })
    expect(screen.getByText('Chest', { selector: 'h3 *, h3' })).toBeInTheDocument()
  })

  it('makes the "look alike" note follow the registry instead of a hard-coded state', async () => {
    await renderEditor('body')
    const note = screen.queryByText(/More body shapes are on the way/)
    expect(note === null).toBe(Boolean(BODY_TEMPLATES['hip-forward']))
  })
})

// Silence "act" noise from the live query settling after the last assertion.
afterEach(async () => {
  await act(async () => {})
})
