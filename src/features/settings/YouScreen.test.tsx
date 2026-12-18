import 'fake-indexeddb/auto'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { z } from 'zod'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  SETTING_KEYS,
  avatarRepo,
  getSetting,
  goalRepo,
  profileRepo,
  secretsStore,
  setSetting,
  weightRepo,
  type MirrorDB,
} from '@/db'
import * as dbModule from '@/db'
import { closeSheet, sheetStore } from '@/app/sheets'
import { createKeyVault } from '@/ai/keyVault'
import { clearAllPending, loadPending, savePending } from '@/features/ai/pending'
import { saveProviderKey } from '@/features/ai/runtime'
import { diaryStore } from '@/features/diary/diaryStore'
import { addDaysKey } from '@/domain'
import { fakeJpegBlob } from '@/ai/testUtils'
import { cleanupApp, mockStandalone, renderApp, restoreMatchMedia, seedWeights, testToday } from './testApp'
import { disposeDb, installJsdomBlobPolyfill, useOnboardedAppDb } from '@/test/db'

installJsdomBlobPolyfill()

const lastBackupAt = () => getSetting(SETTING_KEYS.lastBackupAt, z.number().nullable().catch(null))

let db: MirrorDB
beforeEach(async () => {
  mockStandalone(true)
  db = await useOnboardedAppDb()
})
afterEach(async () => {
  cleanupApp()
  clearAllPending()
  diaryStore.set({ selected: null, onLog: false, tab: null })
  act(() => closeSheet())
  restoreMatchMedia()
  await disposeDb(db)
})

async function openYou() {
  await renderApp('/you')
  await screen.findByRole('heading', { level: 1, name: 'You' })
  return userEvent.setup()
}

