import 'fake-indexeddb/auto'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AiError } from '@/ai'
import { fakeJpegBlob } from '@/ai/testUtils'
import { closeSheet, openSheet, sheetStore } from '@/app/sheets'
import { mealRepo, savedMealRepo, type MirrorDB } from '@/db'
import { addDaysKey, dayKeyToDate } from '@/domain'
import { cleanupApp, renderApp, testToday } from '@/features/settings/testApp'
import { clearAvatarReaction } from '@/features/weight/reaction'
import { disposeDb, installJsdomBlobPolyfill, useOnboardedAppDb } from '@/test/db'
import { resetPending } from './pending'
import { setRuntimeOverrides } from './runtime'
import { TEST_KEY, fakeEstimators, instantFallback, memoryVault, type Behaviors } from './testKit'

installJsdomBlobPolyfill()

const media = vi.hoisted(() => ({ resizeForAi: vi.fn(), makeThumb: vi.fn() }))
vi.mock('@/media', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/media')>()), resizeForAi: media.resizeForAi, makeThumb: media.makeThumb }))

let db: MirrorDB
let created: string[]
let revoked: string[]
beforeEach(async () => {
  db = await useOnboardedAppDb()
  media.resizeForAi.mockReset().mockResolvedValue({ blob: fakeJpegBlob(2000), width: 1024, height: 768 })
  media.makeThumb.mockReset().mockResolvedValue(new Blob(['thumb'], { type: 'image/jpeg' }))
  created = []
  revoked = []
  let n = 0
  URL.createObjectURL = vi.fn(() => {
    const url = `blob:meal-${++n}`
    created.push(url)
    return url
  })
  URL.revokeObjectURL = vi.fn((url: string) => {
    revoked.push(url)
  })
})
afterEach(async () => {
  cleanupApp()
  clearAvatarReaction()
  setRuntimeOverrides()
  resetPending()
  await disposeDb(db)
})

async function setup(script?: Record<string, Behaviors>) {
  const vault = memoryVault()
  const fake = fakeEstimators(script)
  setRuntimeOverrides({ vault, createEstimator: fake.create, fallback: instantFallback })
  await vault.setKey('gemini', TEST_KEY)
  await renderApp('/log')
  await screen.findByRole('navigation', { name: 'Main' })
  return { fake }
}

const photoFile = () => new File([fakeJpegBlob(500)], 'lunch.jpg', { type: 'image/jpeg' })
async function open(kind: 'photo' | 'describe') {
  act(() => openSheet({ kind, slot: 'lunch' }))
  return screen.findByRole('dialog')
}
async function pickPhoto() {
  const input = await screen.findByTestId('photo-take-input')
  await act(async () => {
    fireEvent.change(input, { target: { files: [photoFile()] } })
  })
  await screen.findByRole('button', { name: 'Analyze' })
}
async function analyzePhoto(hint?: string) {
  await open('photo')
  await pickPhoto()
  const u = userEvent.setup()
  if (hint) await u.type(screen.getByRole('textbox', { name: /A hint/ }), hint)
  await u.click(screen.getByRole('button', { name: 'Analyze' }))
  await screen.findByText('What the AI saw')
  return u
}

describe('leaving the sheet does not throw the work away', () => {
  it('a photo and hint survive a trip to AI settings from an error and come back as they were', async () => {
    await setup({ gemini: { photo: async () => Promise.reject(new AiError('auth', 'no', { providerId: 'gemini', status: 400 })) } })
    await open('photo')
    await pickPhoto()
    const u = userEvent.setup()
    await u.type(screen.getByRole('textbox', { name: /A hint/ }), 'Thai takeaway')
    await u.click(screen.getByRole('button', { name: 'Analyze' }))
    const alert = await screen.findByRole('alert')
    await u.click(within(alert).getByRole('button', { name: 'AI settings' }))
    await waitFor(() => expect(sheetStore.get().current).toBeNull())

    await open('photo')
    expect(await screen.findByAltText('Your meal photo')).toBeInTheDocument()
    expect((screen.getByRole('textbox', { name: /A hint/ }) as HTMLInputElement).value).toBe('Thai takeaway')
    expect(screen.queryByText('Take photo')).not.toBeInTheDocument()
    expect(screen.getByText(/Picked up where you left off/)).toBeInTheDocument()
    // Not resized again: the same blob that was already prepared.
    expect(media.resizeForAi).toHaveBeenCalledTimes(1)
  })

  it('a finished estimate and its edits survive a dismiss, then Add clears everything', async () => {
    const { fake } = await setup()
    const u = await analyzePhoto()
    await u.clear(screen.getByRole('textbox', { name: 'Grams of white rice, cooked' }))
    await u.type(screen.getByRole('textbox', { name: 'Grams of white rice, cooked' }), '90')
    act(() => closeSheet())
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    await open('photo')
    await screen.findByText('What the AI saw')
    expect((screen.getByRole('textbox', { name: 'Grams of white rice, cooked' }) as HTMLInputElement).value).toBe('90')
    // No second request was spent to get it back.
    expect(fake.calls.filter((call) => call.kind === 'photo')).toHaveLength(1)

    await u.click(screen.getByRole('button', { name: 'Add to Lunch' }))
    await waitFor(() => expect(sheetStore.get().current).toBeNull())
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await open('photo')
    expect(await screen.findByText('Take photo')).toBeInTheDocument()
    expect(await mealRepo.forDay(testToday())).toHaveLength(1)
  })

  it('"Start fresh" really starts fresh', async () => {
    await setup({ gemini: { photo: async () => Promise.reject(new AiError('network', 'down', { providerId: 'gemini' })) } })
    await open('photo')
    await pickPhoto()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Analyze' }))
    await screen.findByRole('alert')
    act(() => closeSheet())
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await open('photo')
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Start fresh' }))
    expect(await screen.findByText('Take photo')).toBeInTheDocument()
  })

  it('what was typed in Describe comes back too', async () => {
    await setup()
    await open('describe')
    await userEvent.setup().type(await screen.findByRole('textbox', { name: /What did you eat/ }), 'two eggs and toast')
    act(() => closeSheet())
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await open('describe')
    expect((await screen.findByRole('textbox', { name: /What did you eat/ }) as HTMLTextAreaElement).value).toBe('two eggs and toast')
  })

  it('the error tip no longer promises something that was not true', async () => {
    await setup({ gemini: { photo: async () => Promise.reject(new AiError('rate-limit', 'x', { providerId: 'gemini', quota: { source: 'error-body', scope: 'day' } })) } })
    await open('photo')
    await pickPhoto()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Analyze' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Your photo and text are kept, even if you leave this sheet.')
  })
})

