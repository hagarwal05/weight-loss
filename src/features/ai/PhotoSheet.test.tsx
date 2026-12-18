import 'fake-indexeddb/auto'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AiError } from '@/ai'
import { fakeJpegBlob } from '@/ai/testUtils'
import { openSheet, sheetStore } from '@/app/sheets'
import { mealRepo, savedMealRepo, type MirrorDB } from '@/db'
import { cleanupApp, renderApp, testToday } from '@/features/settings/testApp'
import { clearAvatarReaction, getAvatarReaction } from '@/features/weight/reaction'
import { MediaError, HEIC_MESSAGE } from '@/media'
import { disposeDb, installJsdomBlobPolyfill, useOnboardedAppDb } from '@/test/db'
import { resetPending } from './pending'
import { setRuntimeOverrides, updateAiConfig } from './runtime'
import { GROQ_TEST_KEY, TEST_KEY, fakeEstimators, instantFallback, memoryVault, resultFor, sampleDraft, waitForAbort, type Behaviors } from './testKit'

installJsdomBlobPolyfill()

const media = vi.hoisted(() => ({
  resizeForAi: vi.fn(),
  makeThumb: vi.fn(),
}))
vi.mock('@/media', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/media')>()), resizeForAi: media.resizeForAi, makeThumb: media.makeThumb }))

let db: MirrorDB
beforeEach(async () => {
  db = await useOnboardedAppDb()
  media.resizeForAi.mockReset().mockResolvedValue({ blob: fakeJpegBlob(2000), width: 1024, height: 768 })
  media.makeThumb.mockReset().mockResolvedValue(new Blob(['thumb'], { type: 'image/jpeg' }))
  URL.createObjectURL = vi.fn(() => 'blob:meal')
  URL.revokeObjectURL = vi.fn()
})
afterEach(async () => {
  cleanupApp()
  clearAvatarReaction()
  setRuntimeOverrides()
  resetPending()
  await disposeDb(db)
})

async function setup(options: { keys?: ('gemini' | 'groq')[]; script?: Record<string, Behaviors> } = {}) {
  const vault = memoryVault()
  const fake = fakeEstimators(options.script)
  setRuntimeOverrides({ vault, createEstimator: fake.create, fallback: instantFallback })
  for (const id of options.keys ?? ['gemini']) await vault.setKey(id, id === 'gemini' ? TEST_KEY : GROQ_TEST_KEY)
  await renderApp('/you')
  await screen.findByRole('navigation', { name: 'Main' })
  return { fake, vault }
}

const photoFile = () => new File([fakeJpegBlob(500)], 'lunch.jpg', { type: 'image/jpeg' })

async function openPhoto(date?: string, slot?: 'breakfast' | 'lunch' | 'dinner' | 'snack') {
  act(() => openSheet({ kind: 'photo', date, slot }))
  return screen.findByRole('dialog')
}

/** Picks a photo through the real file input, like the camera does. */
async function pickPhoto(via: 'photo-take-input' | 'photo-pick-input' = 'photo-take-input') {
  const input = await screen.findByTestId(via)
  await act(async () => {
    fireEvent.change(input, { target: { files: [photoFile()] } })
  })
  await screen.findByRole('button', { name: 'Analyze' })
}

describe('photo sheet: no key yet', () => {
  it('shows a friendly setup prompt AND the manual alternative, never a dead end', async () => {
    await setup({ keys: [] })
    const dialog = await openPhoto()
    expect(await within(dialog).findByTestId('no-key-prompt')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Set up AI' })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: /Search foods or quick add/ })).toBeInTheDocument()
    // No camera controls to tap into a failure.
    expect(within(dialog).queryByText('Take photo')).not.toBeInTheDocument()
  })

  it('"Set up AI" closes the sheet and heads to the You tab', async () => {
    await setup({ keys: [] })
    const dialog = await openPhoto()
    await userEvent.setup().click(await within(dialog).findByRole('button', { name: 'Set up AI' }))
    await waitFor(() => expect(sheetStore.get().current).toBeNull())
    expect(window.location.hash).toBe('#/you')
  })

  it('the manual button hands over to Search / quick add, keeping the day and meal', async () => {
    await setup({ keys: [] })
    const dialog = await openPhoto('2026-12-10', 'dinner')
    await userEvent.setup().click(await within(dialog).findByRole('button', { name: /Search foods or quick add/ }))
    await waitFor(() => expect(sheetStore.get().current).toEqual({ kind: 'search', date: '2026-12-10', slot: 'dinner' }))
  })

  it('a saved but switched-off key says so instead of "turn on AI"', async () => {
    await setup({ keys: ['groq'] })
    await updateAiConfig((config) => ({ ...config, providers: { ...config.providers, groq: { enabled: false } } }))
    const dialog = await openPhoto()
    expect(await within(dialog).findByText('AI is switched off for now')).toBeInTheDocument()
    expect(within(dialog).getByText(/key saved for Groq/)).toBeInTheDocument()
  })
})

describe('photo sheet: choosing a photo', () => {
  it('offers a camera button (capture) and a library button (no capture)', async () => {
    await setup()
    const dialog = await openPhoto()
    const take = await within(dialog).findByTestId('photo-take-input')
    const pick = within(dialog).getByTestId('photo-pick-input')
    expect(take).toHaveAttribute('capture', 'environment')
    expect(take).toHaveAttribute('accept', 'image/*')
    expect(pick).not.toHaveAttribute('capture')
    expect(within(dialog).getByText('Take photo')).toBeInTheDocument()
    expect(within(dialog).getByText('Choose from library')).toBeInTheDocument()
  })

  it('resizes the photo, shows a preview with an optional hint, and sends the RESIZED blob plus the hint', async () => {
    const { fake } = await setup()
    await openPhoto()
    await pickPhoto()
    expect(media.resizeForAi).toHaveBeenCalledTimes(1)
    expect(screen.getByAltText('Your meal photo')).toBeInTheDocument()

    const u = userEvent.setup()
    await u.type(screen.getByRole('textbox', { name: /A hint/ }), 'Thai takeaway')
    await u.click(screen.getByRole('button', { name: 'Analyze' }))
    await screen.findByText('What the AI saw')

    expect(fake.calls).toHaveLength(1)
    const input = fake.calls[0]!.input as { image: Blob; hint: string }
    expect(input.hint).toBe('Thai takeaway')
    expect(input.image.size).toBe(2000)
  })

  it('a HEIC (or unreadable) photo shows its plain-language message and offers the buttons again', async () => {
    await setup()
    media.resizeForAi.mockRejectedValueOnce(new MediaError('heic', HEIC_MESSAGE))
    await openPhoto()
    const input = await screen.findByTestId('photo-pick-input')
    await act(async () => {
      fireEvent.change(input, { target: { files: [photoFile()] } })
    })
    expect(await screen.findByText(/HEIC format/)).toBeInTheDocument()
    expect(screen.getByText('Take photo')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Analyze' })).not.toBeInTheDocument()
  })
})

describe('photo sheet: the draft', () => {
  async function analyzed(script?: Record<string, Behaviors>, keys?: ('gemini' | 'groq')[]) {
    const ctx = await setup({ ...(script ? { script } : {}), ...(keys ? { keys } : {}) })
    await openPhoto(undefined, 'lunch')
    await pickPhoto()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Analyze' }))
    await screen.findByText('What the AI saw')
    return ctx
  }

  it('shows the Estimate badge, the kcal RANGE, per-item confidence, the model and the accuracy warning', async () => {
    await analyzed()
    expect(screen.getByText('Estimate')).toBeInTheDocument()
    expect(screen.getByText('Estimated by Gemini 3.5 Flash-Lite')).toBeInTheDocument()
    // chicken 100-160 g @165 = 165-264; rice 140-240 g @130 = 182-312; oil +90: 437-666, best guess 539.
    expect(screen.getByTestId('draft-total')).toHaveTextContent('437–666 kcal')
    expect(screen.getByText(/best guess 539/)).toBeInTheDocument()
    expect(screen.getByText(/often off by 20-50%/)).toBeInTheDocument()
    expect(screen.getByText('High confidence')).toBeInTheDocument()
    expect(screen.getByText('Medium confidence')).toBeInTheDocument()
    expect(screen.getAllByTestId('draft-item')).toHaveLength(2)
  })

  it('editing grams rescales that item and the totals, and the footer stays "Add to Lunch"', async () => {
    await analyzed()
    const rice = screen.getByRole('textbox', { name: 'Grams of white rice, cooked' })
    await userEvent.setup().clear(rice)
    await userEvent.setup().type(rice, '90')
    // Half the rice: 117 kcal instead of 234, so the best guess drops by 117.
    await waitFor(() => expect(screen.getByText(/best guess 422/)).toBeInTheDocument())
    expect(screen.getByRole('button', { name: 'Add to Lunch' })).toBeInTheDocument()
  })

  it('the stepper buttons move the grams, and a slider exists for each item', async () => {
    await analyzed()
    const chicken = screen.getByRole('textbox', { name: 'Grams of grilled chicken breast' }) as HTMLInputElement
    expect(chicken.value).toBe('130')
    await userEvent.setup().click(screen.getByRole('button', { name: 'More grilled chicken breast' }))
    expect(Number(chicken.value)).toBeGreaterThan(130)
    // One labelled slider per item (the range inputs are hidden by jsdom's lack of layout, so query them directly).
    expect(screen.getByLabelText('Portion of grilled chicken breast')).toHaveAttribute('type', 'range')
    expect(screen.getByLabelText('Portion of white rice, cooked')).toHaveAttribute('aria-valuenow', '180')
  })

  it('hidden additions are toggleable chips that move the total', async () => {
    await analyzed()
    const oil = screen.getByRole('button', { name: /cooking oil/ })
    expect(oil).toHaveAttribute('aria-pressed', 'true')
    await userEvent.setup().click(oil)
    expect(oil).toHaveAttribute('aria-pressed', 'false')
    await waitFor(() => expect(screen.getByText(/best guess 449/)).toBeInTheDocument())
  })

  it('removing every item leaves nothing to add, and says so', async () => {
    await analyzed()
    const u = userEvent.setup()
    await u.click(screen.getByRole('button', { name: 'Remove grilled chicken breast' }))
    await u.click(screen.getByRole('button', { name: 'Remove white rice, cooked' }))
    await u.click(screen.getByRole('button', { name: /cooking oil/ }))
    expect(screen.getByText(/You removed every item/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add to Lunch' })).toBeDisabled()
  })

  it('"Add to Lunch" writes the meal with the AI estimate meta and range, reacts, toasts with Undo, and closes', async () => {
    await analyzed()
    const u = userEvent.setup()
    await u.clear(screen.getByRole('textbox', { name: 'Grams of white rice, cooked' }))
    await u.type(screen.getByRole('textbox', { name: 'Grams of white rice, cooked' }), '90')
    // Rename the chicken (field 1): the saved row keeps the user's name, and it is marked edited.
    await u.clear(screen.getByRole('textbox', { name: 'Food name 1' }))
    await u.type(screen.getByRole('textbox', { name: 'Food name 1' }), 'roast chicken')
    await u.click(screen.getByRole('button', { name: 'Add to Lunch' }))
    await waitFor(() => expect(sheetStore.get().current).toBeNull())

    const [meal] = await mealRepo.forDay(testToday())
    expect(meal!.slot).toBe('lunch')
    expect(meal!.thumb ?? null).toBeNull()
    const byName = Object.fromEntries(meal!.items.map((item) => [item.name, item]))
    expect(Object.keys(byName)).toEqual(['roast chicken', 'white rice, cooked', 'cooking oil'])
    expect(byName['white rice, cooked']).toMatchObject({ grams: 90, kcal: 117, estimate: { provider: 'gemini', model: 'gemini-3.5-flash-lite', confidence: 'medium', gramsLow: 70, gramsHigh: 120 } })
    expect(byName['white rice, cooked']!.estimate!.kcalLow).toBeLessThan(117)
    expect(byName['white rice, cooked']!.estimate!.kcalHigh).toBeGreaterThan(117)
    expect(byName['cooking oil']).toMatchObject({ kcal: 90, grams: 0 })
    expect(meal!.items.reduce((sum, item) => sum + item.kcal, 0)).toBe(422)

    expect(getAvatarReaction()).toBe('happy')
    expect(await screen.findByText('Added to Lunch')).toBeInTheDocument()
    expect(screen.getByText(/About \d+–\d+ kcal \(estimate\)/)).toBeInTheDocument()

    // Undo removes it.
    await u.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(async () => expect(await mealRepo.forDay(testToday())).toHaveLength(0))
  })

  it('files the meal under the day the sheet was opened for and the slot the user picks', async () => {
    await setup()
    await openPhoto('2026-12-10', 'dinner')
    await pickPhoto()
    const u = userEvent.setup()
    await u.click(screen.getByRole('button', { name: 'Analyze' }))
    await screen.findByText('What the AI saw')
    expect(screen.getByText(/For Thu, Dec 10|For .*Dec 10/)).toBeInTheDocument()
    await u.click(screen.getByRole('radio', { name: 'Snack' }))
    await u.click(screen.getByRole('button', { name: 'Add to Snacks' }))
    await waitFor(() => expect(sheetStore.get().current).toBeNull())
    const [meal] = await mealRepo.forDay('2026-12-10')
    expect(meal!.slot).toBe('snack')
  })

  it('the thumbnail is saved only when the toggle is on, and only the small one', async () => {
    await analyzed()
    const u = userEvent.setup()
    await u.click(screen.getByRole('switch', { name: 'Save a small thumbnail' }))
    await u.click(screen.getByRole('button', { name: 'Add to Lunch' }))
    await waitFor(() => expect(sheetStore.get().current).toBeNull())
    expect(media.makeThumb).toHaveBeenCalledTimes(1)
    // Made from the resized, location-free copy, never from the original file.
    expect((media.makeThumb.mock.calls[0]![0] as Blob).size).toBe(2000)
    const [meal] = await mealRepo.forDay(testToday())
    expect(meal!.thumb).toBeTruthy()
    expect(meal!.thumb!.size).toBeLessThan(50 * 1024)
  })

  it('without the toggle no thumbnail is made at all', async () => {
    await analyzed()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Add to Lunch' }))
    await waitFor(() => expect(sheetStore.get().current).toBeNull())
    expect(media.makeThumb).not.toHaveBeenCalled()
    expect((await mealRepo.forDay(testToday()))[0]!.thumb ?? null).toBeNull()
  })

  it('"Save as a meal" also stores the corrected meal for relogging without AI', async () => {
    await analyzed()
    const u = userEvent.setup()
    await u.click(screen.getByRole('switch', { name: 'Save as a meal' }))
    const name = screen.getByRole('textbox', { name: 'Meal name' })
    expect((name as HTMLInputElement).value).toBe('Grilled chicken breast and white rice, cooked')
    await u.clear(name)
    await u.type(name, 'Chicken and rice')
    await u.click(screen.getByRole('button', { name: 'Add to Lunch' }))
    await waitFor(() => expect(sheetStore.get().current).toBeNull())
    const saved = await savedMealRepo.list()
    expect(saved).toHaveLength(1)
    expect(saved[0]).toMatchObject({ name: 'Chicken and rice', kcal: 539 })
    expect(saved[0]!.items.map((item) => item.name)).toContain('cooking oil')
  })

  it('a failed save keeps the draft and the edits, and says what happened', async () => {
    await analyzed()
    const u = userEvent.setup()
    await u.clear(screen.getByRole('textbox', { name: 'Grams of white rice, cooked' }))
    await u.type(screen.getByRole('textbox', { name: 'Grams of white rice, cooked' }), '50')
    const spy = vi.spyOn(mealRepo, 'add').mockRejectedValueOnce(new Error('disk'))
    await u.click(screen.getByRole('button', { name: 'Add to Lunch' }))
    expect(await screen.findByText(/didn't save/)).toBeInTheDocument()
    expect(sheetStore.get().current).not.toBeNull()
    expect((screen.getByRole('textbox', { name: 'Grams of white rice, cooked' }) as HTMLInputElement).value).toBe('50')
    spy.mockRestore()
    await u.click(screen.getByRole('button', { name: 'Add to Lunch' }))
    await waitFor(() => expect(sheetStore.get().current).toBeNull())
    expect(await mealRepo.forDay(testToday())).toHaveLength(1)
  })

  it('a correction re-estimates through the same provider and keeps the sheet on the draft', async () => {
    const refined = resultFor(
      { id: 'groq', kind: 'openai-compatible', label: 'Groq', baseUrl: '', model: 'qwen/qwen3.8-27b', enabled: true, paid: false },
      sampleDraft({ provider: 'groq', model: 'qwen/qwen3.8-27b' }),
    )
    const { fake } = await analyzed({ gemini: { photo: async () => Promise.reject(new AiError('rate-limit', 'limited', { providerId: 'gemini', quota: { source: 'error-body', scope: 'day' } })) }, groq: { refine: async () => refined } }, ['gemini', 'groq'])
    // The first request fell through to Groq.
    expect(screen.getByText(/Estimated by qwen\/qwen3\.8-27b/)).toBeInTheDocument()
    expect(screen.getByText(/Google Gemini was busy/)).toBeInTheDocument()

    const u = userEvent.setup()
    await u.type(screen.getByRole('textbox', { name: /Tell the AI what to change/ }), 'actually two slices')
    await u.click(screen.getByRole('button', { name: 'Update the estimate' }))
    expect(await screen.findByText(/^Updated with your correction\./)).toBeInTheDocument()
    const refine = fake.calls.find((call) => call.kind === 'refine')!
    expect(refine.provider).toBe('groq')
    expect((refine.input as { instruction: string }).instruction).toBe('actually two slices')
  })

  it('"What did I miss?" sends the photo and tells the user what was added', async () => {
    const withAddition = (previous: ReturnType<typeof sampleDraft>) => ({ ...resultFor({ id: 'gemini', kind: 'gemini', label: 'Google Gemini', baseUrl: '', model: 'gemini-3.5-flash-lite', enabled: true, paid: false }, previous), addedIds: ['missed-9'] })
    const { fake } = await analyzed({ gemini: { missed: async (input) => withAddition(input.previous) } })
    await userEvent.setup().click(screen.getByRole('button', { name: 'What did I miss?' }))
    expect(await screen.findByText(/Added 1 thing it had missed/)).toBeInTheDocument()
    const call = fake.calls.find((c) => c.kind === 'missed')!
    expect((call.input as { image: Blob }).image.size).toBe(2000)
  })

  it('"Re-analyze with a better model" appears for Gemini only and runs only when tapped', async () => {
    const { fake } = await analyzed()
    expect(fake.calls.map((c) => c.kind)).toEqual(['photo'])
    const button = screen.getByRole('button', { name: 'Re-analyze with a better model' })
    await userEvent.setup().click(button)
    expect(await screen.findByText(/^Re-analyzed with the stronger model\./)).toBeInTheDocument()
    expect(fake.calls.map((c) => c.kind)).toEqual(['photo', 'reanalyze'])
    expect(screen.getByText('Estimated by Gemini 3.8 Flash')).toBeInTheDocument()
  })

  it('a failed follow-up leaves the draft in place with its own message', async () => {
    await analyzed({ gemini: { refine: async () => Promise.reject(new AiError('network', 'down', { providerId: 'gemini' })) } })
    const u = userEvent.setup()
    await u.type(screen.getByRole('textbox', { name: /Tell the AI what to change/ }), 'less rice')
    await u.click(screen.getByRole('button', { name: 'Update the estimate' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/reach|offline/i)
    expect(screen.getByTestId('draft-total')).toBeInTheDocument()
    expect(screen.getAllByTestId('draft-item')).toHaveLength(2)
  })
})

describe('photo sheet: analyzing and cancel', () => {
  it('shows the skeleton and Cancel aborts the request and returns to the photo with nothing lost', async () => {
    let aborted = false
    await setup({
      script: {
        gemini: {
          photo: (_input, signal) => {
            signal?.addEventListener('abort', () => (aborted = true))
            return waitForAbort(signal)
          },
        },
      },
    })
    await openPhoto()
    await pickPhoto()
    const u = userEvent.setup()
    await u.type(screen.getByRole('textbox', { name: /A hint/ }), 'small side plate')
    await u.click(screen.getByRole('button', { name: 'Analyze' }))
    expect(await screen.findByTestId('analyzing')).toBeInTheDocument()

    await u.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByTestId('analyzing')).not.toBeInTheDocument())
    expect(aborted).toBe(true)
    expect(screen.getByAltText('Your meal photo')).toBeInTheDocument()
    expect((screen.getByRole('textbox', { name: /A hint/ }) as HTMLInputElement).value).toBe('small side plate')
    expect(await mealRepo.forDay(testToday())).toHaveLength(0)
  })
})

describe('photo sheet: errors by kind keep the photo and the hint', () => {
  async function failWith(error: AiError, keys: ('gemini' | 'groq')[] = ['gemini']) {
    await setup({ keys, script: { gemini: { photo: async () => Promise.reject(error) }, groq: { photo: async () => Promise.reject(error) } } })
    await openPhoto()
    await pickPhoto()
    const u = userEvent.setup()
    await u.type(screen.getByRole('textbox', { name: /A hint/ }), 'Thai')
    await u.click(screen.getByRole('button', { name: 'Analyze' }))
    return screen.findByRole('alert')
  }
  const keptEverything = () => {
    expect(screen.getByAltText('Your meal photo')).toBeInTheDocument()
    expect((screen.getByRole('textbox', { name: /A hint/ }) as HTMLInputElement).value).toBe('Thai')
  }

  it('wrong key: says the key was not accepted and links to AI settings', async () => {
    const alert = await failWith(new AiError('auth', "Google didn't accept that API key. Check it in Settings.", { providerId: 'gemini', status: 400 }))
    expect(alert).toHaveTextContent("Google Gemini didn't accept the key".replace('Google Gemini', 'Gemini'))
    expect(within(alert).getByRole('button', { name: 'AI settings' })).toBeInTheDocument()
    expect(within(alert).queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
    keptEverything()
  })

  it('Gemini verification: offers the verification page as a link that opens in a new tab', async () => {
    const alert = await failWith(new AiError('auth', 'Google wants this project verified.', { providerId: 'gemini', code: 'free-tier-verification', verifyUrl: 'https://aistudio.google.com/verify?project=1' }))
    const link = within(alert).getByRole('link', { name: 'Open verification page' })
    expect(link).toHaveAttribute('href', 'https://aistudio.google.com/verify?project=1')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'))
    keptEverything()
  })

  it('daily rate limit: says today\'s free limit is used up, when it resets, and offers manual entry', async () => {
    const alert = await failWith(
      new AiError('rate-limit', 'limited', { providerId: 'gemini', status: 429, retryAfterMs: 4 * 3_600_000, quota: { source: 'error-body', scope: 'day' } }),
    )
    expect(alert).toHaveTextContent("Today's free limit is used up")
    expect(alert).toHaveTextContent('about 4 h')
    expect(alert).toHaveTextContent('Add a second free provider')
    expect(within(alert).getByRole('button', { name: 'Enter it myself' })).toBeInTheDocument()
    // A daily wall is not retried on a whim.
    expect(within(alert).queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
    keptEverything()
  })

  it('per-minute rate limit: says to wait a moment, offers Try again, and does not push a second provider when one exists', async () => {
    const alert = await failWith(new AiError('rate-limit', 'limited', { providerId: 'gemini', retryAfterMs: 45_000, quota: { source: 'error-body', scope: 'minute' } }), ['gemini', 'groq'])
    expect(alert).toHaveTextContent('Also tried Google Gemini and Groq')
    expect(alert).toHaveTextContent('That was a little fast')
    expect(within(alert).getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    expect(alert).not.toHaveTextContent('Add a second free provider')
    keptEverything()
  })

  it('network failure: explains it plainly, never blames the key, and Try again re-runs with the same photo and hint', async () => {
    const { fake } = (await (async () => {
      const ctx = await setup({ script: { gemini: { photo: async () => Promise.reject(new AiError('network', 'Load failed', { providerId: 'gemini' })) } } })
      return ctx
    })())
    await openPhoto()
    await pickPhoto()
    const u = userEvent.setup()
    await u.type(screen.getByRole('textbox', { name: /A hint/ }), 'Thai')
    await u.click(screen.getByRole('button', { name: 'Analyze' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent("Couldn't reach Gemini")
    expect(alert).not.toHaveTextContent(/key/i)
    keptEverything()
    await u.click(within(alert).getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(fake.calls.filter((c) => c.kind === 'photo').length).toBeGreaterThanOrEqual(2))
    expect(media.resizeForAi).toHaveBeenCalledTimes(1)
    expect((fake.calls.at(-1)!.input as { hint: string }).hint).toBe('Thai')
  })

  it('offline: says so', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    const alert = await failWith(new AiError('network', 'Load failed', { providerId: 'gemini' }))
    expect(alert).toHaveTextContent('You look offline')
    keptEverything()
  })

  it('unreadable answer (schema): offers Try again and manual entry', async () => {
    const alert = await failWith(new AiError('schema', 'bad json', { providerId: 'gemini' }))
    expect(alert).toHaveTextContent("The answer didn't make sense")
    expect(within(alert).getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    expect(within(alert).getByRole('button', { name: 'Enter it myself' })).toBeInTheDocument()
    keptEverything()
  })

  it('blocked by the safety filter: says the AI declined, no retry loop', async () => {
    const alert = await failWith(new AiError('blocked', "Google's safety filter declined to analyse that.", { providerId: 'gemini' }))
    expect(alert).toHaveTextContent('The AI declined this one')
    expect(within(alert).queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
    expect(within(alert).getByRole('button', { name: 'Enter it myself' })).toBeInTheDocument()
    keptEverything()
  })

  it('"Enter it myself" opens Search / quick add for the same day and meal', async () => {
    const alert = await failWith(new AiError('schema', 'bad json', { providerId: 'gemini' }))
    await userEvent.setup().click(within(alert).getByRole('button', { name: 'Enter it myself' }))
    await waitFor(() => expect(sheetStore.get().current?.kind).toBe('search'))
  })

  it('"AI settings" in an error closes the sheet and heads to You', async () => {
    window.location.hash = '#/'
    const alert = await failWith(new AiError('auth', 'no', { providerId: 'gemini' }))
    await userEvent.setup().click(within(alert).getByRole('button', { name: 'AI settings' }))
    await waitFor(() => expect(sheetStore.get().current).toBeNull())
    expect(window.location.hash).toBe('#/you')
  })
})
