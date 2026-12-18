import { readFileSync } from 'node:fs'
import { expect, test, type Page, type Route } from '@playwright/test'
import { createRequire } from 'node:module'
import { seedApp } from './helpers/seed'

/**
 * Whole-app journeys on an iPhone-sized WebKit, through the real UI and the real IndexedDB and key
 * vault. Two stories:
 *  1. A fresh install (emulated as a Home Screen launch): onboarding, first weigh-in, a quick-added
 *     lunch, the Log and Calendar agreeing, a backup download, then delete-all back to onboarding.
 *  2. A seeded phone with 40 days of history: Home's trend, sparkline and projection, then a photo
 *     meal through a mocked Gemini, with a key pasted through the AI settings (a fake one, never real).
 */

const FAKE_KEY = 'AIza-test-key-not-real-000000000000000'
const DAY_MS = 86_400_000

const localKey = (offsetDays: number): string => {
  const d = new Date(Date.now() + offsetDays * DAY_MS)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** A Home Screen launch: matchMedia('(display-mode: standalone)') matches before any script runs. */
async function emulateStandalone(page: Page) {
  await page.addInitScript(() => {
    const real = window.matchMedia.bind(window)
    window.matchMedia = (query: string) => {
      const list = real(query)
      if (query !== '(display-mode: standalone)') return list
      return new Proxy(list, { get: (target, key) => (key === 'matches' ? true : Reflect.get(target, key).bind?.(target) ?? Reflect.get(target, key)) })
    }
  })
}

/** Everything that would be a bug if it fired during a journey. */
function watchForErrors(page: Page): string[] {
  const problems: string[] = []
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`))
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(`console: ${message.text()}`)
  })
  return problems
}

const nav = (page: Page) => page.getByRole('navigation', { name: 'Main' })

test.describe('fresh install journey', () => {
  test('onboarding, first weigh-in, a quick-added lunch, backup, delete all, back to onboarding', async ({ page }) => {
    test.setTimeout(120_000)
    const problems = watchForErrors(page)
    await emulateStandalone(page)
    await page.goto('./')

    // --- onboarding: metric, 175 cm, adult, 92 kg, goal 80 kg ----------------------------------
    await expect(page.getByRole('heading', { name: 'A little about you' })).toBeVisible()
    await page.getByRole('radio', { name: 'Metric (kg, cm)' }).click()
    await page.getByLabel('Height', { exact: true }).fill('175')
    await page.getByRole('checkbox', { name: /18 or older/ }).click()
    await page.getByRole('button', { name: 'Next' }).click()

    await expect(page.getByRole('heading', { name: 'Your weight and goal' })).toBeVisible()
    await page.getByRole('textbox', { name: 'Your weight today' }).fill('92')
    await page.getByRole('textbox', { name: 'Goal weight' }).fill('80')
    await expect(page.getByTestId('target-preview')).toBeVisible()
    await page.getByRole('button', { name: 'Next' }).click()

    await expect(page.getByRole('heading', { name: 'Meet your avatar' })).toBeVisible()
    await page.getByRole('button', { name: 'Start tracking' }).click()

    // --- Home: the avatar, and a trend that is still calibrating -------------------------------
    await expect(nav(page)).toBeVisible()
    await expect(page.getByRole('button', { name: /Tap to say hi/ })).toBeVisible()
    await expect(page.getByText('Calibrating', { exact: false })).toContainText('1/7')
    await expect(page.getByRole('heading', { name: 'Weight', exact: true })).toBeVisible()
    await expect(page.getByText('92.0 kg').first()).toBeVisible()

    // --- weigh in via the FAB ------------------------------------------------------------------
    await page.getByRole('button', { name: 'Add entry' }).click()
    await page.getByRole('dialog').getByRole('button', { name: /^Weigh in/ }).click()
    const weight = page.getByRole('textbox', { name: 'Weight' })
    await expect(weight).toBeVisible()
    await weight.fill('91.4')
    await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.locator('[data-sonner-toast]').filter({ hasText: 'Weighed in' })).toBeVisible()
    await expect(page.getByRole('dialog')).toBeHidden()

    // --- quick add a 450 kcal lunch through Search ---------------------------------------------
    await page.getByRole('button', { name: 'Add entry' }).click()
    await page.getByRole('dialog').getByRole('button', { name: /^Search \/ Quick add/ }).click()
    const sheet = page.getByRole('dialog')
    await expect(sheet.getByRole('heading', { name: 'Add food' })).toBeVisible()
    await sheet.getByRole('button', { name: 'Quick add' }).click()
    await sheet.getByLabel('Calories (kcal)').fill('450')
    await sheet.getByLabel('Name (optional)').fill('Lunch wrap')
    await sheet.getByLabel('Add to', { exact: true }).selectOption('lunch')
    await sheet.getByRole('button', { name: 'Add to Lunch' }).click()
    await expect(page.getByRole('dialog')).toBeHidden()

    // --- Log: it sits in Lunch, and the day adds up --------------------------------------------
    await nav(page).getByRole('link', { name: 'Log' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Log' })).toBeVisible()
    const lunch = page.getByRole('region', { name: 'Lunch' })
    await expect(lunch.getByText('Lunch wrap')).toBeVisible()
    await expect(lunch).toContainText('450')
    await expect(page.getByText('450', { exact: false }).first()).toBeVisible()
    await expect(page.getByText('Quick add').first()).toBeVisible()

    // --- Calendar: today's ring and the weigh-in dot, and the same number in the day sheet -----
    await nav(page).getByRole('link', { name: 'Calendar' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Calendar' })).toBeVisible()
    const todayCell = page.getByRole('button', { name: /, today/ })
    await expect(todayCell).toHaveAccessibleName(/450 (of [\d,]+ )?calories.*weighed in at 91\.4 kg/)
    await todayCell.click()
    const day = page.getByRole('dialog')
    await expect(day.getByText('Lunch wrap')).toBeVisible()
    await expect(day.getByRole('term').filter({ hasText: 'Weigh-in' })).toBeVisible()
    await expect(day.getByText('91.4 kg').first()).toBeVisible()
    await day.getByRole('button', { name: 'Close' }).click()
    await expect(page.getByRole('dialog')).toBeHidden()
    // The weigh-in is also listed (and editable) under the chart.
    await expect(page.getByRole('list', { name: 'Weigh-in history' })).toContainText('91.4 kg')

    // --- You: back up (the download path), then delete everything ------------------------------
    await nav(page).getByRole('link', { name: 'You' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'You' })).toBeVisible()
    await expect(page.getByTestId('last-backup')).toHaveText('You haven’t backed up yet.')
    // Desktop-style browsers without a share sheet take the download path; WebKit here would otherwise offer share.
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true })
      Object.defineProperty(navigator, 'share', { value: undefined, configurable: true })
    })
    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('region', { name: 'Backup & restore' }).getByRole('button', { name: 'Back up to Files' }).click()
    const download = await downloadPromise
    expect(download.suggestedFilename()).toMatch(/^mirror-backup-\d{4}-\d{2}-\d{2}\.json$/)
    const file = await download.path()
    const backup = readFileSync(file, 'utf8')
    // A real Dexie export: it has the lunch and the weigh-in, and never the key vault.
    expect(backup).toContain('Lunch wrap')
    expect(backup).toContain('91.4')
    expect(backup).not.toMatch(/ai-key-(wrap|cipher)/)
    await expect(page.locator('[data-sonner-toast]').filter({ hasText: 'Backup saved' })).toBeVisible()
    await expect(page.getByTestId('last-backup')).toHaveText('Last backup: today.')

    await page.getByRole('button', { name: 'Delete all my data' }).click()
    const confirm = page.getByRole('dialog')
    await expect(confirm.getByRole('button', { name: 'Delete everything' })).toBeDisabled()
    await confirm.getByLabel('Type DELETE').fill('DELETE')
    await confirm.getByRole('button', { name: 'Delete everything' }).click()

    // --- and back to the very start ------------------------------------------------------------
    await expect(page.getByRole('heading', { name: 'A little about you' })).toBeVisible()
    await expect(nav(page)).toBeHidden()
    expect(await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('mirror')
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      })
      const counts: Record<string, number> = {}
      for (const name of ['weights', 'meals', 'goals', 'profiles']) {
        counts[name] = await new Promise<number>((resolve, reject) => {
          const req = db.transaction(name).objectStore(name).count()
          req.onsuccess = () => resolve(req.result)
          req.onerror = () => reject(req.error)
        })
      }
      db.close()
      return counts
    })).toEqual({ weights: 0, meals: 0, goals: 0, profiles: 0 })

    expect(problems).toEqual([])
  })
})

// ---------- story two: a seeded phone ----------

const require = createRequire(import.meta.url)
function mealPng(): Buffer {
  const { Resvg } = require('@resvg/resvg-js') as { Resvg: new (svg: string) => { render(): { asPng(): Buffer } } }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900"><rect width="1200" height="900" fill="#b98b5e"/>
    <circle cx="600" cy="450" r="380" fill="#f4f1ea"/><ellipse cx="450" cy="400" rx="170" ry="130" fill="#d9712f"/>
    <ellipse cx="760" cy="520" rx="160" ry="120" fill="#fffdf4"/></svg>`
  return new Resvg(svg).render().asPng()
}

const MEAL = {
  reasoning: 'A dinner plate with a chicken curry and basmati rice.',
  items: [
    { name: 'Chicken tikka masala', portion_desc: 'about 1 cup', grams_low: 180, grams_mid: 240, grams_high: 320, kcal_per_100g: 150, protein_g: 30, carbs_g: 18, fat_g: 18, confidence: 'medium' },
    { name: 'Basmati rice, cooked', portion_desc: 'a heaped half plate', grams_low: 150, grams_mid: 200, grams_high: 260, kcal_per_100g: 130, protein_g: 5, carbs_g: 56, fat_g: 1, confidence: 'high' },
  ],
  hidden_additions: [{ name: 'Ghee or cooking oil', kcal: 90 }],
  notes: 'Portion sizes are hard to judge from above.',
}
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type,x-goog-api-key', 'access-control-allow-methods': 'POST, GET, OPTIONS' }

/** Answers the Gemini call with a canned structured meal. Returns what the app sent, to check privacy. */
async function mockGemini(page: Page): Promise<{ requests: { url: string; body: string; hasKeyHeader: boolean }[] }> {
  const seen: { url: string; body: string; hasKeyHeader: boolean }[] = []
  await page.route('https://generativelanguage.googleapis.com/**', async (route: Route) => {
    const request = route.request()
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    seen.push({ url: request.url(), body: request.postData() ?? '', hasKeyHeader: request.headers()['x-goog-api-key'] === FAKE_KEY })
    const interaction = { id: 'int_1', status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify(MEAL) }] }] }
    return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(interaction) })
  })
  return { requests: seen }
}

