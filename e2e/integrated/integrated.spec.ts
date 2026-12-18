import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { expect, test, type Page, type Route } from '@playwright/test'
import { seedApp } from '../helpers/seed'

/**
 * The integrated design review (390x844 @3x): every tab and every sheet on ONE realistic seeded phone,
 * light + dark, with Home in four avatar states and the busiest screens at 200% text. Saved to
 * artifacts/integrated/ (git-ignored). Headless WebKit reports no safe-area insets, so the notch (59px)
 * and home indicator (34px) are emulated through the --safe-* variables the layout already uses.
 */
const OUT_DIR = resolve(import.meta.dirname, '../../artifacts/integrated')
mkdirSync(OUT_DIR, { recursive: true })

const SAFE_AREA_CSS = ':root{--safe-top:59px !important;--safe-bottom:34px !important;}'
const LARGE_TEXT_CSS = 'html{font-size:32px !important}'
const FAKE_KEY = 'AIza-test-key-not-real-000000000000000'
const DAY_MS = 86_400_000

const dayKey = (offsetDays: number): string => {
  const d = new Date(Date.now() + offsetDays * DAY_MS)
  d.setHours(12)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const now = Date.now()
const row = <T extends object>(extra: T) => ({ userId: 'local', createdAt: now, updatedAt: now, ...extra })

/** One weigh-in a day, `kgs.length` days ending today, with a skipped day here and there like a real phone. */
function weights(kgs: number[], skipEvery = 0) {
  return kgs
    .map((kg, i) => ({ kg, offset: -(kgs.length - 1 - i) }))
    .filter(({ offset }, i) => !(skipEvery > 0 && offset !== 0 && i % skipEvery === skipEvery - 1))
    .map(({ kg, offset }) => row({ date: dayKey(offset), kg, tz: 'UTC', source: 'manual', note: offset === -3 ? 'After the long run' : null }))
}
const ramp = (from: number, to: number, days: number, wobble = 0.35) =>
  Array.from({ length: days }, (_, i) => Math.round((from + ((to - from) * i) / (days - 1) + Math.sin(i * 2.1) * wobble) * 10) / 10)

const goal = (targetKg: number, startKg: number, startDaysAgo = 60, targetDate: string | null = null) =>
  row({ targetKg, targetDate, startKg, startDate: dayKey(-startDaysAgo), active: true })

const item = (name: string, kcal: number, grams = 100, extra: object = {}) => ({ name, grams, kcal, protein: Math.round(kcal / 14), carbs: Math.round(kcal / 9), fat: Math.round(kcal / 30), ...extra })
const meal = (offset: number, slot: string, items: ReturnType<typeof item>[], extra: object = {}) => row({ date: dayKey(offset), slot, items, ...extra })

const AI_ESTIMATE = { provider: 'gemini', model: 'gemini-3.5-flash-lite', confidence: 'medium', kcalLow: 480, kcalHigh: 720, gramsLow: 240, gramsHigh: 360 }

/** A realistic week of eating: today is partly logged, with a photo estimate among typed foods. */
function meals() {
  const list = [
    meal(0, 'breakfast', [item('Oats with berries', 340, 280), item('Black coffee', 5, 240)]),
    meal(0, 'lunch', [item('Chicken tikka masala (estimate)', 520, 300, { estimate: AI_ESTIMATE }), item('Basmati rice, cooked', 260, 200, { estimate: { ...AI_ESTIMATE, kcalLow: 220, kcalHigh: 310 } })]),
    meal(0, 'snack', [item('Quick add', 150, 0)]),
  ]
  for (let d = 1; d <= 6; d++) {
    list.push(meal(-d, 'breakfast', [item('Greek yogurt and honey', 260, 220)]))
    list.push(meal(-d, 'lunch', [item('Turkey sandwich', 480, 240), item('Apple', 80, 150)]))
    list.push(meal(-d, 'dinner', [item('Salmon, rice and broccoli', 640 + d * 20, 420)]))
  }
  return list
}

const FOODS = [
  row({ name: 'Greek yogurt, plain', brand: null, per100g: { kcal: 59, protein: 10, carbs: 3.6, fat: 0.4 }, portions: [{ label: 'pot', grams: 170 }], source: 'user', favorite: true, lastUsedAt: now - 3_600_000 }),
  row({ name: 'Oats, rolled', brand: null, per100g: { kcal: 379, protein: 13, carbs: 67, fat: 6.5 }, portions: [{ label: 'bowl', grams: 40 }], source: 'user', favorite: false, lastUsedAt: now - 7_200_000 }),
  row({ name: 'Banana', brand: null, per100g: { kcal: 89, protein: 1.1, carbs: 23, fat: 0.3 }, portions: [{ label: 'medium', grams: 118 }], source: 'user', favorite: true, lastUsedAt: now - 86_400_000 }),
]
const SAVED_MEALS = [row({ name: 'Usual breakfast', kcal: 345, lastUsedAt: now - 86_400_000, items: [item('Oats with berries', 340, 280), item('Black coffee', 5, 240)] })]

interface Phone {
  profile?: Record<string, unknown>
  rows?: Record<string, readonly Record<string, unknown>[]>
  settings?: Record<string, unknown>
}

/** Mid-journey: 65 days down from 92 kg toward 80, a goal date, today partly logged, a backup due. */
const MAIN: Phone = {
  profile: { displayName: 'Sam', sex: 'male', birthYear: 1988 },
  rows: {
    weights: weights(ramp(92.4, 86.1, 65), 9),
    goals: [goal(80, 92.4, 65, dayKey(120))],
    meals: meals(),
    foods: FOODS,
    savedMeals: SAVED_MEALS,
  },
}

const settle = async (page: Page, ms = 700) => {
  await page.addStyleTag({ content: SAFE_AREA_CSS })
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(ms)
}
const shot = (page: Page, name: string, scheme: string) => page.screenshot({ path: resolve(OUT_DIR, `${name}-${scheme}.png`) })
const nav = (page: Page) => page.getByRole('navigation', { name: 'Main' })

async function openFab(page: Page, label: RegExp) {
  await page.getByRole('button', { name: 'Add entry' }).click()
  await page.getByRole('dialog').getByRole('button', { name: label }).click()
}
async function scrollSheet(page: Page, to: 'top' | 'end') {
  await page.getByRole('dialog').evaluate((dialog, where) => {
    for (const el of dialog.querySelectorAll<HTMLElement>('[class*="overflow-y-auto"]')) el.scrollTop = where === 'top' ? 0 : el.scrollHeight
  }, to)
  await page.waitForTimeout(250)
}

// ---------- the mocked Gemini (a meal photo through the real adapters and the real vault) ----------

const require = createRequire(import.meta.url)
function mealPng(): Buffer {
  const { Resvg } = require('@resvg/resvg-js') as { Resvg: new (svg: string) => { render(): { asPng(): Buffer } } }
  return new Resvg(
    `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900"><rect width="1200" height="900" fill="#b98b5e"/><circle cx="600" cy="450" r="380" fill="#f4f1ea"/><ellipse cx="450" cy="400" rx="170" ry="130" fill="#d9712f"/><ellipse cx="760" cy="520" rx="160" ry="120" fill="#fffdf4"/></svg>`,
  ).render().asPng()
}
const MEAL = {
  reasoning: 'A dinner plate with a chicken curry, basmati rice and a piece of naan.',
  items: [
    { name: 'Chicken tikka masala', portion_desc: 'about 1 cup of curry', grams_low: 180, grams_mid: 240, grams_high: 320, kcal_per_100g: 150, protein_g: 30, carbs_g: 18, fat_g: 18, confidence: 'medium' },
    { name: 'Basmati rice, cooked', portion_desc: 'a heaped half plate', grams_low: 150, grams_mid: 200, grams_high: 260, kcal_per_100g: 130, protein_g: 5, carbs_g: 56, fat_g: 1, confidence: 'high' },
    { name: 'Naan bread', portion_desc: 'one piece, torn', grams_low: 50, grams_mid: 90, grams_high: 110, kcal_per_100g: 290, protein_g: 8, carbs_g: 47, fat_g: 7, confidence: 'low' },
  ],
  hidden_additions: [{ name: 'Ghee or cooking oil', kcal: 90 }],
  notes: 'Portion sizes are hard to judge from above.',
}
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type,x-goog-api-key', 'access-control-allow-methods': 'POST, GET, OPTIONS' }
async function mockGemini(page: Page) {
  await page.route('https://generativelanguage.googleapis.com/**', async (route: Route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    const interaction = { id: 'int_1', status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify(MEAL) }] }] }
    return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(interaction) })
  })
}
async function saveKeyViaUi(page: Page) {
  await page.goto('./#/you')
  const card = page.getByRole('region', { name: 'AI meal estimates' })
  await card.waitFor()
  await card.getByTestId('provider-gemini').getByRole('button', { expanded: false }).first().click()
  const panel = card.getByTestId('panel-gemini')
  await panel.getByLabel('Paste your key').fill(FAKE_KEY)
  await panel.getByRole('checkbox', { name: /I understand Google may use what I send/ }).click()
  await panel.getByRole('button', { name: 'Save key' }).click()
  await expect(panel.getByTestId('key-mask-gemini')).toHaveText('••••0000')
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`${scheme} mode`, () => {
    test.use({ colorScheme: scheme, reducedMotion: 'reduce' })

    // ----- the four tabs -----

    test('home', async ({ page }) => {
      await seedApp(page, MAIN)
      await page.goto('./#/')
      await expect(page.getByRole('heading', { name: 'Weight', exact: true })).toBeVisible()
      await settle(page, 1200)
      await shot(page, '01-home', scheme)
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
      await page.waitForTimeout(300)
      await shot(page, '02-home-bottom', scheme)
    })

    test('log', async ({ page }) => {
      await seedApp(page, MAIN)
      await page.goto('./#/log')
      await expect(page.getByRole('region', { name: 'Lunch' })).toBeVisible()
      await settle(page)
      await shot(page, '03-log', scheme)
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
      await page.waitForTimeout(300)
      await shot(page, '04-log-bottom', scheme)
    })

    test('calendar', async ({ page }) => {
      await seedApp(page, MAIN)
      await page.goto('./#/calendar')
      await expect(page.getByRole('heading', { level: 1, name: 'Calendar' })).toBeVisible()
      await expect(page.getByRole('list', { name: 'Weigh-in history' })).toBeVisible()
      await settle(page, 1200)
      await shot(page, '05-calendar', scheme)
      await page.getByRole('heading', { name: 'Weigh-ins' }).evaluate((el) => el.scrollIntoView({ block: 'start' }))
      await page.evaluate(() => window.scrollBy(0, -70))
      await page.waitForTimeout(300)
      await shot(page, '06-calendar-weigh-ins', scheme)
    })

    test('you', async ({ page }) => {
      await seedApp(page, MAIN)
      await page.goto('./#/you')
      await expect(page.getByRole('heading', { level: 1, name: 'You' })).toBeVisible()
      await settle(page)
      await shot(page, '07-you', scheme)
      for (const [i, name] of ['Goal', 'AI meal estimates', 'Backup & restore'].entries()) {
        await page.getByRole('region', { name }).first().evaluate((el) => el.scrollIntoView({ block: 'start' }))
        await page.evaluate(() => window.scrollBy(0, -70))
        await page.waitForTimeout(250)
        await shot(page, `0${8 + i}-you-${name.split(' ')[0]!.toLowerCase()}`, scheme)
      }
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
      await page.waitForTimeout(250)
      await shot(page, '11-you-bottom', scheme)
    })

    // ----- sheets -----

    test('fab chooser and weigh-in', async ({ page }) => {
      await seedApp(page, MAIN)
      await page.goto('./#/')
      await expect(nav(page)).toBeVisible()
      await settle(page)
      await page.getByRole('button', { name: 'Add entry' }).click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await page.waitForTimeout(700)
      await shot(page, '12-fab-chooser', scheme)
      await page.getByRole('dialog').getByRole('button', { name: /^Weigh in/ }).click()
      await expect(page.getByRole('textbox', { name: 'Weight' })).toBeVisible()
      await page.waitForTimeout(700)
      await shot(page, '13-weigh-in', scheme)
      await page.getByRole('textbox', { name: 'Weight' }).fill('84.9')
      await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
      await expect(page.getByRole('dialog')).toBeHidden()
      await page.waitForTimeout(500)
      await shot(page, '14-after-weigh-in-home', scheme)
    })

    test('weigh-in outlier asks first', async ({ page }) => {
      await seedApp(page, MAIN)
      await page.goto('./#/')
      await settle(page)
      await openFab(page, /^Weigh in/)
      await page.getByRole('textbox', { name: 'Weight' }).fill('92')
      await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
      await expect(page.getByText('Save anyway?')).toBeVisible()
      await page.waitForTimeout(500)
      await shot(page, '15-weigh-in-outlier', scheme)
    })

    test('search, quick add and a food', async ({ page }) => {
      await seedApp(page, MAIN)
      await page.goto('./#/log')
      await settle(page)
      await openFab(page, /^Search \/ Quick add/)
      await expect(page.getByRole('dialog').getByRole('heading', { name: 'Add food' })).toBeVisible()
      await page.waitForTimeout(700)
      await shot(page, '16-search', scheme)
      await page.getByRole('dialog').getByRole('button', { name: 'Quick add' }).click()
      await page.waitForTimeout(500)
      await shot(page, '17-quick-add', scheme)
      await page.getByRole('button', { name: 'Back to search' }).click()
      await page.getByRole('group', { name: 'Food lists' }).getByRole('button', { name: 'Saved meals' }).click()
      await page.waitForTimeout(400)
      await shot(page, '18-search-saved-meals', scheme)
    })

    test('day sheet from the calendar', async ({ page }) => {
      await seedApp(page, MAIN)
      await page.goto('./#/calendar')
      await expect(page.getByRole('heading', { level: 1, name: 'Calendar' })).toBeVisible()
      await settle(page)
      await page.getByRole('button', { name: /, today/ }).click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await page.waitForTimeout(700)
      await shot(page, '19-day-sheet', scheme)
    })

    test('avatar editor', async ({ page }) => {
      await seedApp(page, MAIN)
      await page.goto('./#/')
      await settle(page, 1000)
      await page.getByRole('button', { name: 'Edit avatar' }).click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await page.waitForTimeout(800)
      await shot(page, '20-avatar-editor', scheme)
      await scrollSheet(page, 'end')
      await shot(page, '21-avatar-editor-end', scheme)
    })

    test('photo: no key, then a mocked estimate through to the Log', async ({ page }) => {
      await mockGemini(page)
      await seedApp(page, MAIN)
      await page.goto('./#/log')
      await settle(page)
      await openFab(page, /^Photo/)
      await expect(page.getByTestId('no-key-prompt')).toBeVisible()
      await page.waitForTimeout(600)
      await shot(page, '22-photo-no-key', scheme)
      await page.getByRole('dialog').getByRole('button', { name: 'Search foods or quick add' }).click()
      await expect(page.getByRole('dialog').getByRole('heading', { name: 'Add food' })).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(page.getByRole('dialog')).toBeHidden()

      await saveKeyViaUi(page)
      await settle(page, 500)
      await shot(page, '23-ai-key-saved', scheme)
      await page.goto('./#/log')
      await openFab(page, /^Photo/)
      await page.getByTestId('photo-pick-input').setInputFiles({ name: 'dinner.png', mimeType: 'image/png', buffer: mealPng() })
      await expect(page.getByRole('button', { name: 'Analyze' })).toBeVisible()
      await page.getByAltText('Your meal photo').first().evaluate((img) => (img as HTMLImageElement).decode())
      await page.waitForTimeout(400)
      await shot(page, '24-photo-preview', scheme)
      await page.getByRole('button', { name: 'Analyze' }).click()
      await expect(page.getByText('What the AI saw')).toBeVisible()
      await page.waitForTimeout(500)
      await shot(page, '25-photo-draft', scheme)
      await scrollSheet(page, 'end')
      await shot(page, '26-photo-draft-end', scheme)
      await page.getByRole('dialog').getByRole('radio', { name: 'Dinner' }).click()
      await page.getByRole('button', { name: /^Add to Dinner/ }).click()
      await expect(page.getByRole('dialog')).toBeHidden()
      await expect(page.getByRole('region', { name: 'Dinner' }).getByText('Estimate').first()).toBeVisible()
      await page.waitForTimeout(900)
      await shot(page, '27-log-after-photo', scheme)
    })

    test('describe sheet', async ({ page }) => {
      await mockGemini(page)
      await seedApp(page, MAIN)
      await page.goto('./#/log')
      await saveKeyViaUi(page)
      await page.goto('./#/log')
      await openFab(page, /^Describe/)
      await expect(page.getByRole('dialog').getByRole('heading', { name: 'Describe a meal' })).toBeVisible()
      await page.waitForTimeout(700)
      await settle(page, 300)
      await shot(page, '28-describe', scheme)
    })

    test('onboarding to the first Home', async ({ page }) => {
      await page.addInitScript(() => {
        const real = window.matchMedia.bind(window)
        window.matchMedia = (query: string) => {
          const list = real(query)
          if (query !== '(display-mode: standalone)') return list
          return new Proxy(list, { get: (target, key) => (key === 'matches' ? true : Reflect.get(target, key).bind?.(target) ?? Reflect.get(target, key)) })
        }
        const hide = document.createElement('style')
        hide.textContent = 'section[aria-live] { display: none !important; }'
        document.addEventListener('DOMContentLoaded', () => document.head.appendChild(hide))
      })
      await page.goto('./')
      await expect(page.getByRole('heading', { name: 'A little about you' })).toBeVisible()
      await settle(page, 400)
      await shot(page, '29-onboarding-about', scheme)
      await page.getByRole('radio', { name: 'Metric (kg, cm)' }).click()
      await page.getByLabel('Height', { exact: true }).fill('175')
      await page.getByRole('checkbox', { name: /18 or older/ }).click()
      await page.getByRole('button', { name: 'Next' }).click()
      await page.getByRole('textbox', { name: 'Your weight today' }).fill('92')
      await page.getByRole('textbox', { name: 'Goal weight' }).fill('80')
      await expect(page.getByTestId('target-preview')).toBeVisible()
      await page.waitForTimeout(300)
      await shot(page, '30-onboarding-goal', scheme)
      await page.getByRole('button', { name: 'Next' }).click()
      await page.getByRole('button', { name: 'Start tracking' }).click()
      await expect(nav(page)).toBeVisible()
      await settle(page, 1200)
      await shot(page, '31-first-home', scheme)
    })

    // ----- Home in four avatar states -----

    const STATES: { slug: string; phone: Phone }[] = [
      { slug: 'losing', phone: MAIN },
      {
        slug: 'drifting-up',
        phone: {
          profile: { displayName: 'Sam', sex: 'male', birthYear: 1988 },
          rows: { weights: weights(ramp(84, 88.6, 40)), goals: [goal(78, 84, 40)], meals: meals() },
        },
      },
      {
        slug: 'higher-weight',
        phone: {
          profile: { displayName: 'Sam', sex: 'male', birthYear: 1988 },
          rows: { weights: weights(ramp(128, 124.2, 40, 0.5)), goals: [goal(105, 128, 40)], meals: meals() },
        },
      },
      {
        slug: 'low-range',
        phone: {
          profile: { displayName: 'Sam', sex: 'female', birthYear: 1995 },
          rows: { weights: weights(ramp(57.5, 53.4, 30, 0.2)), goals: [goal(58, 57)], meals: meals() },
        },
      },
    ]
    for (const [index, state] of STATES.entries()) {
      test(`home state: ${state.slug}`, async ({ page }) => {
        await seedApp(page, state.phone)
        await page.goto('./#/')
        await expect(page.getByRole('heading', { name: 'Weight', exact: true })).toBeVisible()
        await settle(page, 1300)
        await shot(page, `4${index}-home-${state.slug}`, scheme)
      })
    }
  })
}

