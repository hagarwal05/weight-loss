import 'fake-indexeddb/auto'
import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openSheet, sheetStore } from '@/app/sheets'
import { weightRepo, type MirrorDB } from '@/db'
import { KG_PER_LB, addDaysKey, computeTrend } from '@/domain'
import { cleanupApp, renderApp, seedWeights, testToday } from '@/features/settings/testApp'
import { disposeDb, useOnboardedAppDb } from '@/test/db'
import { clearAvatarReaction, getAvatarReaction } from './reaction'

let db: MirrorDB
afterEach(async () => {
  cleanupApp()
  clearAvatarReaction()
  await disposeDb(db)
})

/** Rendered on /you: Home is not mounted, so nothing consumes the avatar reaction while a test reads it. */
async function open(date?: string) {
  await renderApp('/you')
  await screen.findByRole('navigation', { name: 'Main' })
  act(() => openSheet({ kind: 'weigh-in', date }))
  return screen.findByRole('textbox', { name: 'Weight' })
}

const save = () => userEvent.setup().click(screen.getByRole('button', { name: 'Save' }))
const sheetClosed = () => waitFor(() => expect(sheetStore.get().current).toBeNull())

describe('weigh-in sheet', () => {
  describe('with a trend', () => {
    beforeEach(async () => {
      db = await useOnboardedAppDb()
      // Through yesterday, so today has no entry yet (the normal morning weigh-in).
      await seedWeights([81, 80.6, 80.4, 80.2, 80.1, 80, 79.8], { lastDaysAgo: 1 })
    })

    it('opens prefilled with the trend (not the last raw reading) in the profile units', async () => {
      const input = await open()
      const trend = computeTrend(await weightRepo.listAll()).at(-1)!.trend
      // The EMA lags the falling readings, so the trend sits above the last 79.8 reading.
      expect(trend).toBeGreaterThan(79.8)
      expect(Number((input as HTMLInputElement).value)).toBeCloseTo(trend, 1)
      expect(screen.getByRole('radio', { name: 'kg' })).toBeChecked()
    })

    it('saving writes today at full kg precision, closes the sheet, celebrates, and offers Undo', async () => {
      const input = await open()
      const u = userEvent.setup()
      await u.clear(input)
      await u.type(input, '80,25')
      await u.click(screen.getByRole('button', { name: 'Save' }))
      await sheetClosed()

      expect((await weightRepo.getByDay(testToday()))!.kg).toBe(80.25)
      expect(getAvatarReaction()).toBe('happy')
      expect(await screen.findByText('Weighed in')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument()
    })

    it('Undo on a re-weigh puts the previous value for that day back', async () => {
      const today = testToday()
      await weightRepo.upsert({ date: today, kg: 79.8, note: 'morning' })
      const input = await open()
      const u = userEvent.setup()
      await u.clear(input)
      await u.type(input, '80.4')
      await u.click(screen.getByRole('button', { name: 'Save' }))
      await sheetClosed()
      expect((await weightRepo.getByDay(today))!.kg).toBe(80.4)

      await u.click(await screen.findByRole('button', { name: 'Undo' }))
      await waitFor(async () => expect((await weightRepo.getByDay(today))!.kg).toBe(79.8))
      expect((await weightRepo.getByDay(today))!.note).toBe('morning')
    })

    it('Undo on a brand-new day deletes the row it created', async () => {
      const yesterdayless = addDaysKey(testToday(), -10)
      const input = await open(yesterdayless)
      const u = userEvent.setup()
      await u.clear(input)
      await u.type(input, '82')
      await u.click(screen.getByRole('button', { name: 'Save' }))
      await sheetClosed()
      expect((await weightRepo.getByDay(yesterdayless))!.kg).toBe(82)

      await u.click(await screen.findByRole('button', { name: 'Undo' }))
      await waitFor(async () => expect(await weightRepo.getByDay(yesterdayless)).toBeUndefined())
    })

    it('asks before saving a value more than 3 % off the trend, and saves nothing until confirmed', async () => {
      const input = await open()
      const u = userEvent.setup()
      await u.clear(input)
      await u.type(input, '90')
      await u.click(screen.getByRole('button', { name: 'Save' }))

      expect(await screen.findByText('Looks different from your trend. Save anyway?')).toBeInTheDocument()
      expect(await weightRepo.getByDay(testToday())).toBeUndefined() // nothing written yet
      expect(sheetStore.get().current).not.toBeNull()

      await u.click(screen.getByRole('button', { name: 'Save anyway' }))
      await sheetClosed()
      expect((await weightRepo.getByDay(testToday()))!.kg).toBe(90)
    })

    it('"Change it" backs out of the confirm and lets the number be edited', async () => {
      const input = await open()
      const u = userEvent.setup()
      await u.clear(input)
      await u.type(input, '90')
      await u.click(screen.getByRole('button', { name: 'Save' }))
      await u.click(await screen.findByRole('button', { name: 'Change it' }))
      expect(screen.queryByText('Looks different from your trend. Save anyway?')).toBeNull()
      await u.clear(screen.getByRole('textbox', { name: 'Weight' }))
      await u.type(screen.getByRole('textbox', { name: 'Weight' }), '80')
      await u.click(screen.getByRole('button', { name: 'Save' }))
      await sheetClosed()
      expect((await weightRepo.getByDay(testToday()))!.kg).toBe(80)
    })

    it('a value within 3 % saves straight away, without a question', async () => {
      const input = await open()
      const u = userEvent.setup()
      await u.clear(input)
      await u.type(input, '80.5')
      await u.click(screen.getByRole('button', { name: 'Save' }))
      await sheetClosed()
      expect(screen.queryByText('Looks different from your trend. Save anyway?')).toBeNull()
      expect((await weightRepo.getByDay(testToday()))!.kg).toBe(80.5)
    })

    it('rejects a nonsense weight with the accepted range, and writes nothing', async () => {
      const input = await open()
      const u = userEvent.setup()
      await u.clear(input)
      await u.type(input, '8')
      await u.click(screen.getByRole('button', { name: 'Save' }))
      // An alert, so a screen reader hears the refusal while focus stays on Save.
      expect(await screen.findByRole('alert')).toHaveTextContent('Enter a weight between 20 and 650 kg.')
      expect(sheetStore.get().current).not.toBeNull()
      expect(await weightRepo.count()).toBe(7)
    })

    it('a trend that loads after the field has focus is still selected, so the reading replaces it', async () => {
      // The profile resolves first (the form mounts and focuses), the weights a beat later.
      const real = weightRepo.listAll.bind(weightRepo)
      const slow = vi.spyOn(weightRepo, 'listAll').mockImplementation(async (...args) => {
        await new Promise((resolve) => setTimeout(resolve, 60))
        return real(...args)
      })
      try {
        const input = (await open()) as HTMLInputElement
        await waitFor(() => expect(input.value).not.toBe(''))
        const u = userEvent.setup()
        await u.type(input, '79.9', { skipClick: true, initialSelectionStart: input.selectionStart ?? 0, initialSelectionEnd: input.selectionEnd ?? 0 })
        expect(input).toHaveValue('79.9')
        await u.click(screen.getByRole('button', { name: 'Save' }))
        await sheetClosed()
        expect((await weightRepo.getByDay(testToday()))!.kg).toBe(79.9)
      } finally {
        slow.mockRestore()
      }
    })

    it('unit toggle converts what is typed, and the saved kg keeps full precision', async () => {
      const input = await open()
      const u = userEvent.setup()
      await u.clear(input)
      await u.type(input, '80.3')
      await u.click(screen.getByRole('radio', { name: 'lb' }))
      expect(screen.getByRole('textbox', { name: 'Weight' })).toHaveValue('177.0')
      // Back to kg: the kilograms that were typed, not a value that drifted through "177.0 lb".
      await u.click(screen.getByRole('radio', { name: 'kg' }))
      expect(screen.getByRole('textbox', { name: 'Weight' })).toHaveValue('80.3')
      await u.click(screen.getByRole('button', { name: 'Save' }))
      await sheetClosed()
      expect((await weightRepo.getByDay(testToday()))!.kg).toBe(80.3)
    })

    it('typing in pounds stores exact kilograms', async () => {
      const input = await open()
      const u = userEvent.setup()
      await u.click(screen.getByRole('radio', { name: 'lb' }))
      await u.clear(input)
      await u.type(screen.getByRole('textbox', { name: 'Weight' }), '176.4')
      await u.click(screen.getByRole('button', { name: 'Save' }))
      await sheetClosed()
      expect((await weightRepo.getByDay(testToday()))!.kg).toBeCloseTo(176.4 * KG_PER_LB, 10)
    })

    it('the date chip logs an earlier day, and ignores a future one', async () => {
      await open()
      const u = userEvent.setup()
      const today = testToday()
      const earlier = addDaysKey(today, -3)
      const date = screen.getByLabelText('Date of weigh-in')
      fireEvent.change(date, { target: { value: addDaysKey(today, 2) } })
      expect(screen.getByText('Today')).toBeInTheDocument() // the future day was ignored
      fireEvent.change(date, { target: { value: earlier } })
      expect(screen.queryByText('Today')).toBeNull()
      const input = screen.getByRole('textbox', { name: 'Weight' })
      await u.clear(input)
      await u.type(input, '80.6')
      await u.click(screen.getByRole('button', { name: 'Save' }))
      await sheetClosed()
      expect((await weightRepo.getByDay(earlier))!.kg).toBe(80.6)
      expect(await weightRepo.getByDay(today)).toBeUndefined()
      expect(date).toHaveAttribute('max', today)
    })

    it('saves an optional note', async () => {
      const input = await open()
      const u = userEvent.setup()
      await u.clear(input)
      await u.type(input, '80.4')
      await u.click(screen.getByRole('button', { name: 'Add a note' }))
      await u.type(screen.getByLabelText('Note (optional)'), 'after a run')
      await u.click(screen.getByRole('button', { name: 'Save' }))
      await sheetClosed()
      expect((await weightRepo.getByDay(testToday()))!.note).toBe('after a run')
    })

    it('re-saving an untouched existing entry does not round it to the displayed digit', async () => {
      await weightRepo.upsert({ date: testToday(), kg: 80.123456 })
      await open()
      await save()
      await sheetClosed()
      expect((await weightRepo.getByDay(testToday()))!.kg).toBe(80.123456)
    })

    it('re-saving an old outlier unchanged does not nag again', async () => {
      const day = addDaysKey(testToday(), -4)
      await weightRepo.upsert({ date: day, kg: 95 }) // 17 % off the trend, but already accepted once
      await open(day)
      await save()
      await sheetClosed()
      expect(screen.queryByText('Looks different from your trend. Save anyway?')).toBeNull()
    })

    it('shows a friendly error and keeps the sheet open when the write fails', async () => {
      const input = await open()
      const u = userEvent.setup()
      await u.clear(input)
      await u.type(input, '80.4')
      db.close() // the database goes away under the open sheet
      await u.click(screen.getByRole('button', { name: 'Save' }))
      expect(await screen.findByText('Mirror was updated in another window. Reload to continue.')).toBeInTheDocument()
      expect(sheetStore.get().current).not.toBeNull()
      expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled() // can try again
    })
  })

  describe('imperial profile', () => {
    beforeEach(async () => {
      db = await useOnboardedAppDb({ unitsPref: 'imperial' })
      await seedWeights([82, 81.8, 81.7], { lastDaysAgo: 1 })
    })

    it('shows pounds, and Save with no edits keeps the exact trend kilograms', async () => {
      const input = await open()
      expect(screen.getByRole('radio', { name: 'lb' })).toBeChecked()
      expect(Number((input as HTMLInputElement).value)).toBeGreaterThan(170)
      const trend = computeTrend(await weightRepo.listAll()).at(-1)!.trend
      await save()
      await sheetClosed()
      // Carried as kg, not re-read from the rounded "180.5 lb" text: the value is the trend to the last bit.
      expect((await weightRepo.getByDay(testToday()))!.kg).toBe(trend)
    })
  })

  describe('first ever weigh-in', () => {
    beforeEach(async () => {
      db = await useOnboardedAppDb()
    })

    it('starts empty with a gentle prompt, Save is disabled until a number is typed, and no outlier prompt', async () => {
      const input = await open()
      expect(input).toHaveValue('')
      expect(screen.getByText('Step on the scale and type what it says.')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
      const u = userEvent.setup()
      await u.type(input, '120')
      await u.click(screen.getByRole('button', { name: 'Save' }))
      await sheetClosed()
      expect((await weightRepo.getByDay(testToday()))!.kg).toBe(120)
    })
  })
})