/** One reading a day for 40 days ending today, drifting from 94 kg to about 88 with the usual scale noise. */
function fortyDays() {
  const now = Date.now()
  return Array.from({ length: 40 }, (_, i) => ({
    userId: 'local',
    date: localKey(i - 39),
    kg: Math.round((94 - i * 0.15 + Math.sin(i * 1.7) * 0.4) * 10) / 10,
    tz: 'UTC',
    source: 'manual',
    note: null,
    createdAt: now,
    updatedAt: now,
  }))
}

test.describe('seeded journey', () => {
  test.use({ serviceWorkers: 'block' }) // page.route can't see requests a service worker handles

  test('Home shows the trend, sparkline and projection; a photo meal lands in the Log as an estimate', async ({ page }) => {
    test.setTimeout(120_000)
    const problems = watchForErrors(page)
    const gemini = await mockGemini(page)
    const weights = fortyDays()
    const now = Date.now()
    await seedApp(page, {
      profile: { sex: 'male', birthYear: 1988 },
      rows: { weights, goals: [{ userId: 'local', targetKg: 80, targetDate: null, startKg: 94, startDate: localKey(-39), active: true, createdAt: now, updatedAt: now }] },
    })

    // --- Home: trend number, sparkline, goal bar, and the "at your current pace" projection -----
    await page.goto('./#/')
    await expect(page.getByRole('heading', { name: 'Weight', exact: true })).toBeVisible()
    const weightCard = page.locator('[aria-labelledby="home-weight-title"]')
    await expect(weightCard).toContainText(/\d\d\.\d kg/)
    await expect(weightCard.getByRole('img').first()).toBeVisible() // the sparkline carries a text summary
    await expect(weightCard).toContainText('Down')
    await expect(page.getByText('At your current pace')).toBeVisible()
    await expect(page.getByText('Calibrating', { exact: false })).toHaveCount(0)
    // The trend on Home is the same number the Calendar tab reports.
    const homeTrend = (await weightCard.locator('.metric').first().innerText()).match(/\d\d\.\d/)![0]

    await page.goto('./#/calendar')
    await expect(page.getByRole('heading', { level: 1, name: 'Calendar' })).toBeVisible()
    await expect(page.getByRole('list', { name: 'Weigh-in history' }).getByRole('button').first()).toContainText(`trend ${homeTrend} kg`)

    // --- AI settings: paste a (fake) Gemini key through the real UI ----------------------------
    await page.goto('./#/you')
    const card = page.getByRole('region', { name: 'AI meal estimates' })
    await card.waitFor()
    await card.getByTestId('provider-gemini').getByRole('button', { expanded: false }).first().click()
    const panel = card.getByTestId('panel-gemini')
    await panel.getByLabel('Paste your key').fill(FAKE_KEY)
    await panel.getByRole('checkbox', { name: /I understand Google may use what I send/ }).click()
    await panel.getByRole('button', { name: 'Save key' }).click()
    await expect(panel.getByTestId('key-mask-gemini')).toHaveText('••••0000')
    // The vault holds ciphertext, never the key text.
    const stored = await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('mirror')
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      })
      const rows = await new Promise<unknown[]>((resolve, reject) => {
        const req = db.transaction('secrets').objectStore('secrets').getAll()
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      })
      db.close()
      return JSON.stringify(rows, (_k, v) => (v instanceof ArrayBuffer || ArrayBuffer.isView(v) ? '<bytes>' : v))
    })
    expect(stored).not.toContain('AIza-test-key')
    expect(stored.length).toBeGreaterThan(10)

    // --- photo -> draft -> add -> Log with an Estimate badge -----------------------------------
    await page.goto('./#/log')
    await page.getByRole('button', { name: 'Add entry' }).click()
    await page.getByRole('dialog').getByRole('button', { name: /^Photo/ }).click()
    await expect(page.getByRole('dialog').getByRole('heading', { name: 'Photo estimate' })).toBeVisible()
    await page.getByTestId('photo-pick-input').setInputFiles({ name: 'dinner.png', mimeType: 'image/png', buffer: mealPng() })
    await expect(page.getByRole('button', { name: 'Analyze' })).toBeVisible()
    await page.getByRole('button', { name: 'Analyze' }).click()
    await expect(page.getByText('What the AI saw')).toBeVisible()
    // An editable draft with a kcal RANGE, flagged as an estimate.
    await expect(page.getByRole('dialog').getByText('Estimate').first()).toBeVisible()
    await expect(page.getByRole('dialog')).toContainText(/\d[\d,]*\s*[-–]\s*\d[\d,]*\s*kcal/)
    const items = page.getByRole('region', { name: 'Items' }).or(page.getByRole('dialog').getByTestId('draft-item').first())
    await expect(items.first()).toContainText('Chicken tikka masala')
    await expect(page.getByRole('button', { name: 'Remove Chicken tikka masala' })).toBeVisible()
    await page.getByRole('dialog').getByRole('radio', { name: 'Dinner' }).click()
    await page.getByRole('button', { name: /^Add to Dinner/ }).click()
    await expect(page.getByRole('dialog')).toBeHidden()

    const dinner = page.getByRole('region', { name: 'Dinner' })
    await expect(dinner.getByText('Chicken tikka masala')).toBeVisible()
    await expect(dinner.getByText('Estimate').first()).toBeVisible()
    await expect(dinner.getByText('Basmati rice, cooked')).toBeVisible()

    // --- what left the phone: one meal photo + text, the key in a header, no personal data -------
    expect(gemini.requests.length).toBeGreaterThanOrEqual(1)
    for (const request of gemini.requests) {
      expect(request.url).not.toContain('AIza')
      expect(request.hasKeyHeader).toBe(true)
      // Only the meal goes out: no profile fields, ids, or any of the user's own readings (the seeded
      // weigh-ins run 88 to 94 kg). The prompt itself says "weight" about food, so match values, not the word.
      expect(request.body).not.toMatch(/heightCm|birthYear|userId|displayName|"sex"|targetKg|startKg|\b(8[89]|9[0-4])\.\d\s?kg\b/i)
    }

    // Home agrees: today's ring counts the meal that was just added.
    await nav(page).getByRole('link', { name: 'Home' }).click()
    await expect(page.getByRole('progressbar').first()).toHaveAccessibleName(/of [\d,]+ calories/)
    expect(problems).toEqual([])
  })
})
