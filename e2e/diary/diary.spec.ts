import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { seedApp } from '../helpers/seed'

/**
 * Screenshots of the diary (Log), search/quick-add sheets and Calendar, light + dark, plus Log at
 * 200% text. Saved to artifacts/diary/ (git-ignored). Config: e2e/diary/playwright.config.ts.
 * Headless WebKit reports env(safe-area-inset-*) = 0, so the notch (59px) and home indicator
 * (34px) are emulated through the --safe-* variables the layout already uses.
 */
const OUT = resolve(import.meta.dirname, '../../artifacts/diary')
mkdirSync(OUT, { recursive: true })

const SAFE_AREA_CSS = ':root{--safe-top:59px !important;--safe-bottom:34px !important;}'
const LARGE_TEXT_CSS = 'html{font-size:32px !important}'

const DAY = 86_400_000
const NOW = Date.now()

/** Local YYYY-MM-DD for `offset` days from today (3am cutoff, like the app). */
function dayKey(offset: number): string {
  const d = new Date(NOW - 3 * 3_600_000 + offset * DAY)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

const meal = (offset: number, slot: string, items: Record<string, unknown>[], extra: Record<string, unknown> = {}) => ({
  userId: 'local', date: dayKey(offset), slot, items, createdAt: NOW, updatedAt: NOW, ...extra,
})
const it = (name: string, grams: number, kcal: number, p: number, c: number, f: number, extra: Record<string, unknown> = {}) => ({
  foodId: null, name, grams, kcal, protein: p, carbs: c, fat: f, ...extra,
})
const estimate = (low: number, high: number, gLow: number, gHigh: number) => ({
  provider: 'gemini', model: 'gemini-3.5-flash-lite', confidence: 'medium', kcalLow: low, kcalHigh: high, gramsLow: gLow, gramsHigh: gHigh,
})

/** A weigh-in per day, `days` of them ending today, losing about 0.07 kg/day with a little noise. */
const weights = (days: number) =>
  Array.from({ length: days }, (_, i) => {
    const offset = -(days - 1 - i)
    const kg = 91 - i * (7.5 / days) + Math.sin(i * 1.7) * 0.45
    return { userId: 'local', date: dayKey(offset), kg: Math.round(kg * 10) / 10, tz: 'UTC', source: 'manual', note: null, createdAt: NOW, updatedAt: NOW }
  })

const foods = [
  { userId: 'local', name: 'Porridge oats', brand: 'Quaker', per100g: { kcal: 372, protein: 13, carbs: 60, fat: 7 }, portions: [{ label: '1 bowl', grams: 40 }], source: 'user', favorite: true, lastUsedAt: NOW - 1000, createdAt: NOW, updatedAt: NOW },
  { userId: 'local', name: 'Banana', brand: null, per100g: { kcal: 89, protein: 1.1, carbs: 23, fat: 0.3 }, portions: [{ label: '1 medium', grams: 118 }], source: 'user', favorite: true, lastUsedAt: NOW - 2000, createdAt: NOW, updatedAt: NOW },
  { userId: 'local', name: 'Greek yoghurt', brand: 'Fage 2%', per100g: { kcal: 73, protein: 10, carbs: 4, fat: 2 }, portions: [{ label: '1 pot', grams: 170 }], source: 'user', favorite: false, lastUsedAt: NOW - 3000, createdAt: NOW, updatedAt: NOW },
  { userId: 'local', name: 'Brown rice, cooked', brand: null, per100g: { kcal: 123, protein: 2.7, carbs: 26, fat: 1 }, portions: [{ label: '1 cup', grams: 195 }], source: 'user', favorite: false, lastUsedAt: NOW - 4000, createdAt: NOW, updatedAt: NOW },
  { userId: 'local', name: 'Sourdough bread', brand: null, per100g: { kcal: 259, protein: 9, carbs: 49, fat: 1.7 }, portions: [{ label: '1 slice', grams: 45 }], source: 'user', favorite: false, lastUsedAt: null, createdAt: NOW, updatedAt: NOW },
  { userId: 'local', name: 'Rice cakes', brand: null, per100g: { kcal: 387, protein: 8, carbs: 82, fat: 2.8 }, portions: [{ label: '1 cake', grams: 9 }], source: 'user', favorite: false, lastUsedAt: null, createdAt: NOW, updatedAt: NOW },
]

const fullDay = [
  meal(0, 'breakfast', [it('Porridge oats', 40, 149, 5.2, 24, 2.8), it('Banana', 118, 105, 1.3, 27.1, 0.4)]),
  meal(0, 'lunch', [
    it('Chicken and rice bowl', 380, 610, 38, 66, 20, { estimate: estimate(480, 760, 300, 460) }),
    it('Side salad', 90, 70, 2, 8, 3.5, { estimate: estimate(50, 120, 60, 130) }),
  ]),
  meal(0, 'snack', [it('Greek yoghurt', 170, 124, 17, 6.8, 3.4)]),
  meal(-1, 'breakfast', [it('Toast and peanut butter', 90, 310, 11, 32, 15)]),
  meal(-1, 'dinner', [it('Salmon, potatoes and greens', 420, 640, 40, 52, 28, { estimate: estimate(520, 800, 340, 500) })]),
  meal(-2, 'lunch', [it('Soup and roll', 360, 420, 14, 56, 14)]),
  meal(-3, 'dinner', [it('Pasta bolognese', 450, 720, 34, 90, 22)]),
  meal(-5, 'breakfast', [it('Cereal and milk', 250, 330, 12, 56, 6)]),
]

const savedMeals = [
  { userId: 'local', name: 'Usual breakfast', kcal: 254, lastUsedAt: NOW - 500, createdAt: NOW, updatedAt: NOW, items: [it('Porridge oats', 40, 149, 5.2, 24, 2.8), it('Banana', 118, 105, 1.3, 27.1, 0.4)] },
]

const goal = { userId: 'local', targetKg: 78, targetDate: null, startKg: 91, startDate: dayKey(-90), active: true, createdAt: NOW, updatedAt: NOW }

const FULL_SEED = {
  profile: { sex: 'female', heightCm: 168, birthYear: 1990 },
  rows: { weights: weights(90), goals: [goal], meals: fullDay, foods, savedMeals },
}

async function settle(page: Page) {
  await page.addStyleTag({ content: SAFE_AREA_CSS })
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(500)
}

async function shot(page: Page, name: string, scheme: string) {
  await page.screenshot({ path: resolve(OUT, `${name}-${scheme}.png`) })
}

async function openSearch(page: Page) {
  await page.getByRole('button', { name: 'Search foods' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: 'Add food' })).toBeVisible()
  await page.waitForTimeout(700)
  return dialog
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`${scheme} mode`, () => {
    test.use({ colorScheme: scheme, reducedMotion: 'reduce' })

    test('log: empty day', async ({ page }) => {
      await seedApp(page, { profile: FULL_SEED.profile, rows: { weights: weights(30), goals: [goal], foods } })
      await page.goto('./#/log')
      await expect(page.getByText('Nothing logged yet today')).toBeVisible()
      await settle(page)
      await shot(page, 'log-empty', scheme)
    })

    test('log: empty day with a yesterday to copy', async ({ page }) => {
      await seedApp(page, { profile: FULL_SEED.profile, rows: { weights: weights(30), goals: [goal], meals: [meal(-1, 'breakfast', [it('Porridge oats', 40, 149, 5.2, 24, 2.8)])] } })
      await page.goto('./#/log')
      await expect(page.getByRole('button', { name: /Copy yesterday/ })).toBeVisible()
      await settle(page)
      await shot(page, 'log-empty-copy', scheme)
    })

    test('log: full day', async ({ page }) => {
      await seedApp(page, FULL_SEED)
      await page.goto('./#/log')
      await expect(page.getByRole('region', { name: 'Lunch' }).getByText('Chicken and rice bowl')).toBeVisible()
      await settle(page)
      await shot(page, 'log-full', scheme)
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
      await page.waitForTimeout(200)
      await shot(page, 'log-full-bottom', scheme)
    })

    test('log: edit portion sheet', async ({ page }) => {
      await seedApp(page, FULL_SEED)
      await page.goto('./#/log')
      await page.getByRole('button', { name: /Edit Chicken and rice bowl/ }).click()
      await expect(page.getByRole('dialog').getByRole('textbox', { name: 'Amount' })).toBeVisible()
      await page.waitForTimeout(700)
      await settle(page)
      await shot(page, 'log-edit-portion', scheme)
    })

    test('search sheet: recent, favorites, saved, my foods', async ({ page }) => {
      await seedApp(page, FULL_SEED)
      await page.goto('./#/log')
      await settle(page)
      const dialog = await openSearch(page)
      await shot(page, 'search-recent', scheme)
      await dialog.getByRole('button', { name: 'Favorites' }).click()
      await page.waitForTimeout(250)
      await shot(page, 'search-favorites', scheme)
      await dialog.getByRole('button', { name: 'Saved meals' }).click()
      await page.waitForTimeout(250)
      await shot(page, 'search-saved', scheme)
      await dialog.getByRole('searchbox', { name: 'Search your foods' }).fill('rice')
      await page.waitForTimeout(400)
      await shot(page, 'search-results', scheme)
    })

    test('food detail, quick add, create food', async ({ page }) => {
      await seedApp(page, FULL_SEED)
      await page.goto('./#/log')
      await settle(page)
      let dialog = await openSearch(page)
      await dialog.getByRole('button', { name: /^Porridge oats/ }).click()
      await expect(dialog.getByRole('button', { name: 'Increase Amount' })).toBeVisible()
      await page.waitForTimeout(300)
      await shot(page, 'food-detail', scheme)

      await dialog.getByRole('button', { name: 'Back' }).click()
      await dialog.getByRole('button', { name: 'Quick add' }).click()
      await dialog.getByRole('textbox', { name: 'Calories (kcal)' }).fill('420')
      await dialog.getByRole('textbox', { name: 'Name (optional)' }).fill('Takeaway burrito')
      await page.waitForTimeout(300)
      await shot(page, 'quick-add', scheme)

      await dialog.getByRole('button', { name: 'Back to search' }).click()
      await dialog.getByRole('button', { name: 'Create food' }).click()
      await dialog.getByRole('textbox', { name: 'Name' }).fill('Seeded loaf')
      await dialog.getByRole('textbox', { name: 'Calories per 100 g' }).fill('265')
      await dialog.getByRole('button', { name: 'Add a portion' }).click()
      await dialog.getByRole('textbox', { name: 'Portion 1 name' }).fill('1 slice')
      await dialog.getByRole('textbox', { name: 'Grams' }).fill('40')
      await page.waitForTimeout(300)
      await shot(page, 'create-food', scheme)
      dialog = page.getByRole('dialog')
    })

    test('calendar: month with data', async ({ page }) => {
      await seedApp(page, FULL_SEED)
      await page.goto('./#/calendar')
      await expect(page.getByRole('heading', { name: 'Weight trend' })).toBeVisible()
      await page.waitForTimeout(600)
      await settle(page)
      await shot(page, 'calendar-month', scheme)
    })

    test('calendar: chart 3M with goal line and band', async ({ page }) => {
      await seedApp(page, FULL_SEED)
      await page.goto('./#/calendar')
      await expect(page.locator('canvas')).toBeVisible()
      await page.waitForTimeout(900)
      await settle(page)
      await page.locator('#trend-title').evaluate((el) => el.scrollIntoView({ block: 'start' }))
      await page.evaluate(() => window.scrollBy(0, -90))
      await page.waitForTimeout(500)
      await shot(page, 'calendar-chart-3m', scheme)
      await page.getByRole('button', { name: 'Show as table' }).click()
      await page.waitForTimeout(300)
      await shot(page, 'calendar-table', scheme)
    })

    test('calendar: day sheet', async ({ page }) => {
      await seedApp(page, FULL_SEED)
      await page.goto('./#/calendar')
      await settle(page)
      await page.getByRole('button', { name: /, today/ }).click()
      await expect(page.getByRole('dialog').getByRole('list', { name: 'Lunch' })).toBeVisible()
      await page.waitForTimeout(800)
      await shot(page, 'day-sheet', scheme)
    })

    test('calendar: weigh-ins stopped months ago', async ({ page }) => {
      // 60 daily weigh-ins that ended 120 days ago: the 3M chart must show them, with a note, not "Just getting started".
      const old = Array.from({ length: 60 }, (_, i) => {
        const kg = 91 - i * 0.08 + Math.sin(i * 1.7) * 0.4
        return { userId: 'local', date: dayKey(-120 - (59 - i)), kg: Math.round(kg * 10) / 10, tz: 'UTC', source: 'manual', note: null, createdAt: NOW, updatedAt: NOW }
      })
      await seedApp(page, { profile: FULL_SEED.profile, rows: { weights: old, goals: [goal] } })
      await page.goto('./#/calendar')
      await expect(page.locator('canvas')).toBeVisible()
      await expect(page.getByText(/Your last weigh-in was/)).toBeVisible()
      await page.waitForTimeout(900)
      await settle(page)
      await page.locator('#trend-title').evaluate((el) => el.scrollIntoView({ block: 'start' }))
      await page.evaluate(() => window.scrollBy(0, -90))
      await page.waitForTimeout(500)
      await shot(page, 'calendar-stale-series', scheme)
    })

    test('log: a far-past day opened from the calendar', async ({ page }) => {
      // The 15th of the month six months back: reached through the calendar, as a user would.
      const base = new Date(NOW)
      const past = new Date(base.getFullYear(), base.getMonth() - 6, 15, 12)
      const pad = (n: number) => String(n).padStart(2, '0')
      const pastKey = `${past.getFullYear()}-${pad(past.getMonth() + 1)}-15`
      const soup = { userId: 'local', date: pastKey, slot: 'lunch', items: [it('Soup and roll', 360, 420, 14, 56, 14)], createdAt: NOW, updatedAt: NOW }
      await seedApp(page, { profile: FULL_SEED.profile, rows: { weights: weights(30), goals: [goal], meals: [soup] } })
      await page.goto('./#/calendar')
      for (let i = 0; i < 6; i++) await page.getByRole('button', { name: 'Previous month' }).click()
      await page.getByRole('button', { name: /, 420 of [\d,]+ calories/ }).click()
      await page.getByRole('button', { name: 'Open in Log' }).click()
      await expect(page.getByRole('button', { name: 'Back to today' })).toBeVisible()
      await expect(page.getByRole('region', { name: 'Lunch' }).getByText('Soup and roll')).toBeVisible()
      await page.waitForTimeout(600)
      await settle(page)
      await shot(page, 'log-far-past', scheme)
    })

    test('log: 200% text', async ({ page }) => {
      await seedApp(page, FULL_SEED)
      await page.goto('./#/log')
      await expect(page.getByRole('region', { name: 'Lunch' }).getByText('Chicken and rice bowl')).toBeVisible()
      await page.addStyleTag({ content: LARGE_TEXT_CSS })
      await settle(page)
      await shot(page, 'log-200', scheme)
      await page.evaluate(() => window.scrollTo(0, 700))
      await page.waitForTimeout(250)
      await shot(page, 'log-200-scrolled', scheme)
    })
  })
}

test.describe('200% text, other surfaces (light)', () => {
  test.use({ colorScheme: 'light', reducedMotion: 'reduce' })

  test('search sheet and calendar', async ({ page }) => {
    await seedApp(page, FULL_SEED)
    await page.goto('./#/log')
    await page.addStyleTag({ content: LARGE_TEXT_CSS })
    await settle(page)
    await openSearch(page)
    await shot(page, 'search-200', 'light')
    await page.keyboard.press('Escape')
    await page.waitForTimeout(600)
    await page.goto('./#/calendar')
    await expect(page.getByRole('heading', { name: 'Weight trend' })).toBeVisible()
    await page.waitForTimeout(600)
    await shot(page, 'calendar-200', 'light')
  })
})