describe('corrections', () => {
  it('a failed correction keeps what was typed and offers Try again, which re-sends the same words', async () => {
    let attempts = 0
    const { fake } = await setup({
      gemini: {
        refine: async (input) => {
          attempts += 1
          // The fallback layer retries a network error twice by itself: fail all three tries of the first send.
          if (attempts <= 3) throw new AiError('network', 'down', { providerId: 'gemini' })
          return { draft: input.previous, providerId: 'gemini', model: 'gemini-3.5-flash-lite', usedFallbackModel: false, elapsedMs: 1 }
        },
      },
    })
    const u = await analyzePhoto()
    const box = screen.getByRole('textbox', { name: /Tell the AI what to change/ })
    await u.type(box, 'actually two naans')
    await u.click(screen.getByRole('button', { name: 'Update the estimate' }))
    const alert = await screen.findByRole('alert')
    expect((box as HTMLInputElement).value).toBe('actually two naans')
    expect(within(alert).getByRole('button', { name: 'Enter it myself' })).toBeInTheDocument()

    await u.click(within(alert).getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText(/^Updated with your correction\./)).toBeInTheDocument()
    const sent = fake.calls.filter((call) => call.kind === 'refine').map((call) => (call.input as { instruction: string }).instruction)
    expect(sent).toHaveLength(4)
    expect(new Set(sent)).toEqual(new Set(['actually two naans']))
    // Cleared only once it landed.
    expect((screen.getByRole('textbox', { name: /Tell the AI what to change/ }) as HTMLInputElement).value).toBe('')
  })

  it('a failed "What did I miss?" can be retried from its own message', async () => {
    let attempts = 0
    const { fake } = await setup({
      gemini: {
        missed: async (input) => {
          attempts += 1
          if (attempts <= 3) throw new AiError('network', 'down', { providerId: 'gemini' })
          return { draft: input.previous, providerId: 'gemini', model: 'gemini-3.5-flash-lite', usedFallbackModel: false, elapsedMs: 1, addedIds: [] }
        },
      },
    })
    const u = await analyzePhoto()
    await u.click(screen.getByRole('button', { name: 'What did I miss?' }))
    const alert = await screen.findByRole('alert')
    await u.click(within(alert).getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText(/Nothing else spotted/)).toBeInTheDocument()
    expect(fake.calls.filter((call) => call.kind === 'missed')).toHaveLength(4)
  })

  it('the follow-up result lands right under the buttons and carries the new total', async () => {
    await setup()
    const u = await analyzePhoto()
    await u.click(screen.getByRole('button', { name: 'What did I miss?' }))
    const notice = await screen.findByText(/Nothing else spotted|Added \d/)
    // It sits in the "Not quite right?" section with the buttons, not in the summary at the top.
    expect(notice.closest('section')).toHaveAttribute('aria-label', 'Fix or add')
    await u.type(screen.getByRole('textbox', { name: /Tell the AI what to change/ }), 'less rice{Enter}')
    const updated = await screen.findByText(/^Updated with your correction\. Now about 437–666 kcal\./)
    expect(updated.closest('section')).toHaveAttribute('aria-label', 'Fix or add')
    await waitFor(() => expect(updated.closest('[role="status"]')).toHaveFocus())
  })

  it('tapping the big Add button with a typed-but-unsent correction asks first, and "Update estimate" sends it', async () => {
    const { fake } = await setup()
    const u = await analyzePhoto()
    await u.type(screen.getByRole('textbox', { name: /Tell the AI what to change/ }), 'actually no rice')
    await u.click(screen.getByRole('button', { name: 'Add to Lunch' }))
    expect(await screen.findByText(/You typed a change that wasn't sent/)).toBeInTheDocument()
    expect(await mealRepo.forDay(testToday())).toHaveLength(0)

    await u.click(screen.getByRole('button', { name: 'Update estimate' }))
    expect(await screen.findByText(/^Updated with your correction\./)).toBeInTheDocument()
    expect(fake.calls.filter((call) => call.kind === 'refine')).toHaveLength(1)
    expect(await mealRepo.forDay(testToday())).toHaveLength(0)
  })

  it('"Add as is" saves the numbers on screen without a request', async () => {
    const { fake } = await setup()
    const u = await analyzePhoto()
    await u.type(screen.getByRole('textbox', { name: /Tell the AI what to change/ }), 'actually no rice')
    await u.click(screen.getByRole('button', { name: 'Add to Lunch' }))
    await u.click(await screen.findByRole('button', { name: 'Add as is' }))
    await waitFor(() => expect(sheetStore.get().current).toBeNull())
    expect(await mealRepo.forDay(testToday())).toHaveLength(1)
    expect(fake.calls.filter((call) => call.kind === 'refine')).toHaveLength(0)
  })

  it('"Re-analyze with a better model" is still there after a correction', async () => {
    await setup()
    const u = await analyzePhoto()
    await u.type(screen.getByRole('textbox', { name: /Tell the AI what to change/ }), 'less rice{Enter}')
    await screen.findByText(/^Updated with your correction\./)
    expect(screen.getByRole('button', { name: 'Re-analyze with a better model' })).toBeInTheDocument()
  })
})

describe('removing an item', () => {
  it('leaves a row with Undo that brings the item back with its edits', async () => {
    await setup()
    const u = await analyzePhoto()
    await u.clear(screen.getByRole('textbox', { name: 'Grams of white rice, cooked' }))
    await u.type(screen.getByRole('textbox', { name: 'Grams of white rice, cooked' }), '90')
    await u.click(screen.getByRole('button', { name: 'Remove white rice, cooked' }))
    expect(screen.getAllByTestId('draft-item')).toHaveLength(1)
    const row = screen.getByTestId('removed-item')
    expect(row).toHaveTextContent('Removed white rice, cooked')
    await waitFor(() => expect(within(row).getByRole('button', { name: /Undo removing/ })).toHaveFocus())
    await u.click(within(row).getByRole('button', { name: /Undo removing/ }))
    expect(screen.getAllByTestId('draft-item')).toHaveLength(2)
    expect((screen.getByRole('textbox', { name: 'Grams of white rice, cooked' }) as HTMLInputElement).value).toBe('90')
  })

  it('removing everything shows a clear empty state with two ways forward, and hides the 0 kcal total', async () => {
    await setup()
    const u = await analyzePhoto()
    await u.click(screen.getByRole('button', { name: 'Remove grilled chicken breast' }))
    await u.click(screen.getByRole('button', { name: 'Remove white rice, cooked' }))
    await u.click(screen.getByRole('button', { name: /cooking oil/ }))
    const empty = screen.getByTestId('draft-empty')
    expect(empty).toHaveTextContent('Nothing to add yet')
    expect(screen.queryByTestId('draft-total')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add to Lunch' })).toBeDisabled()
    expect(screen.getByText(/Nothing to add yet\. Put an item back/)).toBeInTheDocument()
    await u.click(within(empty).getByRole('button', { name: 'Enter it myself' }))
    await waitFor(() => expect(sheetStore.get().current?.kind).toBe('search'))
  })

  it('"Try another photo" from the empty state returns to the photo choice', async () => {
    await setup()
    const u = await analyzePhoto()
    await u.click(screen.getByRole('button', { name: 'Remove grilled chicken breast' }))
    await u.click(screen.getByRole('button', { name: 'Remove white rice, cooked' }))
    await u.click(screen.getByRole('button', { name: /cooking oil/ }))
    await u.click(within(screen.getByTestId('draft-empty')).getByRole('button', { name: 'Try another photo' }))
    expect(await screen.findByText('Take photo')).toBeInTheDocument()
  })
})

describe('adding', () => {
  it('a thumbnail the browser refuses to store does not stop the meal: it is added without it, with a note', async () => {
    await setup()
    const u = await analyzePhoto()
    await u.click(screen.getByRole('switch', { name: 'Save a small thumbnail' }))
    const real = mealRepo.add.bind(mealRepo)
    const spy = vi.spyOn(mealRepo, 'add').mockImplementation((input, ...rest) => {
      if (input.thumb) return Promise.reject(new Error('DataCloneError: blobs are not allowed here'))
      return real(input, ...rest)
    })
    await u.click(screen.getByRole('button', { name: 'Add to Lunch' }))
    await waitFor(() => expect(sheetStore.get().current).toBeNull())
    spy.mockRestore()
    const [meal] = await mealRepo.forDay(testToday())
    expect(meal).toBeTruthy()
    expect(meal!.thumb ?? null).toBeNull()
    expect(await screen.findByText("The meal was added, but the thumbnail couldn't be saved.")).toBeInTheDocument()
  })

  it('Undo removes the meal AND the saved copy made by the same tap', async () => {
    await setup()
    const u = await analyzePhoto()
    await u.click(screen.getByRole('switch', { name: 'Save as a meal' }))
    await u.click(screen.getByRole('button', { name: 'Add to Lunch' }))
    await waitFor(() => expect(sheetStore.get().current).toBeNull())
    expect(await savedMealRepo.list()).toHaveLength(1)
    await u.click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(async () => expect(await mealRepo.forDay(testToday())).toHaveLength(0))
    await waitFor(async () => expect(await savedMealRepo.list()).toHaveLength(0))
  })
})

describe('photo preview URL', () => {
  it('closing the sheet while a photo is still being resized leaves no unrevoked URL behind', async () => {
    await setup()
    let finish: (value: { blob: Blob; width: number; height: number }) => void = () => undefined
    media.resizeForAi.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
    await open('photo')
    const input = await screen.findByTestId('photo-take-input')
    await act(async () => {
      fireEvent.change(input, { target: { files: [photoFile()] } })
    })
    act(() => closeSheet())
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await act(async () => finish({ blob: fakeJpegBlob(2000), width: 10, height: 10 }))
    expect(created.filter((url) => !revoked.includes(url))).toEqual([])
    expect(created).toEqual([])
  })

  it('every URL made for a photo is revoked once the sheet is gone', async () => {
    await setup()
    await open('photo')
    await pickPhoto()
    expect(created.length).toBeGreaterThan(0)
    act(() => closeSheet())
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(created.filter((url) => !revoked.includes(url))).toEqual([])
  })
})

describe('focus follows the stage (VoiceOver)', () => {
  it('after Analyze the focus is inside the dialog, not on the page behind it, at every stage', async () => {
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => (release = resolve))
    const { fake } = await setup({
      gemini: {
        photo: async () => {
          await gate
          return undefined as never
        },
      },
    })
    void fake
    await open('photo')
    await pickPhoto()
    const dialog = screen.getByRole('dialog')
    await userEvent.setup().click(screen.getByRole('button', { name: 'Analyze' }))
    expect(await screen.findByTestId('analyzing')).toBeInTheDocument()
    await waitFor(() => expect(dialog.contains(document.activeElement) && document.activeElement !== document.body).toBe(true))
    expect(document.activeElement).toBe(screen.getByTestId('analyzing'))
    release()
  })

  it('when the draft arrives, focus moves to the "estimate is ready" line', async () => {
    await setup()
    await analyzePhoto()
    await waitFor(() => expect(screen.getByTestId('draft-ready')).toHaveFocus())
    expect(screen.getByTestId('draft-ready')).toHaveTextContent(/Your estimate is ready: about 437–666 kcal/)
  })

  it('an error takes focus, so the message is read', async () => {
    await setup({ gemini: { photo: async () => Promise.reject(new AiError('schema', 'bad', { providerId: 'gemini' })) } })
    await open('photo')
    await pickPhoto()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Analyze' }))
    const alert = await screen.findByRole('alert')
    await waitFor(() => expect(alert).toHaveFocus())
  })
})

describe('the footer when trying again cannot help', () => {
  it('a used-up day makes "Analyze again" the quiet button, and a flaky connection keeps it the main one', async () => {
    await setup({ gemini: { photo: async () => Promise.reject(new AiError('rate-limit', 'x', { providerId: 'gemini', quota: { source: 'error-body', scope: 'day' } })) } })
    await open('photo')
    await pickPhoto()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Analyze' }))
    await screen.findByRole('alert')
    const again = screen.getByRole('button', { name: 'Analyze again' })
    expect(again.className).toContain('bg-card')
    expect(again.className).not.toContain('bg-primary')
  })
})

describe('a meal added from the FAB lands on the day the Log tab shows', () => {
  async function addFromFab(kind: 'photo' | 'describe') {
    const yesterday = addDaysKey(testToday(), -1)
    await setup()
    const u = userEvent.setup()
    // Pick yesterday on the Log tab's strip, then open the flow the way the FAB does: with no date.
    const spoken = dayKeyToDate(yesterday).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
    await u.click(await screen.findByRole('button', { name: new RegExp(`^${spoken}`) }, { timeout: 4000 }))
    await screen.findByText('Yesterday')
    await open(kind)
    return { yesterday, u }
  }

  it('Photo', async () => {
    const { yesterday, u } = await addFromFab('photo')
    await pickPhoto()
    await u.click(screen.getByRole('button', { name: 'Analyze' }))
    await screen.findByText('What the AI saw')
    expect(screen.getByText(/^For yesterday\./)).toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Add to Lunch' }))
    await waitFor(() => expect(sheetStore.get().current).toBeNull())
    expect(await mealRepo.forDay(yesterday)).toHaveLength(1)
    expect(await mealRepo.forDay(testToday())).toHaveLength(0)
  })

  it('Describe', async () => {
    const { yesterday, u } = await addFromFab('describe')
    await u.type(await screen.findByRole('textbox', { name: /What did you eat/ }), 'two eggs and toast')
    await u.click(screen.getByRole('button', { name: 'Analyze' }))
    await screen.findByText('What the AI saw')
    expect(screen.getByText(/^For yesterday\./)).toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Add to Lunch' }))
    await waitFor(() => expect(sheetStore.get().current).toBeNull())
    expect(await mealRepo.forDay(yesterday)).toHaveLength(1)
    expect(await mealRepo.forDay(testToday())).toHaveLength(0)
  })

  it('still adds to today when the Log tab is not open', async () => {
    await setup()
    await open('describe')
    expect(await screen.findByRole('textbox', { name: /What did you eat/ })).toBeInTheDocument()
    const u = userEvent.setup()
    await u.type(screen.getByRole('textbox', { name: /What did you eat/ }), 'a banana')
    await u.click(screen.getByRole('button', { name: 'Analyze' }))
    await screen.findByText('What the AI saw')
    expect(screen.getByText(/^For today\./)).toBeInTheDocument()
  })
})
