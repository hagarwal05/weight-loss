import 'fake-indexeddb/auto'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AiError } from '@/ai'
import { openSheet, sheetStore } from '@/app/sheets'
import { mealRepo, type MirrorDB } from '@/db'
import { cleanupApp, renderApp, testToday } from '@/features/settings/testApp'
import { clearAvatarReaction, getAvatarReaction } from '@/features/weight/reaction'
import { disposeDb, installJsdomBlobPolyfill, useOnboardedAppDb } from '@/test/db'
import { resetPending } from './pending'
import { setRuntimeOverrides } from './runtime'
import { GROQ_TEST_KEY, TEST_KEY, fakeEstimators, instantFallback, memoryVault, waitForAbort, type Behaviors } from './testKit'

installJsdomBlobPolyfill()

let db: MirrorDB
beforeEach(async () => {
  db = await useOnboardedAppDb()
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

async function openDescribe(date?: string, slot?: 'breakfast' | 'lunch' | 'dinner' | 'snack') {
  act(() => openSheet({ kind: 'describe', date, slot }))
  return screen.findByRole('dialog')
}

const EGGS = '2 eggs, toast with butter, a latte'

describe('describe sheet', () => {
  it('with no key: setup prompt plus the manual route, not a text box that cannot work', async () => {
    await setup({ keys: [] })
    const dialog = await openDescribe()
    expect(await within(dialog).findByTestId('no-key-prompt')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: /Search foods or quick add/ })).toBeInTheDocument()
    expect(within(dialog).queryByRole('textbox', { name: /What did you eat/ })).not.toBeInTheDocument()
  })

  it('Analyze stays off until something is typed, and only the typed text is sent', async () => {
    const { fake } = await setup()
    await openDescribe()
    const analyze = await screen.findByRole('button', { name: 'Analyze' })
    expect(analyze).toBeDisabled()
    const u = userEvent.setup()
    await u.type(screen.getByRole('textbox', { name: /What did you eat/ }), `  ${EGGS}  `)
    expect(analyze).toBeEnabled()
    await u.click(analyze)
    await screen.findByText('What the AI saw')
    expect(fake.calls).toEqual([{ provider: 'gemini', kind: 'text', input: { text: EGGS } }])
  })

  it('shows the same editable draft (badge, range, grams) and no photo-only controls', async () => {
    await setup()
    await openDescribe(undefined, 'breakfast')
    const u = userEvent.setup()
    await u.type(await screen.findByRole('textbox', { name: /What did you eat/ }), EGGS)
    await u.click(screen.getByRole('button', { name: 'Analyze' }))
    await screen.findByText('What the AI saw')
    expect(screen.getByText('Estimate')).toBeInTheDocument()
    expect(screen.getByTestId('draft-total')).toHaveTextContent('437–666 kcal')
    expect(screen.queryByRole('button', { name: 'What did I miss?' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Re-analyze/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('switch', { name: 'Save a small thumbnail' })).not.toBeInTheDocument()
    expect(screen.getByText('Estimated by Gemini 3.5 Flash-Lite')).toBeInTheDocument()
  })

  it('adds the meal to the chosen day and slot with estimate meta, reacts, and closes', async () => {
    await setup()
    await openDescribe(undefined, 'breakfast')
    const u = userEvent.setup()
    await u.type(await screen.findByRole('textbox', { name: /What did you eat/ }), EGGS)
    await u.click(screen.getByRole('button', { name: 'Analyze' }))
    await screen.findByText('What the AI saw')
    await u.clear(screen.getByRole('textbox', { name: 'Grams of grilled chicken breast' }))
    await u.type(screen.getByRole('textbox', { name: 'Grams of grilled chicken breast' }), '65')
    await u.click(screen.getByRole('button', { name: 'Add to Breakfast' }))
    await waitFor(() => expect(sheetStore.get().current).toBeNull())

    const [meal] = await mealRepo.forDay(testToday())
    expect(meal!.slot).toBe('breakfast')
    expect(meal!.items[0]).toMatchObject({ name: 'grilled chicken breast', grams: 65, kcal: 107, estimate: { provider: 'gemini', confidence: 'high' } })
    expect(meal!.items[0]!.estimate!.kcalHigh).toBeGreaterThan(meal!.items[0]!.estimate!.kcalLow)
    expect(getAvatarReaction()).toBe('happy')
    expect(await screen.findByText('Added to Breakfast')).toBeInTheDocument()
  })

  it('a correction goes to the same provider and keeps the user on the draft', async () => {
    const { fake } = await setup()
    await openDescribe()
    const u = userEvent.setup()
    await u.type(await screen.findByRole('textbox', { name: /What did you eat/ }), EGGS)
    await u.click(screen.getByRole('button', { name: 'Analyze' }))
    await screen.findByText('What the AI saw')
    await u.type(screen.getByRole('textbox', { name: /Tell the AI what to change/ }), 'actually two lattes{Enter}')
    expect(await screen.findByText(/^Updated with your correction\./)).toBeInTheDocument()
    expect(fake.calls.map((call) => call.kind)).toEqual(['text', 'refine'])
  })

  it('"Edit my description" returns to the text, which is still there', async () => {
    await setup()
    await openDescribe()
    const u = userEvent.setup()
    await u.type(await screen.findByRole('textbox', { name: /What did you eat/ }), EGGS)
    await u.click(screen.getByRole('button', { name: 'Analyze' }))
    await screen.findByText('What the AI saw')
    await u.click(screen.getByRole('button', { name: 'Edit my description' }))
    expect((await screen.findByRole('textbox', { name: /What did you eat/ }) as HTMLTextAreaElement).value).toBe(EGGS)
  })

  it('cancel while analyzing stops the request and keeps the text', async () => {
    let aborted = false
    await setup({
      script: {
        gemini: {
          text: (_input, signal) => {
            signal?.addEventListener('abort', () => (aborted = true))
            return waitForAbort(signal)
          },
        },
      },
    })
    await openDescribe()
    const u = userEvent.setup()
    await u.type(await screen.findByRole('textbox', { name: /What did you eat/ }), EGGS)
    await u.click(screen.getByRole('button', { name: 'Analyze' }))
    expect(await screen.findByTestId('analyzing')).toBeInTheDocument()
    expect(screen.getByText(EGGS)).toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByTestId('analyzing')).not.toBeInTheDocument())
    expect(aborted).toBe(true)
    expect((screen.getByRole('textbox', { name: /What did you eat/ }) as HTMLTextAreaElement).value).toBe(EGGS)
  })

  it('an error keeps the text, explains itself, and Try again re-sends the same words', async () => {
    let attempts = 0
    const { fake } = await setup({
      script: {
        gemini: {
          text: async () => {
            attempts += 1
            throw new AiError('schema', 'nonsense', { providerId: 'gemini' })
          },
        },
      },
    })
    await openDescribe()
    const u = userEvent.setup()
    await u.type(await screen.findByRole('textbox', { name: /What did you eat/ }), EGGS)
    await u.click(screen.getByRole('button', { name: 'Analyze' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent("The answer didn't make sense")
    expect((screen.getByRole('textbox', { name: /What did you eat/ }) as HTMLTextAreaElement).value).toBe(EGGS)
    await u.click(within(alert).getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(attempts).toBe(2))
    expect(fake.calls.every((call) => (call.input as { text: string }).text === EGGS)).toBe(true)
  })

  it('a rate limit with a second provider ready falls through and still produces a draft', async () => {
    await setup({
      keys: ['gemini', 'groq'],
      script: { gemini: { text: async () => Promise.reject(new AiError('rate-limit', 'limited', { providerId: 'gemini', quota: { source: 'error-body', scope: 'day' } })) } },
    })
    await openDescribe()
    const u = userEvent.setup()
    await u.type(await screen.findByRole('textbox', { name: /What did you eat/ }), EGGS)
    await u.click(screen.getByRole('button', { name: 'Analyze' }))
    await screen.findByText('What the AI saw')
    expect(screen.getByText(/Google Gemini was busy/)).toBeInTheDocument()
    expect(screen.getByText(/Estimated by openai\/gpt-oss-120b/)).toBeInTheDocument()
  })
})
