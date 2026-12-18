import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { seedApp } from '../helpers/seed'

/**
 * Design-review screenshots for onboarding, weigh-in and the You tab (390x844 @3x), light + dark, plus
 * the You tab at 200% text. Saved to artifacts/core/ (git-ignored). Uses its own build and port
 * (e2e/core/playwright.config.ts). Headless WebKit reports env(safe-area-inset-*) as 0, so the notch
 * and home indicator are emulated through the --safe-* variables the layout already uses.
 */
const OUT = resolve(import.meta.dirname, '../../artifacts/core')
mkdirSync(OUT, { recursive: true })

const SAFE_AREA_CSS = ':root{--safe-top:59px !important;--safe-bottom:34px !important;}'
const LARGE_TEXT_CSS = 'html{font-size:32px !important}'
const DAY_MS = 86_400_000

const localKey = (offsetDays: number): string => {
  const d = new Date(Date.now() + offsetDays * DAY_MS)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** One reading a day ending yesterday, so today's weigh-in is still to come. */
function weightRows(kgs: number[]) {
  const now = Date.now()
  return kgs.map((kg, i) => ({
    userId: 'local',
    date: localKey(i - kgs.length),
    kg,
    tz: 'UTC',
    source: 'manual',
    note: null,
    createdAt: now,
    updatedAt: now,
  }))
}

const FALLING = weightRows([88.6, 88.4, 88.5, 88.1, 87.9, 88, 87.6, 87.5, 87.3, 87.4, 87.0, 86.8, 86.9, 86.5])
const LOW = weightRows([53.4, 53.1, 53.2, 52.9, 53.0, 52.8, 52.7, 52.9, 52.6, 52.5])
const GOAL = (targetKg: number, startKg: number) => ({
  userId: 'local',
  targetKg,
  targetDate: null,
  startKg,
  startDate: localKey(-14),
  active: true,
  createdAt: Date.now(),
  updatedAt: Date.now(),
})

async function settle(page: Page, extraCss = '') {
  await page.addStyleTag({ content: `${SAFE_AREA_CSS}${extraCss}` })
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(450)
}

/** Standalone is emulated before any script runs: matchMedia('(display-mode: standalone)') matches. */
async function emulateStandalone(page: Page) {
  // The app-wide storage toast (src/pwa) fires on a standalone launch and would sit over the top of every
  // onboarding shot; it is not what is being reviewed here.
  await page.addInitScript(() => {
    const hide = document.createElement('style')
    hide.textContent = 'section[aria-live] { display: none !important; }'
    document.addEventListener('DOMContentLoaded', () => document.head.appendChild(hide))
  })
  await page.addInitScript(() => {
    const real = window.matchMedia.bind(window)
    window.matchMedia = (query: string) => {
      const list = real(query)
      if (query !== '(display-mode: standalone)') return list
      return new Proxy(list, { get: (target, key) => (key === 'matches' ? true : Reflect.get(target, key).bind?.(target) ?? Reflect.get(target, key)) })
    }
  })
}

async function shot(page: Page, name: string, scheme: string) {
  await page.screenshot({ path: resolve(OUT, `${name}-${scheme}.png`) })
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`${scheme}`, () => {
    test.use({ colorScheme: scheme, reducedMotion: 'reduce' })

    test('install gate (browser tab)', async ({ page }) => {
      await page.goto('./')
      await expect(page.getByRole('heading', { name: 'Add Mirror to your Home Screen' })).toBeVisible()
      await settle(page)
      await shot(page, '01-install-gate', scheme)
    })

    test('onboarding steps', async ({ page }) => {
      await emulateStandalone(page)
      await page.goto('./')
      await expect(page.getByRole('heading', { name: 'A little about you' })).toBeVisible()
      await settle(page)
      await shot(page, '02-onboarding-about', scheme)

      // Refusal on the adult confirmation.
      await page.getByRole('radio', { name: 'Metric (kg, cm)' }).click()
      await page.getByLabel('Height', { exact: true }).fill('175')
      await page.getByRole('button', { name: 'Next' }).click()
      await expect(page.getByText('Please confirm this to continue.')).toBeVisible()
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
      await page.waitForTimeout(250)
      await shot(page, '03-onboarding-adult-required', scheme)

      await page.getByRole('checkbox', { name: /18 or older/ }).click()
      await page.getByRole('radio', { name: 'Female' }).click()
      await page.getByRole('button', { name: 'Next' }).click()
      await expect(page.getByRole('heading', { name: 'Your weight and goal' })).toBeVisible()
      await page.getByRole('textbox', { name: 'Your weight today' }).fill('88')
      await page.getByRole('textbox', { name: 'Goal weight' }).fill('50')
      await expect(page.getByText(/lowest goal it will set for your height is 56\.7 kg/)).toBeVisible()
      await page.waitForTimeout(250)
      await shot(page, '04-onboarding-goal-refused', scheme)

      await page.getByRole('textbox', { name: 'Goal weight' }).fill('76')
      await expect(page.getByTestId('target-preview')).toBeVisible()
      await page.waitForTimeout(250)
      await shot(page, '05-onboarding-goal-preview', scheme)
      await page.getByTestId('target-preview').scrollIntoViewIfNeeded()
      await page.waitForTimeout(250)
      await shot(page, '06-onboarding-goal-preview-scrolled', scheme)

      await page.getByRole('button', { name: 'Next' }).click()
      await expect(page.getByRole('heading', { name: 'Meet your avatar' })).toBeVisible()
      await page.waitForTimeout(500)
      await shot(page, '07-onboarding-avatar', scheme)
      await page.getByRole('button', { name: 'Start tracking' }).click()
      await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
    })

    test('weigh-in sheet', async ({ page }) => {
      await seedApp(page, { rows: { weights: FALLING, goals: [GOAL(78, 88.6)] } })
      await page.goto('./#/you')
      await expect(page.getByRole('heading', { level: 1, name: 'You' })).toBeVisible()
      await settle(page)
      await page.getByRole('button', { name: 'Add entry' }).click()
      await page.getByRole('dialog').getByRole('button', { name: /^Weigh in/ }).click()
      await expect(page.getByRole('textbox', { name: 'Weight' })).toBeVisible()
      await page.waitForTimeout(800)
      await shot(page, '08-weigh-in-prefilled', scheme)

      const weight = page.getByRole('textbox', { name: 'Weight' })
      await weight.fill('95,4')
      await page.getByRole('button', { name: 'Save' }).click()
      await expect(page.getByText('Looks different from your trend. Save anyway?')).toBeVisible()
      await page.waitForTimeout(400)
      await shot(page, '09-weigh-in-outlier-confirm', scheme)

      await page.getByRole('button', { name: 'Change it' }).click()
      await weight.fill('8')
      await page.getByRole('button', { name: 'Save' }).click()
      await expect(page.getByRole('alert').filter({ hasText: 'Enter a weight between' })).toBeVisible()
      await page.waitForTimeout(300)
      await shot(page, '09b-weigh-in-range-error', scheme)
      await weight.fill('86,4')
      await page.getByRole('radio', { name: 'lb' }).click()
      await page.waitForTimeout(300)
      await shot(page, '10-weigh-in-pounds', scheme)

      await page.getByRole('radio', { name: 'kg' }).click()
      await page.getByRole('button', { name: 'Save' }).click()
      await expect(page.getByText('Weighed in')).toBeVisible()
      await page.waitForTimeout(500)
      await shot(page, '11-weigh-in-saved-toast', scheme)
    })

    test('you tab', async ({ page }) => {
      await seedApp(page, { rows: { weights: FALLING, goals: [GOAL(78, 88.6)] } })
      await page.goto('./#/you')
      await expect(page.getByRole('heading', { level: 1, name: 'You' })).toBeVisible()
      await expect(page.getByRole('region', { name: 'BMI' })).toBeVisible()
      await settle(page)
      await shot(page, '12-you-top', scheme)

      await page.getByRole('region', { name: 'BMI' }).scrollIntoViewIfNeeded()
      await page.evaluate(() => window.scrollBy(0, -40))
      await page.waitForTimeout(250)
      await shot(page, '13-you-bmi', scheme)

      await page.getByRole('region', { name: 'Backup & restore' }).scrollIntoViewIfNeeded()
      await page.waitForTimeout(250)
      await shot(page, '14-you-backup', scheme)

      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
      await page.waitForTimeout(250)
      await shot(page, '15-you-bottom', scheme)
    })

    test('you tab: underweight prompt', async ({ page }) => {
      await seedApp(page, { rows: { weights: LOW, goals: [GOAL(55, 54)] } })
      await page.goto('./#/you')
      await expect(page.getByTestId('underweight-prompt')).toBeVisible()
      await settle(page)
      await shot(page, '16-you-underweight', scheme)
    })

    test('you tab: backup nudge and delete dialog', async ({ page }) => {
      await seedApp(page, { rows: { weights: FALLING }, settings: { lastBackupAt: Date.now() - 9 * DAY_MS } })
      await page.goto('./#/you')
      await expect(page.getByTestId('backup-nudge')).toBeVisible()
      await settle(page)
      await shot(page, '17-you-backup-nudge', scheme)
      await page.getByRole('button', { name: 'Delete all my data' }).scrollIntoViewIfNeeded()
      await page.getByRole('button', { name: 'Delete all my data' }).click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await page.waitForTimeout(400)
      await shot(page, '18-you-delete-dialog', scheme)
    })

    test('you tab: goal and body editors', async ({ page }) => {
      await seedApp(page, { rows: { weights: FALLING, goals: [GOAL(78, 88.6)] } })
      await page.goto('./#/you')
      await expect(page.getByRole('region', { name: 'Goal' })).toBeVisible()
      await settle(page)
      await page.getByRole('region', { name: 'Goal' }).getByRole('button', { name: 'Change goal' }).click()
      await page.getByRole('region', { name: 'Goal' }).getByRole('textbox', { name: 'Goal weight' }).fill('60')
      await page.getByRole('region', { name: 'Goal' }).scrollIntoViewIfNeeded()
      await page.waitForTimeout(300)
      await shot(page, '19-you-goal-editor-refused', scheme)
      await page.getByRole('region', { name: 'Body & units' }).getByRole('button', { name: 'Edit body details' }).click()
      await page.getByRole('region', { name: 'Body & units' }).scrollIntoViewIfNeeded()
      await page.waitForTimeout(300)
      await shot(page, '20-you-body-editor', scheme)
    })
    test('you tab: expired goal date and clear-goal undo', async ({ page }) => {
      const expired = { ...GOAL(78, 88.6), targetDate: localKey(-10) }
      await seedApp(page, { rows: { weights: FALLING, goals: [expired] } })
      await page.goto('./#/you')
      const goal = page.getByRole('region', { name: 'Goal' })
      await expect(goal).toBeVisible()
      await settle(page)
      await goal.getByRole('button', { name: 'Change goal' }).click()
      await expect(goal.getByText('Pick a target date after today, or leave it open.')).toBeVisible()
      await expect(goal.getByRole('button', { name: 'Save goal' })).toBeDisabled()
      await goal.scrollIntoViewIfNeeded()
      await page.waitForTimeout(300)
      await shot(page, '26-you-goal-date-passed', scheme)

      await goal.getByRole('button', { name: 'Cancel' }).click()
      await goal.getByRole('button', { name: 'Clear goal' }).click()
      await expect(page.getByText('Goal cleared')).toBeVisible()
      await page.waitForTimeout(500)
      await shot(page, '27-you-goal-cleared-undo', scheme)
      await page.getByRole('button', { name: 'Undo' }).click()
      await expect(goal.getByText('Goal weight')).toBeVisible()
    })
  })
}