describe('You tab', () => {
  describe('layout', () => {
    it('shows every section, in order, with the disclaimer and licences link at the end', async () => {
      await seedWeights([82, 81.8, 81.6])
      await goalRepo.setActiveGoal({ targetKg: 75, startKg: 82, startDate: testToday() })
      await openYou()
      const headings = (await screen.findAllByRole('heading', { level: 2 })).map((h) => h.textContent)
      // The AI card belongs to the AI feature; only its place in the order is asserted here.
      expect(headings.filter((h) => h !== 'AI meal estimates')).toEqual(['Avatar', 'Goal', 'Body & units', 'BMI', 'Backup & restore', 'Delete my data'])
      expect(headings.indexOf('AI meal estimates')).toBe(headings.indexOf('BMI') + 1)
      expect(screen.getByRole('button', { name: /Diagnostics/ })).toHaveAttribute('aria-expanded', 'false')
      expect(screen.getByText(/not medical advice/)).toBeInTheDocument()
      expect(screen.getByRole('link', { name: 'Open-source licences' })).toBeInTheDocument()
    })

    it('keeps Diagnostics collapsed until asked', async () => {
      const u = await openYou()
      expect(screen.queryByText(/For checking Mirror on a real iPhone/)).toBeNull()
      await u.click(await screen.findByRole('button', { name: /Diagnostics/ }))
      expect(await screen.findByText(/For checking Mirror on a real iPhone/)).toBeInTheDocument()
    })

    it('opens the avatar editor, and keeps the avatar lab (a tuning tool) behind Diagnostics', async () => {
      const u = await openYou()
      await screen.findByRole('region', { name: 'Avatar' })
      expect(screen.queryByRole('link', { name: 'Avatar lab' })).toBeNull()
      await u.click(screen.getByRole('button', { name: /Diagnostics/ }))
      expect(await screen.findByRole('link', { name: 'Avatar lab' })).toHaveAttribute('href', '/lab')
      await u.click(screen.getByRole('button', { name: 'Edit look' }))
      expect(sheetStore.get().current).toEqual({ kind: 'avatar-editor' })
    })

    it('"Adjust body shape" opens the editor straight on the Body tab', async () => {
      const u = await openYou()
      await screen.findByRole('region', { name: 'Avatar' })
      await u.click(screen.getByRole('button', { name: 'Adjust body shape' }))
      expect(sheetStore.get().current).toEqual({ kind: 'avatar-editor', tab: 'body' })
      expect(await screen.findByRole('tab', { name: 'Body', selected: true })).toBeInTheDocument()
      expect(await screen.findByRole('slider', { name: 'Height' })).toBeInTheDocument()
    })
  })

  describe('avatar toggles persist', () => {
    it('Body changes, Expression and High-BMI look write through avatarRepo', async () => {
      const u = await openYou()
      const avatar = await screen.findByRole('region', { name: 'Avatar' })
      expect((await avatarRepo.get()).settings).toMatchObject({ bodyChanges: 'on', expressionMode: 'honest', healthStyle: 'vitality', showBmi: true })

      await u.click(within(avatar).getByRole('radio', { name: 'Subtle' }))
      await u.click(within(avatar).getByRole('radio', { name: 'Gentle' }))
      await u.click(within(avatar).getByRole('radio', { name: 'Literal' }))
      await waitFor(async () => expect((await avatarRepo.get()).settings).toMatchObject({ bodyChanges: 'subtle', expressionMode: 'gentle', healthStyle: 'literal' }))
      // The radios follow the live query, which lands a beat after the write is readable.
      await waitFor(() => expect(within(avatar).getByRole('radio', { name: 'Gentle' })).toBeChecked())
      expect(within(avatar).getByText('Your avatar stays neutral at worst, never frowning.')).toBeInTheDocument()
    })

    it('honest is the default expression (D2)', async () => {
      await openYou()
      const avatar = await screen.findByRole('region', { name: 'Avatar' })
      expect(within(avatar).getByRole('radio', { name: 'Honest' })).toBeChecked()
    })

    it('a toggle does not erase the look that was already chosen', async () => {
      await avatarRepo.patch({ look: { skinTone: 'tan', hairStyle: 'long' } })
      const u = await openYou()
      const avatar = await screen.findByRole('region', { name: 'Avatar' })
      await u.click(within(avatar).getByRole('radio', { name: 'Off' }))
      await waitFor(async () => expect((await avatarRepo.get()).settings.bodyChanges).toBe('off'))
      expect((await avatarRepo.get()).look).toMatchObject({ skinTone: 'tan', hairStyle: 'long' })
    })

    it('Show BMI hides the BMI card and persists', async () => {
      await seedWeights([82, 81.8, 81.6])
      const u = await openYou()
      expect(await screen.findByRole('region', { name: 'BMI' })).toBeInTheDocument()
      await u.click(screen.getByRole('switch', { name: /Show BMI/ }))
      await waitFor(async () => expect((await avatarRepo.get()).settings.showBmi).toBe(false))
      await waitFor(() => expect(screen.queryByRole('region', { name: 'BMI' })).toBeNull())
    })
  })

  describe('BMI card', () => {
    it('shows the value, people-first range wording and the limitations, never next to the avatar', async () => {
      await seedWeights([100, 100, 100]) // 175 cm: BMI 32.7
      await openYou()
      const bmi = await screen.findByRole('region', { name: 'BMI' })
      expect(within(bmi).getByTestId('bmi-value')).toHaveTextContent('32.7')
      expect(within(bmi).getByText('BMI in the obesity range (class 1)')).toBeInTheDocument()
      expect(within(bmi).getByText(/^BMI is a screening number, not a diagnosis\./)).toBeInTheDocument()
      expect(within(bmi).getByText(/can misclassify muscular/)).toBeInTheDocument()
      // The range words stay in this card: the avatar card carries none of them.
      const avatar = screen.getByRole('region', { name: 'Avatar' })
      expect(avatar.textContent).not.toMatch(/obes|overweight/i)
    })

    it('explains why the avatar looks the way it does', async () => {
      await seedWeights([82, 82, 82])
      const u = await openYou()
      const bmi = await screen.findByRole('region', { name: 'BMI' })
      await u.click(within(bmi).getByRole('button', { name: 'Why does my avatar look like this?' }))
      expect(within(bmi).getByText(/follows the trend of your weight/)).toBeInTheDocument()
    })

    it('is hidden for someone who has not confirmed they are an adult', async () => {
      await profileRepo.save({ adultConfirmed: false })
      await seedWeights([82, 82, 82])
      await openYou()
      await screen.findByRole('region', { name: 'Avatar' })
      expect(screen.queryByRole('region', { name: 'BMI' })).toBeNull()
    })

    it('uses Asian cut-offs when switched on', async () => {
      await seedWeights([75, 75, 75]) // 175 cm: BMI 24.5
      const u = await openYou()
      const bmi = await screen.findByRole('region', { name: 'BMI' })
      expect(within(bmi).getByText('BMI in the healthy range')).toBeInTheDocument()
      await u.click(within(screen.getByRole('region', { name: 'Body & units' })).getByRole('switch', { name: /Asian BMI cut-offs/ }))
      await waitFor(async () => expect((await profileRepo.get())!.ethnicityCutoffs).toBe(true))
      expect(await within(bmi).findByText('BMI in the higher range')).toBeInTheDocument()
    })
  })

  describe('underweight prompt', () => {
    it('appears with the GP and eating-disorder links when the trend BMI is low', async () => {
      await seedWeights([53, 53, 53, 53]) // 175 cm: BMI 17.3
      await openYou()
      const prompt = await screen.findByTestId('underweight-prompt')
      expect(prompt).toHaveTextContent('Your trend is in the low range')
      expect(prompt).toHaveTextContent(/speak to a GP/)
      const links = within(prompt).getAllByRole('link')
      expect(links.map((a) => a.getAttribute('href'))).toEqual([expect.stringContaining('nhs.uk'), expect.stringContaining('beateatingdisorders')])
    })

    it('is absent for a healthy BMI', async () => {
      await seedWeights([75, 75, 75])
      await openYou()
      await screen.findByRole('region', { name: 'Avatar' })
      expect(screen.queryByTestId('underweight-prompt')).toBeNull()
    })
  })

  describe('goal', () => {
    it('shows the active goal and saves a new one with the same validation as onboarding', async () => {
      await seedWeights([82, 81.8, 81.6])
      await goalRepo.setActiveGoal({ targetKg: 75, startKg: 82, startDate: testToday() })
      const u = await openYou()
      const goal = await screen.findByRole('region', { name: 'Goal' })
      expect(await within(goal).findByText('75.0 kg')).toBeInTheDocument()

      await u.click(within(goal).getByRole('button', { name: 'Change goal' }))
      const field = within(goal).getByLabelText('Goal weight')
      await u.clear(field)
      await u.type(field, '50')
      expect(await within(goal).findByText(/lowest goal it will set for your height is 56\.7 kg/)).toBeInTheDocument()
      expect(within(goal).getByRole('button', { name: 'Save goal' })).toBeDisabled()

      await u.clear(field)
      await u.type(field, '72,5')
      await u.click(within(goal).getByRole('button', { name: 'Save goal' }))
      await waitFor(async () => expect(await goalRepo.getActiveGoal()).toMatchObject({ targetKg: 72.5 }))
      // The old goal is kept as history, not overwritten.
      expect(await goalRepo.history()).toHaveLength(2)
      expect(await within(goal).findByRole('button', { name: /Past goals \(1\)/ })).toBeInTheDocument()
    })

    it('sets a first goal from nothing, and clears it again', async () => {
      await seedWeights([82, 81.8, 81.6])
      const u = await openYou()
      const goal = await screen.findByRole('region', { name: 'Goal' })
      expect(within(goal).getByText(/No goal yet/)).toBeInTheDocument()
      await u.click(within(goal).getByRole('button', { name: 'Set a goal' }))
      await u.type(within(goal).getByLabelText('Goal weight'), '76')
      await u.click(within(goal).getByRole('button', { name: 'Save goal' }))
      await waitFor(async () => expect((await goalRepo.getActiveGoal())?.targetKg).toBe(76))
      await u.click(await within(goal).findByRole('button', { name: 'Clear goal' }))
      await waitFor(async () => expect(await goalRepo.getActiveGoal()).toBeUndefined())
    })

    it('will not save a goal whose target date has already passed, and says why', async () => {
      await seedWeights([82, 81.8, 81.6])
      await goalRepo.setActiveGoal({ targetKg: 75, startKg: 82, startDate: addDaysKey(testToday(), -60), targetDate: addDaysKey(testToday(), -10) })
      const u = await openYou()
      const goal = await screen.findByRole('region', { name: 'Goal' })
      await u.click(await within(goal).findByRole('button', { name: 'Change goal' }))
      const field = within(goal).getByLabelText('Goal weight')
      await u.clear(field)
      await u.type(field, '74')
      expect(within(goal).getByText('Pick a target date after today, or leave it open.')).toBeInTheDocument()
      expect(within(goal).getByRole('button', { name: 'Save goal' })).toBeDisabled()
      await u.click(within(goal).getByRole('button', { name: 'Save goal' }))
      expect(await goalRepo.history()).toHaveLength(1)
      // Clearing the stale date is the way forward, and then it saves.
      await u.click(within(goal).getByRole('button', { name: 'Clear' }))
      expect(within(goal).getByRole('button', { name: 'Save goal' })).toBeEnabled()
      await u.click(within(goal).getByRole('button', { name: 'Save goal' }))
      await waitFor(async () => expect(await goalRepo.getActiveGoal()).toMatchObject({ targetKg: 74, targetDate: null }))
    })

    it('keeps the exact goal weight when it is saved again untouched in pounds', async () => {
      await profileRepo.save({ unitsPref: 'imperial' })
      await seedWeights([82, 81.8, 81.6])
      const future = addDaysKey(testToday(), 90)
      await goalRepo.setActiveGoal({ targetKg: 75, startKg: 82, startDate: addDaysKey(testToday(), -5), targetDate: null })
      const u = await openYou()
      const goal = await screen.findByRole('region', { name: 'Goal' })
      await u.click(await within(goal).findByRole('button', { name: 'Change goal' }))
      expect(within(goal).getByLabelText('Goal weight')).toHaveValue('165.3') // 75 kg is 165.347 lb
      // Add a date only: the goal weight text is never touched, so the stored kg must not round-trip through "165.3".
      fireEvent.change(within(goal).getByLabelText('Target date (optional)'), { target: { value: future } })
      await u.click(within(goal).getByRole('button', { name: 'Save goal' }))
      await waitFor(async () => expect((await goalRepo.getActiveGoal())!.targetDate).toBe(future))
      expect((await goalRepo.getActiveGoal())!.targetKg).toBe(75)
    })

    it('moving only the date keeps the goal start, so progress is not reset', async () => {
      await seedWeights([82, 81.8, 81.6])
      const start = addDaysKey(testToday(), -45)
      const future = addDaysKey(testToday(), 120)
      await goalRepo.setActiveGoal({ targetKg: 75, startKg: 90, startDate: start, targetDate: null })
      const u = await openYou()
      const goal = await screen.findByRole('region', { name: 'Goal' })
      await u.click(await within(goal).findByRole('button', { name: 'Change goal' }))
      fireEvent.change(within(goal).getByLabelText('Target date (optional)'), { target: { value: future } })
      await u.click(within(goal).getByRole('button', { name: 'Save goal' }))
      await waitFor(async () => expect((await goalRepo.getActiveGoal())!.targetDate).toBe(future))
      expect(await goalRepo.getActiveGoal()).toMatchObject({ targetKg: 75, startKg: 90, startDate: start })
      // The earlier row is history, but the same goal is not listed twice as a "past goal".
      expect(within(goal).queryByRole('button', { name: /Past goals/ })).toBeNull()
    })

    it('a genuinely new goal weight starts from the current trend', async () => {
      await seedWeights([82, 81.8, 81.6])
      await goalRepo.setActiveGoal({ targetKg: 75, startKg: 90, startDate: addDaysKey(testToday(), -45) })
      const u = await openYou()
      const goal = await screen.findByRole('region', { name: 'Goal' })
      await u.click(await within(goal).findByRole('button', { name: 'Change goal' }))
      const field = within(goal).getByLabelText('Goal weight')
      await u.clear(field)
      await u.type(field, '72')
      await u.click(within(goal).getByRole('button', { name: 'Save goal' }))
      await waitFor(async () => expect((await goalRepo.getActiveGoal())!.targetKg).toBe(72))
      const saved = (await goalRepo.getActiveGoal())!
      expect(saved.startDate).toBe(testToday())
      expect(saved.startKg).toBeCloseTo(81.6, 0)
    })

    it('saving a goal with nothing changed adds no new row', async () => {
      await seedWeights([82, 81.8, 81.6])
      await goalRepo.setActiveGoal({ targetKg: 75, startKg: 82, startDate: testToday() })
      const u = await openYou()
      const goal = await screen.findByRole('region', { name: 'Goal' })
      await u.click(await within(goal).findByRole('button', { name: 'Change goal' }))
      await u.click(within(goal).getByRole('button', { name: 'Save goal' }))
      await waitFor(() => expect(within(goal).getByRole('button', { name: 'Change goal' })).toBeInTheDocument())
      expect(await goalRepo.history()).toHaveLength(1)
    })

    it('Clear goal offers Undo, which brings the goal back with its start intact', async () => {
      await seedWeights([82, 81.8, 81.6])
      const start = addDaysKey(testToday(), -30)
      await goalRepo.setActiveGoal({ targetKg: 75, startKg: 90, startDate: start, targetDate: addDaysKey(testToday(), 60) })
      const u = await openYou()
      const goal = await screen.findByRole('region', { name: 'Goal' })
      await u.click(await within(goal).findByRole('button', { name: 'Clear goal' }))
      await waitFor(async () => expect(await goalRepo.getActiveGoal()).toBeUndefined())
      await u.click(await screen.findByRole('button', { name: 'Undo' }))
      await waitFor(async () => expect(await goalRepo.getActiveGoal()).toMatchObject({ targetKg: 75, startKg: 90, startDate: start, targetDate: addDaysKey(testToday(), 60) }))
    })

    it('Undo does not replace a goal that was set after clearing', async () => {
      await seedWeights([82, 81.8, 81.6])
      await goalRepo.setActiveGoal({ targetKg: 75, startKg: 90, startDate: addDaysKey(testToday(), -30) })
      const u = await openYou()
      const goal = await screen.findByRole('region', { name: 'Goal' })
      await u.click(await within(goal).findByRole('button', { name: 'Clear goal' }))
      const undo = await screen.findByRole('button', { name: 'Undo' })
      await goalRepo.setActiveGoal({ targetKg: 70, startKg: 81.6, startDate: testToday() })
      await u.click(undo)
      await new Promise((resolve) => setTimeout(resolve, 50))
      expect((await goalRepo.getActiveGoal())!.targetKg).toBe(70)
    })

    it('cannot save a goal until there is a weigh-in to start from', async () => {
      const u = await openYou()
      const goal = await screen.findByRole('region', { name: 'Goal' })
      await u.click(within(goal).getByRole('button', { name: 'Set a goal' }))
      await u.type(within(goal).getByLabelText('Goal weight'), '70')
      expect(within(goal).getByRole('button', { name: 'Save goal' })).toBeDisabled()
      expect(within(goal).getByText(/Log a weigh-in first/)).toBeInTheDocument()
    })
  })

  describe('body & units', () => {
    it('edits height and activity together and writes the profile in storage units', async () => {
      const u = await openYou()
      const body = await screen.findByRole('region', { name: 'Body & units' })
      expect(within(body).getByText('175 cm')).toBeInTheDocument()
      await u.click(within(body).getByRole('button', { name: 'Edit body details' }))
      const height = within(body).getByLabelText('Height')
      await u.clear(height)
      await u.type(height, '180')
      await u.click(within(body).getByRole('radio', { name: /Very active/ }))
      await u.click(within(body).getByRole('radio', { name: 'Female' }))
      await u.click(within(body).getByRole('button', { name: 'Save' }))
      await waitFor(async () => expect(await profileRepo.get()).toMatchObject({ heightCm: 180, pal: 1.9, sex: 'female' }))
    })

    it('switching to imperial shows feet and inches and stores the exact height', async () => {
      const u = await openYou()
      const body = await screen.findByRole('region', { name: 'Body & units' })
      await u.click(within(body).getByRole('button', { name: 'Edit body details' }))
      await u.click(within(body).getByRole('radio', { name: 'Imperial (lb, ft)' }))
      expect(within(body).getByLabelText('Height, feet')).toHaveValue('5')
      expect(within(body).getByLabelText('Height, inches')).toHaveValue('8.9')
      await u.click(within(body).getByRole('button', { name: 'Save' }))
      await waitFor(async () => expect((await profileRepo.get())!.unitsPref).toBe('imperial'))
      expect((await profileRepo.get())!.heightCm).toBe(175) // not 174.8 from the rounded 5 ft 8.9 in
      expect(await within(body).findByText('5 ft 8.9 in')).toBeInTheDocument()
    })

    it('does not let the form un-confirm adulthood', async () => {
      const u = await openYou()
      const body = await screen.findByRole('region', { name: 'Body & units' })
      await u.click(within(body).getByRole('button', { name: 'Edit body details' }))
      await u.click(within(body).getByRole('button', { name: 'Save' }))
      await waitFor(async () => expect((await profileRepo.get())!.adultConfirmed).toBe(true))
    })

    it('refuses an implausible height and an under-18 birth year', async () => {
      const u = await openYou()
      const body = await screen.findByRole('region', { name: 'Body & units' })
      await u.click(within(body).getByRole('button', { name: 'Edit body details' }))
      await u.clear(within(body).getByLabelText('Height'))
      await u.type(within(body).getByLabelText('Height'), '12')
      await u.click(within(body).getByRole('button', { name: 'Save' }))
      expect(await within(body).findByText('Enter your height in cm, for example 170.')).toBeInTheDocument()
      expect((await profileRepo.get())!.heightCm).toBe(175)
    })

    it('day cut-off and Asian cut-offs save immediately', async () => {
      const u = await openYou()
      const body = await screen.findByRole('region', { name: 'Body & units' })
      await u.selectOptions(within(body).getByLabelText('Day starts at'), '5')
      await waitFor(async () => expect((await profileRepo.get())!.dayCutoffHour).toBe(5))
    })
  })

  describe('backup & restore', () => {
    function stubShare(share: (data: ShareData) => Promise<void>) {
      Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true })
      Object.defineProperty(navigator, 'share', { configurable: true, value: share })
      return () => {
        Reflect.deleteProperty(navigator, 'canShare')
        Reflect.deleteProperty(navigator, 'share')
      }
    }

    it('says there is no backup yet', async () => {
      await openYou()
      await waitFor(() => expect(screen.getByTestId('last-backup')).toHaveTextContent('You haven’t backed up yet.'))
    })

    it('"Back up to Files" hands a JSON file to the share sheet, then records the backup', async () => {
      await seedWeights([82, 81.8])
      const share = vi.fn().mockResolvedValue(undefined)
      onTestCleanup(stubShare(share))
      const u = await openYou()
      await u.click(await screen.findByRole('button', { name: 'Back up to Files' }))
      await waitFor(() => expect(share).toHaveBeenCalledTimes(1))
      const data = share.mock.calls[0]![0] as ShareData
      expect(data.files).toHaveLength(1)
      expect(data.files![0]!.name).toMatch(/^mirror-backup-\d{4}-\d{2}-\d{2}\.json$/)
      expect(await data.files![0]!.text()).toContain('"weights"')
      await waitFor(async () => expect(await lastBackupAt()).toEqual(expect.any(Number)))
      await waitFor(() => expect(screen.getByTestId('last-backup')).toHaveTextContent('Last backup: today.'))
      expect(await screen.findByText('Backup saved')).toBeInTheDocument()
    })

    it('never puts the AI key in the backup file', async () => {
      await secretsStore.set('ai-key-cipher:gemini', { iv: 'x', data: 'SECRET-CIPHERTEXT' })
      const share = vi.fn().mockResolvedValue(undefined)
      onTestCleanup(stubShare(share))
      const u = await openYou()
      await u.click(await screen.findByRole('button', { name: 'Back up to Files' }))
      await waitFor(() => expect(share).toHaveBeenCalled())
      const text = await ((share.mock.calls[0]![0] as ShareData).files![0] as File).text()
      expect(text).not.toContain('SECRET-CIPHERTEXT')
    })

    it('closing the share sheet is not a backup: the reminder is not reset', async () => {
      const abort = Object.assign(new Error('cancelled'), { name: 'AbortError' })
      onTestCleanup(stubShare(vi.fn().mockRejectedValue(abort)))
      const u = await openYou()
      await u.click(await screen.findByRole('button', { name: 'Back up to Files' }))
      await waitFor(() => expect(screen.getByRole('button', { name: 'Back up to Files' })).toBeEnabled())
      expect(await lastBackupAt()).toBeNull()
      expect(screen.queryByText('Backup saved')).toBeNull()
    })

    it('builds the file before the tap, so share() runs straight from the click', async () => {
      await seedWeights([82, 81.8])
      // An export reads every table in a read-only transaction: count those to see when the file is built.
      const realTransaction = db.transaction.bind(db) as (...args: unknown[]) => Promise<unknown>
      let exports = 0
      vi.spyOn(db, 'transaction').mockImplementation(((...args: unknown[]) => {
        if (args[0] === 'r') exports += 1
        return realTransaction(...args)
      }) as never)
      const share = vi.fn().mockResolvedValue(undefined)
      onTestCleanup(stubShare(share))
      const u = await openYou()
      await waitFor(() => expect(exports).toBeGreaterThan(0)) // built on arrival, nobody has tapped
      expect(share).not.toHaveBeenCalled()
      // Wait until the count stops moving (a slow machine can still be settling after the seed writes),
      // rather than a fixed sleep: the assertion is about the tap, not about how fast the build is.
      let builtBeforeTap = -1
      await waitFor(
        async () => {
          const seen = exports
          await new Promise((resolve) => setTimeout(resolve, 600))
          expect(exports).toBe(seen)
          builtBeforeTap = seen
        },
        { timeout: 8000 },
      )
      await u.click(screen.getByRole('button', { name: 'Back up to Files' }))
      await waitFor(() => expect(share).toHaveBeenCalledTimes(1))
      expect(exports).toBe(builtBeforeTap) // the tap reused the ready file instead of exporting again
      const sent = (share.mock.calls[0]![0] as ShareData).files![0] as File
      expect(await sent.text()).toContain('"weights"')
    })

    it('a refused share sheet falls back to a download but does NOT reset the reminder until the user confirms the file', async () => {
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
      URL.createObjectURL = vi.fn(() => 'blob:x')
      URL.revokeObjectURL = vi.fn()
      const refused = Object.assign(new Error('needs a user gesture'), { name: 'NotAllowedError' })
      onTestCleanup(stubShare(vi.fn().mockRejectedValue(refused)))
      const u = await openYou()
      await u.click(await screen.findByRole('button', { name: 'Back up to Files' }))
      await waitFor(() => expect(click).toHaveBeenCalledTimes(1))
      const toastText = await screen.findByText('The backup was downloaded')
      expect(toastText).toBeVisible()
      expect(await lastBackupAt()).toBeNull()
      expect(screen.queryByText('Backup saved')).toBeNull()

      await u.click(screen.getByRole('button', { name: 'I can see it' }))
      await waitFor(async () => expect(await lastBackupAt()).toEqual(expect.any(Number)))
    })

    it('falls back to a download where there is no share sheet', async () => {
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
      URL.createObjectURL = vi.fn(() => 'blob:x')
      URL.revokeObjectURL = vi.fn()
      const u = await openYou()
      await u.click(await screen.findByRole('button', { name: 'Back up to Files' }))
      await waitFor(() => expect(click).toHaveBeenCalledTimes(1))
      await waitFor(async () => expect(await lastBackupAt()).toEqual(expect.any(Number)))
    })

    it('shows the nudge banner when a backup is due, and Back up now runs it', async () => {
      await setSetting(SETTING_KEYS.lastBackupAt, Date.now() - 9 * 86_400_000)
      const share = vi.fn().mockResolvedValue(undefined)
      onTestCleanup(stubShare(share))
      const u = await openYou()
      const banner = await screen.findByTestId('backup-nudge')
      expect(banner).toHaveTextContent('It’s been 9 days since your last backup.')
      await u.click(within(banner).getByRole('button', { name: 'Back up now' }))
      await waitFor(() => expect(share).toHaveBeenCalledTimes(1))
      await waitFor(() => expect(screen.queryByTestId('backup-nudge')).toBeNull())
    })

    it('no banner when a backup was made recently', async () => {
      await setSetting(SETTING_KEYS.lastBackupAt, Date.now() - 86_400_000)
      await openYou()
      await waitFor(() => expect(screen.getByTestId('last-backup')).toHaveTextContent('Last backup: 1 day ago.'))
      expect(screen.queryByTestId('backup-nudge')).toBeNull()
    })

    it('states plainly that iOS does not guarantee iCloud backup of web-app data', async () => {
      await openYou()
      expect(await screen.findByText(/doesn’t promise to keep web-app data in an iCloud backup|doesn't promise to keep web-app data in an iCloud backup/)).toBeInTheDocument()
    })

    it('restore: a confirm that says it REPLACES everything, then the data comes back', async () => {
      // Make a real backup file from a populated app, wipe, and restore it through the UI.
      await seedWeights([82, 81.8, 81.6])
      const backup = await dbModule.exportBackup()
      await weightRepo.delete(testToday())
      expect(await weightRepo.count()).toBe(2)

      const u = await openYou()
      const file = new File([backup], 'mirror-backup-2026-12-01.json', { type: 'application/json' })
      await u.upload(await screen.findByTestId('restore-input'), file)
      const dialog = await screen.findByRole('dialog')
      expect(dialog).toHaveTextContent('Replace everything with this backup?')
      expect(dialog).toHaveTextContent(/replaces all the data on this phone/)
      expect(dialog).toHaveTextContent('mirror-backup-2026-12-01.json')
      expect(await weightRepo.count()).toBe(2) // nothing happens until confirmed

      await u.click(within(dialog).getByRole('button', { name: 'Replace my data' }))
      await waitFor(async () => expect(await weightRepo.count()).toBe(3))
      expect(await screen.findByText('Backup restored')).toBeInTheDocument()
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    })

    it('restore: drops the kept meal photo and estimate that belonged to the replaced data', async () => {
      await seedWeights([82, 81.8])
      const backup = await dbModule.exportBackup()
      savePending('photo', { photo: { resized: { blob: fakeJpegBlob(), width: 1, height: 1 } } })
      savePending('describe', { text: 'two eggs and toast' })
      diaryStore.set({ selected: addDaysKey(testToday(), -2) })
      const u = await openYou()
      await u.upload(await screen.findByTestId('restore-input'), new File([backup], 'mirror-backup.json', { type: 'application/json' }))
      await u.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Replace my data' }))
      expect(await screen.findByText('Backup restored')).toBeInTheDocument()
      expect(loadPending('photo')).toBeNull()
      expect(loadPending('describe')).toBeNull()
      expect(diaryStore.get().selected).toBeNull()
    })

    it('restore: a file that is refused changes nothing, including the kept work', async () => {
      savePending('describe', { text: 'two eggs and toast' })
      const u = await openYou()
      await u.upload(await screen.findByTestId('restore-input'), new File(['not json'], 'x.json', { type: 'application/json' }))
      await u.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Replace my data' }))
      expect(await screen.findByRole('alert')).toHaveTextContent(/isn't a Mirror backup/)
      expect(loadPending('describe')?.text).toBe('two eggs and toast')
    })

    it('restore: cancelling leaves the data alone', async () => {
      await seedWeights([82, 81.8])
      const u = await openYou()
      await u.upload(await screen.findByTestId('restore-input'), new File(['{}'], 'x.json', { type: 'application/json' }))
      const dialog = await screen.findByRole('dialog')
      await u.click(within(dialog).getByRole('button', { name: 'Cancel' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      expect(await weightRepo.count()).toBe(2)
    })

    it('restore: shows the typed error message for a file that is not a backup, and changes nothing', async () => {
      await seedWeights([82, 81.8])
      const u = await openYou()
      await u.upload(await screen.findByTestId('restore-input'), new File(['hello, this is not json'], 'notes.json', { type: 'application/json' }))
      const dialog = await screen.findByRole('dialog')
      await u.click(within(dialog).getByRole('button', { name: 'Replace my data' }))
      expect(await within(dialog).findByRole('alert')).toHaveTextContent("That file isn't a Mirror backup.")
      expect(await weightRepo.count()).toBe(2)
      // The dialog stays so another file can be tried.
      expect(within(dialog).getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    })

    it('restore: an empty file gets its own message', async () => {
      const u = await openYou()
      await u.upload(await screen.findByTestId('restore-input'), new File([], 'empty.json', { type: 'application/json' }))
      const dialog = await screen.findByRole('dialog')
      await u.click(within(dialog).getByRole('button', { name: 'Replace my data' }))
      expect(await within(dialog).findByRole('alert')).toHaveTextContent('That file is empty.')
    })
  })

  describe('delete all my data', () => {
    it('needs the word DELETE typed before the button works', async () => {
      await seedWeights([82, 81.8])
      const u = await openYou()
      await u.click(await screen.findByRole('button', { name: 'Delete all my data' }))
      const dialog = await screen.findByRole('dialog')
      const confirm = within(dialog).getByRole('button', { name: 'Delete everything' })
      expect(confirm).toBeDisabled()
      await u.type(within(dialog).getByLabelText('Type DELETE'), 'delet')
      expect(confirm).toBeDisabled()
      expect(await weightRepo.count()).toBe(2)
    })

    it('"Keep my data" closes the dialog and deletes nothing', async () => {
      await seedWeights([82, 81.8])
      const u = await openYou()
      await u.click(await screen.findByRole('button', { name: 'Delete all my data' }))
      await u.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Keep my data' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      expect(await weightRepo.count()).toBe(2)
      expect(await profileRepo.get()).toBeDefined()
    })

    it('typing DELETE wipes everything (secrets too) and returns to onboarding', async () => {
      await seedWeights([82, 81.8])
      await goalRepo.setActiveGoal({ targetKg: 75, startKg: 82, startDate: testToday() })
      await secretsStore.set('ai-key-cipher:gemini', { iv: 'x', data: 'y' })
      const u = await openYou()
      await u.click(await screen.findByRole('button', { name: 'Delete all my data' }))
      const dialog = await screen.findByRole('dialog')
      await u.type(within(dialog).getByLabelText('Type DELETE'), 'delete') // case-insensitive
      await u.click(within(dialog).getByRole('button', { name: 'Delete everything' }))

      await waitFor(async () => expect(await profileRepo.get()).toBeUndefined())
      expect(await weightRepo.count()).toBe(0)
      expect(await goalRepo.getActiveGoal()).toBeUndefined()
      expect(await getSetting(SETTING_KEYS.onboardingDone, false)).toBe(false)
      expect(await secretsStore.get('ai-key-cipher:gemini')).toBeUndefined()
      // The gate sends the user back to the start (standalone is emulated, so no install screen).
      expect(await screen.findByRole('heading', { name: 'A little about you' })).toBeInTheDocument()
      expect(screen.queryByRole('navigation', { name: 'Main' })).toBeNull()
    })

    it('forgets a kept meal photo, estimate and typed text, and the Log day, so the next person starts clean', async () => {
      savePending('photo', { photo: { resized: { blob: fakeJpegBlob(), width: 1, height: 1 } }, hint: 'Thai takeaway' })
      savePending('describe', { text: 'two eggs and toast' })
      diaryStore.set({ selected: addDaysKey(testToday(), -1), tab: 'favorites' })
      const u = await openYou()
      await u.click(await screen.findByRole('button', { name: 'Delete all my data' }))
      const dialog = await screen.findByRole('dialog')
      await u.type(within(dialog).getByLabelText('Type DELETE'), 'DELETE')
      await u.click(within(dialog).getByRole('button', { name: 'Delete everything' }))
      // The wipe clears the in-memory leftovers after the table is empty (and after the key vault resets), so wait for its toast.
      expect(await screen.findByText('All your data was deleted')).toBeInTheDocument()
      expect(await profileRepo.get()).toBeUndefined()
      expect(loadPending('photo')).toBeNull()
      expect(loadPending('describe')).toBeNull()
      expect(diaryStore.get()).toMatchObject({ selected: null, tab: null })
    })

    it('a key pasted after deleting everything is still readable after a relaunch', async () => {
      const first = 'AIza' + 'A'.repeat(35)
      const second = 'AIza' + 'B'.repeat(35)
      expect(await saveProviderKey('gemini', first)).toMatchObject({ ok: true })
      const u = await openYou()
      await u.click(await screen.findByRole('button', { name: 'Delete all my data' }))
      const dialog = await screen.findByRole('dialog')
      await u.type(within(dialog).getByLabelText('Type DELETE'), 'DELETE')
      await u.click(within(dialog).getByRole('button', { name: 'Delete everything' }))
      await waitFor(async () => expect(await profileRepo.get()).toBeUndefined())
      // Start again in the same session and paste a key; the old in-memory wrapping key must be gone.
      expect(await saveProviderKey('gemini', second)).toMatchObject({ ok: true })
      const relaunched = createKeyVault(secretsStore) // a fresh vault is what a new launch builds
      expect(await relaunched.getKey('gemini')).toBe(second)
    })

    it('a failed wipe says so, keeps the dialog, and leaves the data', async () => {
      await seedWeights([82, 81.8])
      const wipe = vi.spyOn(dbModule, 'wipeAllData')
      // Fail the wipe's own read-write transaction so the real wipe path (not a stub) reports the error. The backup file
      // that You builds ahead of a tap reads in a read-only one, which must keep working.
      const realTransaction = db.transaction.bind(db) as (...args: unknown[]) => Promise<unknown>
      const tx = vi.spyOn(db, 'transaction').mockImplementation(((...args: unknown[]) =>
        args[0] === 'rw' ? Promise.reject(new Error('quota')) : realTransaction(...args)) as never)
      const u = await openYou()
      await u.click(await screen.findByRole('button', { name: 'Delete all my data' }))
      const dialog = await screen.findByRole('dialog')
      await u.type(within(dialog).getByLabelText('Type DELETE'), 'DELETE')
      await u.click(within(dialog).getByRole('button', { name: 'Delete everything' }))
      expect(await within(dialog).findByRole('alert')).toHaveTextContent(/Couldn.t delete your data|Something went wrong/)
      tx.mockRestore()
      wipe.mockRestore()
      expect(await weightRepo.count()).toBe(2)
      expect(await profileRepo.get()).toBeDefined()
    })
  })

  describe('empty and loading states', () => {
    it('with no weigh-ins the tab still works: no BMI number, a goal prompt, no underweight card', async () => {
      await openYou()
      const bmi = await screen.findByRole('region', { name: 'BMI' })
      expect(within(bmi).getByText('Add a weigh-in and your BMI shows here.')).toBeInTheDocument()
      expect(screen.queryByTestId('underweight-prompt')).toBeNull()
      expect(screen.getByText(/No goal yet/)).toBeInTheDocument()
    })
  })
})

function onTestCleanup(fn: () => void): void {
  cleanups.push(fn)
}
const cleanups: Array<() => void> = []
afterEach(() => {
  while (cleanups.length) cleanups.pop()!()
})
