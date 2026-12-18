import 'fake-indexeddb/auto'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { deleteSetting, exportBackup, getSetting, goalRepo, profileRepo, SETTING_KEYS, setSetting, weightRepo, wipeAllData, type MirrorDB } from '@/db'
import { closeSheet, sheetStore } from '@/app/sheets'
import { KG_PER_LB } from '@/domain'
import { cleanupApp, mockStandalone, renderApp, restoreMatchMedia, testToday } from '@/features/settings/testApp'
import { disposeDb, installJsdomBlobPolyfill, useFreshAppDb } from '@/test/db'

installJsdomBlobPolyfill()

let db: MirrorDB
beforeEach(async () => {
  db = await useFreshAppDb()
  sessionStorage.clear()
})
afterEach(async () => {
  cleanupApp()
  restoreMatchMedia()
  await disposeDb(db)
})

const user = () => userEvent.setup()

/** Step 0 with metric units, a height and the adult box ticked, ready for Next. */
async function fillAbout(u: ReturnType<typeof user>, height = '175') {
  await screen.findByRole('heading', { name: 'A little about you' })
  await u.click(screen.getByRole('radio', { name: 'Metric (kg, cm)' }))
  await u.type(screen.getByLabelText('Height'), height)
  await u.click(screen.getByRole('checkbox', { name: /18 or older/ }))
}