// ---------- 200% text on the busiest screens (light) ----------

test.describe('200% text', () => {
  test.use({ colorScheme: 'light', reducedMotion: 'reduce' })
  const big = async (page: Page) => {
    await page.addStyleTag({ content: LARGE_TEXT_CSS })
    await settle(page, 900)
  }

  for (const [slug, hash, ready] of [
    ['home', '#/', (p: Page) => p.getByRole('heading', { name: 'Weight', exact: true })],
    ['log', '#/log', (p: Page) => p.getByRole('region', { name: 'Lunch' })],
    ['calendar', '#/calendar', (p: Page) => p.getByRole('list', { name: 'Weigh-in history' })],
    ['you', '#/you', (p: Page) => p.getByRole('heading', { level: 1, name: 'You' })],
  ] as const) {
    test(`${slug}`, async ({ page }) => {
      await seedApp(page, MAIN)
      await page.goto(`./${hash}`)
      await expect(ready(page)).toBeVisible()
      await big(page)
      await page.screenshot({ path: resolve(OUT_DIR, `50-${slug}-200-light.png`) })
    })
  }

  test('weigh-in and search sheets', async ({ page }) => {
    await seedApp(page, MAIN)
    await page.goto('./#/')
    await expect(nav(page)).toBeVisible()
    await big(page)
    await openFab(page, /^Weigh in/)
    await expect(page.getByRole('textbox', { name: 'Weight' })).toBeVisible()
    await page.waitForTimeout(700)
    await page.screenshot({ path: resolve(OUT_DIR, '54-weigh-in-200-light.png') })
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toBeHidden()
    await openFab(page, /^Search \/ Quick add/)
    await expect(page.getByRole('dialog').getByRole('heading', { name: 'Add food' })).toBeVisible()
    await page.waitForTimeout(700)
    await page.screenshot({ path: resolve(OUT_DIR, '55-search-200-light.png') })
  })
})