test.describe('200% text', () => {
  for (const scheme of ['light', 'dark'] as const) {
    test.use({ reducedMotion: 'reduce' })
    test(`you tab ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme })
      await seedApp(page, { rows: { weights: FALLING, goals: [GOAL(78, 88.6)] }, settings: { lastBackupAt: Date.now() - 9 * DAY_MS } })
      await page.goto('./#/you')
      await expect(page.getByRole('region', { name: 'BMI' })).toBeVisible()
      await settle(page, LARGE_TEXT_CSS)
      await shot(page, '21-you-top-200', scheme)
      await page.getByRole('region', { name: 'Body & units' }).scrollIntoViewIfNeeded()
      await page.waitForTimeout(250)
      await shot(page, '22-you-body-200', scheme)
      await page.getByRole('region', { name: 'Backup & restore' }).scrollIntoViewIfNeeded()
      await page.waitForTimeout(250)
      await shot(page, '23-you-backup-200', scheme)
      // No horizontal scroll at 200% text.
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    })

    test(`weigh-in ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme })
      await seedApp(page, { rows: { weights: FALLING } })
      await page.goto('./#/you')
      await expect(page.getByRole('heading', { level: 1, name: 'You' })).toBeVisible()
      await settle(page, LARGE_TEXT_CSS)
      await page.getByRole('button', { name: 'Add entry' }).click()
      await page.getByRole('dialog').getByRole('button', { name: /^Weigh in/ }).click()
      await expect(page.getByRole('textbox', { name: 'Weight' })).toBeVisible()
      await page.waitForTimeout(800)
      await shot(page, '24-weigh-in-200', scheme)
    })

    test(`onboarding ${scheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme })
      await emulateStandalone(page)
      await page.goto('./')
      await expect(page.getByRole('heading', { name: 'A little about you' })).toBeVisible()
      await settle(page, LARGE_TEXT_CSS)
      await shot(page, '25-onboarding-about-200', scheme)
      const restore = page.getByRole('button', { name: 'Restore from a backup' })
      await restore.scrollIntoViewIfNeeded()
      await page.evaluate(() => window.scrollBy(0, 160))
      await page.waitForTimeout(250)
      await shot(page, '25b-onboarding-restore-200', scheme)
      // Fully on screen and above the sticky Next bar, not clipped by it.
      const box = (await restore.boundingBox())!
      const next = (await page.getByRole('button', { name: 'Next' }).boundingBox())!
      expect(box.y + box.height).toBeLessThanOrEqual(next.y)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    })
  }
})