describe('install gate', () => {
  it('shows in a browser tab, explains the steps, and says plainly that data will not carry over', async () => {
    mockStandalone(false)
    await renderApp()
    expect(await screen.findByRole('heading', { name: 'Add Mirror to your Home Screen' })).toBeInTheDocument()
    const steps = within(screen.getByRole('list', { name: 'Steps' })).getAllByRole('listitem')
    expect(steps.map((li) => li.textContent)).toEqual([
      expect.stringContaining('Tap Share'),
      expect.stringContaining('Add to Home Screen'),
      expect.stringContaining('Open as Web App'),
      expect.stringContaining('Open Mirror from its icon'),
    ])
    expect(screen.getByText(/won't carry over to the app on your Home Screen/)).toBeInTheDocument()
  })

  it('"Continue in the browser anyway" moves on to step one and remembers the choice for the session', async () => {
    mockStandalone(false)
    await renderApp()
    await user().click(await screen.findByRole('button', { name: 'Continue in the browser anyway' }))
    expect(await screen.findByRole('heading', { name: 'A little about you' })).toBeInTheDocument()
    expect(sessionStorage.getItem('mirror:install-gate-skipped')).toBe('1')
  })

  it('is skipped entirely when launched from the Home Screen', async () => {
    mockStandalone(true)
    await renderApp()
    expect(await screen.findByRole('heading', { name: 'A little about you' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Add Mirror to your Home Screen' })).toBeNull()
  })
})

describe('onboarding steps', () => {
  beforeEach(() => mockStandalone(true))
  afterEach(() => closeSheet())

  it('happy path writes the profile, first weigh-in, goal and the done flag', async () => {
    const u = user()
    await renderApp()
    await fillAbout(u)
    await u.click(screen.getByRole('radio', { name: 'Female' }))
    await u.type(screen.getByLabelText('Birth year (optional)'), '1990')
    await u.click(screen.getByRole('radio', { name: /Moderately active/ }))
    await u.type(screen.getByLabelText('What should we call you? (optional)'), 'Sam')
    await u.click(screen.getByRole('button', { name: 'Next' }))

    await screen.findByRole('heading', { name: 'Your weight and goal' })
    await u.type(screen.getByLabelText('Your weight today'), '82.5')
    await u.type(screen.getByLabelText('Goal weight'), '72')
    // A preview of the daily target appears for a confirmed adult.
    expect(await screen.findByTestId('target-preview')).toHaveTextContent(/kcal a day/)
    await u.click(screen.getByRole('button', { name: 'Next' }))

    await screen.findByRole('heading', { name: 'Meet your avatar' })
    expect(screen.getByText('You can change the look any time.')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /avatar/i })).toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Start tracking' }))

    await waitFor(async () => expect(await getSetting(SETTING_KEYS.onboardingDone, false)).toBe(true))
    const profile = await profileRepo.get()
    expect(profile).toMatchObject({ heightCm: 175, sex: 'female', birthYear: 1990, pal: 1.7, unitsPref: 'metric', adultConfirmed: true, displayName: 'Sam' })
    const today = testToday()
    expect(await weightRepo.getByDay(today)).toMatchObject({ kg: 82.5 })
    expect(await goalRepo.getActiveGoal()).toMatchObject({ targetKg: 72, startKg: 82.5, startDate: today, targetDate: null })
    // The app is now on the tabs.
    expect(await screen.findByRole('navigation', { name: 'Main' })).toBeInTheDocument()
  })

  it('"Adjust body shape" finishes setup and opens the editor on the Body tab; "Start and edit my look" on Look', async () => {
    const u = user()
    await renderApp()
    await fillAbout(u)
    await u.click(screen.getByRole('button', { name: 'Next' }))
    await u.type(await screen.findByLabelText('Your weight today'), '80')
    await u.click(screen.getByRole('button', { name: 'Next' }))
    await screen.findByRole('heading', { name: 'Meet your avatar' })
    await u.click(screen.getByRole('button', { name: 'Adjust body shape' }))
    await waitFor(() => expect(sheetStore.get().current).toEqual({ kind: 'avatar-editor', tab: 'body' }))
    await waitFor(async () => expect(await getSetting(SETTING_KEYS.onboardingDone, false)).toBe(true))
    expect(await screen.findByRole('tab', { name: 'Body', selected: true })).toBeInTheDocument()
  })

  it('asks the browser for persistent storage when running as an installed app', async () => {
    const persist = vi.fn().mockResolvedValue(true)
    const hadStorage = Object.getOwnPropertyDescriptor(navigator, 'storage')
    Object.defineProperty(navigator, 'storage', { configurable: true, value: { persist, persisted: vi.fn().mockResolvedValue(false), estimate: vi.fn() } })
    // jsdom has no StorageManager; put things back so this stub can't leak into other tests.
    onTestFinished(() => {
      if (hadStorage) Object.defineProperty(navigator, 'storage', hadStorage)
      else Reflect.deleteProperty(navigator, 'storage')
    })
    const u = user()
    await renderApp()
    await fillAbout(u)
    await u.click(screen.getByRole('button', { name: 'Next' }))
    await u.type(await screen.findByLabelText('Your weight today'), '80')
    await u.click(screen.getByRole('button', { name: 'Next' }))
    await u.click(await screen.findByRole('button', { name: 'Start tracking' }))
    await waitFor(() => expect(persist).toHaveBeenCalled())
  })

  it('does not ask for persistent storage from a plain browser tab (it would just be denied)', async () => {
    mockStandalone(false)
    const persist = vi.fn().mockResolvedValue(true)
    const hadStorage = Object.getOwnPropertyDescriptor(navigator, 'storage')
    Object.defineProperty(navigator, 'storage', { configurable: true, value: { persist, persisted: vi.fn().mockResolvedValue(false), estimate: vi.fn() } })
    onTestFinished(() => {
      if (hadStorage) Object.defineProperty(navigator, 'storage', hadStorage)
      else Reflect.deleteProperty(navigator, 'storage')
    })
    const u = user()
    await renderApp()
    await u.click(await screen.findByRole('button', { name: 'Continue in the browser anyway' }))
    await fillAbout(u)
    await u.click(screen.getByRole('button', { name: 'Next' }))
    await u.type(await screen.findByLabelText('Your weight today'), '80')
    await u.click(screen.getByRole('button', { name: 'Next' }))
    await u.click(await screen.findByRole('button', { name: 'Start tracking' }))
    await waitFor(async () => expect(await getSetting(SETTING_KEYS.onboardingDone, false)).toBe(true))
    expect(persist).not.toHaveBeenCalled()
  })

  it('will not continue without the 18+ confirmation, and writes nothing', async () => {
    const u = user()
    await renderApp()
    await screen.findByRole('heading', { name: 'A little about you' })
    await u.click(screen.getByRole('radio', { name: 'Metric (kg, cm)' }))
    await u.type(screen.getByLabelText('Height'), '175')
    await u.click(screen.getByRole('button', { name: 'Next' }))
    expect(await screen.findByText('Please confirm this to continue.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'A little about you' })).toBeInTheDocument()
    expect(await profileRepo.get()).toBeUndefined()
    // The general-wellness disclaimer sits next to the confirmation.
    expect(screen.getByText(/not medical advice/)).toBeInTheDocument()
  })

  it('will not continue without a height', async () => {
    const u = user()
    await renderApp()
    await screen.findByRole('heading', { name: 'A little about you' })
    await u.click(screen.getByRole('radio', { name: 'Metric (kg, cm)' }))
    await u.click(screen.getByRole('checkbox', { name: /18 or older/ }))
    await u.click(screen.getByRole('button', { name: 'Next' }))
    expect(await screen.findByText('Enter your height in cm, for example 170.')).toBeInTheDocument()
  })

  it('refuses a birth year that makes the user under 18', async () => {
    const u = user()
    await renderApp()
    await fillAbout(u)
    await u.type(screen.getByLabelText('Birth year (optional)'), String(new Date().getFullYear() - 10))
    await u.click(screen.getByRole('button', { name: 'Next' }))
    expect(await screen.findByText(/made for adults 18 and over/)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'A little about you' })).toBeInTheDocument()
  })

  it('needs a current weight, and says what range is accepted', async () => {
    const u = user()
    await renderApp()
    await fillAbout(u)
    await u.click(screen.getByRole('button', { name: 'Next' }))
    await screen.findByRole('heading', { name: 'Your weight and goal' })
    await u.click(screen.getByRole('button', { name: 'Next' }))
    expect(await screen.findByText('Enter a weight between 20 and 650 kg.')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Meet your avatar' })).toBeNull()
  })

  it('refuses a goal below BMI 18.5 and shows the minimum rounded UP, so the number it shows is accepted', async () => {
    const u = user()
    await renderApp()
    await fillAbout(u, '175')
    await u.click(screen.getByRole('button', { name: 'Next' }))
    await u.type(await screen.findByLabelText('Your weight today'), '70')
    await u.type(screen.getByLabelText('Goal weight'), '50')
    // 18.5 x 1.75^2 = 56.656 kg: the minimum is shown as 56.7, never 56.6.
    expect(await screen.findByText(/lowest goal it will set for your height is 56\.7 kg/)).toBeInTheDocument()
    await u.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.queryByRole('heading', { name: 'Meet your avatar' })).toBeNull()
    expect(screen.queryByTestId('target-preview')).toBeNull()

    // Typing the minimum itself clears the refusal and the flow moves on.
    const goal = screen.getByLabelText('Goal weight')
    await u.clear(goal)
    await u.type(goal, '56.7')
    await waitFor(() => expect(screen.queryByText(/lowest goal it will set/)).toBeNull())
    await u.click(screen.getByRole('button', { name: 'Next' }))
    expect(await screen.findByRole('heading', { name: 'Meet your avatar' })).toBeInTheDocument()
  })

  it('the goal is skippable: no goal row is written, onboarding still completes', async () => {
    const u = user()
    await renderApp()
    await fillAbout(u)
    await u.click(screen.getByRole('button', { name: 'Next' }))
    await u.type(await screen.findByLabelText('Your weight today'), '80')
    await u.click(screen.getByRole('button', { name: 'Next' }))
    await u.click(await screen.findByRole('button', { name: 'Start tracking' }))
    await waitFor(async () => expect(await getSetting(SETTING_KEYS.onboardingDone, false)).toBe(true))
    expect(await goalRepo.getActiveGoal()).toBeUndefined()
    expect(await weightRepo.count()).toBe(1)
  })

  it('a target date with no goal weight is flagged rather than silently dropped', async () => {
    const u = user()
    await renderApp()
    await fillAbout(u)
    await u.click(screen.getByRole('button', { name: 'Next' }))
    await u.type(await screen.findByLabelText('Your weight today'), '80')
    const date = screen.getByLabelText('Target date (optional)')
    await u.type(date, '2099-01-01')
    await u.click(screen.getByRole('button', { name: 'Next' }))
    expect(await screen.findByText(/Add a goal weight to go with that date/)).toBeInTheDocument()
  })

  it('warns when a target date needs more than a kilo a week', async () => {
    const u = user()
    await renderApp()
    await fillAbout(u)
    await u.click(screen.getByRole('button', { name: 'Next' }))
    await u.type(await screen.findByLabelText('Your weight today'), '90')
    await u.type(screen.getByLabelText('Goal weight'), '70')
    const soon = new Date()
    soon.setDate(soon.getDate() + 14)
    const key = `${soon.getFullYear()}-${String(soon.getMonth() + 1).padStart(2, '0')}-${String(soon.getDate()).padStart(2, '0')}`
    await u.type(screen.getByLabelText('Target date (optional)'), key)
    expect(await screen.findByText(/capped at 1 kg a week/)).toBeInTheDocument()
  })

  it('imperial: feet, inches and pounds are stored as exact cm and kg', async () => {
    const u = user()
    await renderApp()
    await screen.findByRole('heading', { name: 'A little about you' })
    await u.click(screen.getByRole('radio', { name: 'Imperial (lb, ft)' }))
    await u.type(screen.getByLabelText('Height, feet'), '5')
    await u.type(screen.getByLabelText('Height, inches'), '9')
    await u.click(screen.getByRole('checkbox', { name: /18 or older/ }))
    await u.click(screen.getByRole('button', { name: 'Next' }))
    await u.type(await screen.findByLabelText('Your weight today'), '176,4')
    await u.click(screen.getByRole('button', { name: 'Next' }))
    await u.click(await screen.findByRole('button', { name: 'Start tracking' }))
    await waitFor(async () => expect(await getSetting(SETTING_KEYS.onboardingDone, false)).toBe(true))
    expect((await profileRepo.get())!.heightCm).toBeCloseTo(175.26, 5)
    expect((await profileRepo.get())!.unitsPref).toBe('imperial')
    expect((await weightRepo.getByDay(testToday()))!.kg).toBeCloseTo(176.4 * KG_PER_LB, 8)
  })

  it('switching units on step one converts the typed height without drifting', async () => {
    const u = user()
    await renderApp()
    await screen.findByRole('heading', { name: 'A little about you' })
    await u.click(screen.getByRole('radio', { name: 'Metric (kg, cm)' }))
    await u.type(screen.getByLabelText('Height'), '170')
    await u.click(screen.getByRole('radio', { name: 'Imperial (lb, ft)' }))
    expect(screen.getByLabelText('Height, feet')).toHaveValue('5')
    expect(screen.getByLabelText('Height, inches')).toHaveValue('6.9')
    await u.click(screen.getByRole('radio', { name: 'Metric (kg, cm)' }))
    expect(screen.getByLabelText('Height')).toHaveValue('170')
  })

  it('Back keeps what was typed', async () => {
    const u = user()
    await renderApp()
    await fillAbout(u, '181')
    await u.click(screen.getByRole('button', { name: 'Next' }))
    await screen.findByRole('heading', { name: 'Your weight and goal' })
    await u.click(screen.getByRole('button', { name: 'Back' }))
    expect(await screen.findByLabelText('Height')).toHaveValue('181')
    expect(screen.getByRole('checkbox', { name: /18 or older/ })).toBeChecked()
  })

  it('shows the underweight support prompt on the weight step when the typed weight is low, never a diagnosis', async () => {
    const u = user()
    await renderApp()
    await fillAbout(u, '175')
    await u.click(screen.getByRole('button', { name: 'Next' }))
    await u.type(await screen.findByLabelText('Your weight today'), '52')
    const prompt = await screen.findByTestId('underweight-prompt')
    expect(prompt).toHaveTextContent('Your trend is in the low range')
    expect(within(prompt).getAllByRole('link').length).toBeGreaterThanOrEqual(2)
  })

  it('a failing save shows a friendly message and lets the user try again', async () => {
    const u = user()
    await renderApp()
    await fillAbout(u)
    await u.click(screen.getByRole('button', { name: 'Next' }))
    await u.type(await screen.findByLabelText('Your weight today'), '80')
    await u.click(screen.getByRole('button', { name: 'Next' }))
    const spy = vi.spyOn(profileRepo, 'save').mockRejectedValueOnce(new Error('boom'))
    await u.click(await screen.findByRole('button', { name: 'Start tracking' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("That didn't save. Please try again.")
    expect(await getSetting(SETTING_KEYS.onboardingDone, false)).toBe(false)
    spy.mockRestore()
    await u.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(async () => expect(await getSetting(SETTING_KEYS.onboardingDone, false)).toBe(true))
  })
})

describe('restore from a backup', () => {
  beforeEach(() => mockStandalone(true))

  /** A real backup of a set-up app, then an empty phone: exactly the new-iPhone migration. */
  async function backupThenWipe(options: { withDoneFlag: boolean }): Promise<File> {
    await profileRepo.save({ heightCm: 172, unitsPref: 'metric', adultConfirmed: true })
    await weightRepo.upsert({ date: testToday(), kg: 83.4 })
    await goalRepo.setActiveGoal({ targetKg: 74, startKg: 83.4, startDate: testToday() })
    if (options.withDoneFlag) await setSetting(SETTING_KEYS.onboardingDone, true)
    else await deleteSetting(SETTING_KEYS.onboardingDone)
    const file = new File([await exportBackup()], 'mirror-backup-2026-12-01.json', { type: 'application/json' })
    await wipeAllData()
    return file
  }

  it('is offered on the first step, so a new phone can skip the questions', async () => {
    await renderApp()
    expect(await screen.findByRole('button', { name: 'Restore from a backup' })).toBeInTheDocument()
  })

  it('is not in the way on the later steps', async () => {
    const u = user()
    await renderApp()
    await fillAbout(u)
    await u.click(screen.getByRole('button', { name: 'Next' }))
    await screen.findByRole('heading', { name: 'Your weight and goal' })
    expect(screen.queryByRole('button', { name: 'Restore from a backup' })).toBeNull()
  })

  it('confirms the replace, then brings the data back and opens the app', async () => {
    const file = await backupThenWipe({ withDoneFlag: true })
    const u = user()
    await renderApp()
    await screen.findByRole('heading', { name: 'A little about you' })
    await u.upload(screen.getByTestId('restore-input'), file)
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Replace everything with this backup?')
    expect(await weightRepo.count()).toBe(0) // nothing happens until confirmed
    await u.click(within(dialog).getByRole('button', { name: 'Replace my data' }))

    expect(await screen.findByRole('navigation', { name: 'Main' })).toBeInTheDocument()
    expect(await weightRepo.getByDay(testToday())).toMatchObject({ kg: 83.4 })
    expect(await profileRepo.get()).toMatchObject({ heightCm: 172 })
    expect(await goalRepo.getActiveGoal()).toMatchObject({ targetKg: 74 })
    expect(await getSetting(SETTING_KEYS.onboardingDone, false)).toBe(true)
  })

  it('a backup taken before setup was finished still opens the app once it has a profile', async () => {
    const file = await backupThenWipe({ withDoneFlag: false })
    const u = user()
    await renderApp()
    await screen.findByRole('heading', { name: 'A little about you' })
    await u.upload(screen.getByTestId('restore-input'), file)
    await u.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Replace my data' }))
    expect(await screen.findByRole('navigation', { name: 'Main' })).toBeInTheDocument()
    expect(await getSetting(SETTING_KEYS.onboardingDone, false)).toBe(true)
  })

  it('a file that is not a backup says so, changes nothing, and leaves setup where it was', async () => {
    const u = user()
    await renderApp()
    await screen.findByRole('heading', { name: 'A little about you' })
    await u.upload(screen.getByTestId('restore-input'), new File(['hello, this is not json'], 'notes.json', { type: 'application/json' }))
    const dialog = await screen.findByRole('dialog')
    await u.click(within(dialog).getByRole('button', { name: 'Replace my data' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent("That file isn't a Mirror backup.")
    await u.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByRole('heading', { name: 'A little about you' })).toBeInTheDocument()
    expect(await profileRepo.get()).toBeUndefined()
  })
})
