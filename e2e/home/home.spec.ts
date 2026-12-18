import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { seedApp } from '../helpers/seed'

/**
 * Home design-review screenshots (390x844 @3x): every state, light + dark, plus 200% text and the
 * avatar editor. Saved to artifacts/home/ (git-ignored). Seeds IndexedDB directly, so each state is
 * independent of onboarding. Headless WebKit reports no safe-area insets, so an iPhone notch (59px)
 * and home indicator (34px) are emulated through the --safe-* variables.
 */
const OUT_DIR = resolve(import.meta.dirname, '../../artifacts/home')
mkdirSync(OUT_DIR, { recursive: true })

const SAFE_AREA_CSS = ':root{--safe-top:59px !important;--safe-bottom:34px !important;}'
const LARGE_TEXT_CSS = 'html{font-size:32px !important}'
const DAY_MS = 86_400_000

const dayKey = (offsetDays: number): string => {
  const d = new Date(Date.now() + offsetDays * DAY_MS)
  d.setHours(12)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** One weigh-in per day ending today. Deterministic wobble so the sparkline has texture. */
function weights(kgs: number[]) {
  const now = Date.now()
  return kgs.map((kg, i) => ({
    userId: 'local', date: dayKey(-(kgs.length - 1 - i)), kg, tz: 'UTC', source: 'manual', note: null, createdAt: now, updatedAt: now,
  }))
}
const ramp = (from: number, to: number, days: number, wobble = 0.35) =>
  Array.from({ length: days }, (_, i) => Math.round((from + ((to - from) * i) / (days - 1) + Math.sin(i * 2.1) * wobble) * 10) / 10)

function goal(targetKg: number, startKg: number, startDaysAgo = 30) {
  const now = Date.now()
  return { userId: 'local', targetKg, targetDate: null, startKg, startDate: dayKey(-startDaysAgo), active: true, createdAt: now, updatedAt: now }
}
function meal(kcal: number, slot = 'lunch', name = 'Chicken bowl') {
  const now = Date.now()
  return { userId: 'local', date: dayKey(0), slot, createdAt: now, updatedAt: now, items: [{ name, grams: 350, kcal, protein: 30, carbs: 50, fat: 12 }] }
}

interface Scenario {
  slug: string
  /** Stored avatar look overrides (e.g. a picked backdrop). */
  avatarLook?: Record<string, string>
  /** Heading height 175 cm by default. */
  profile?: Record<string, unknown>
  rows?: Record<string, Record<string, unknown>[]>
}

const SCENARIOS: Scenario[] = [
  { slug: 'fresh' },
  { slug: 'calibrating', rows: { weights: weights([86.2, 85.8, 86.0]) } },
  {
    slug: 'losing',
    rows: { weights: weights(ramp(88.6, 85.4, 30)), goals: [goal(78, 91)], meals: [meal(620), meal(410, 'breakfast', 'Oats and berries')] },
  },
  {
    slug: 'gaining',
    rows: { weights: weights(ramp(80, 83.2, 30)), goals: [goal(74, 80)], meals: [meal(540)] },
  },
  {
    slug: 'at-goal',
    rows: { weights: weights([...ramp(84, 78.6, 14, 0.2), ...ramp(78.6, 78.3, 26, 0.2)]), goals: [goal(78.5, 90, 60)], meals: [meal(700), meal(480, 'dinner', 'Salmon and rice')] },
  },
  {
    slug: 'underweight',
    rows: { weights: weights(ramp(57, 52.5, 24, 0.2)), goals: [goal(58, 57)], meals: [meal(380, 'lunch', 'Soup')] },
  },
  {
    // Round 1 review: a stored goal the app refuses (54 kg at 175 cm is BMI 17.6) must not budget calories.
    slug: 'refused-goal',
    rows: { weights: weights(ramp(57, 55.4, 24, 0.2)), goals: [goal(54, 57)], meals: [meal(500, 'lunch', 'Soup')] },
  },
  {
    // A valid loss goal overshot into the low range: no full bar, no "9 of 9".
    slug: 'underweight-overshoot',
    rows: { weights: weights(ramp(54, 52, 21, 0.1)), goals: [goal(60, 80, 90)] },
  },
  {
    slug: 'fast-loss',
    rows: { weights: weights(ramp(95, 85, 12, 0.1)), goals: [goal(75, 95, 12)], meals: [meal(600)] },
  },
  {
    slug: 'stale-weigh-in',
    rows: { weights: weights(ramp(90, 88.6, 14, 0.2)).map((w, i, all) => ({ ...w, date: dayKey(-(10 + (all.length - 1 - i))) })), goals: [goal(80, 90, 40)], meals: [meal(400)] },
  },
  {
    slug: 'gap-restart',
    rows: {
      weights: [...weights(Array.from({ length: 30 }, (_, i) => 80 - i * 0.05)).map((w, i) => ({ ...w, date: dayKey(-(54 - i)) })), ...weights([79.2, 79.1])],
      goals: [goal(72, 82, 60)],
    },
  },
  {
    slug: 'lavender',
    rows: { weights: weights(ramp(92, 85.4, 30)), goals: [goal(78, 92)], meals: [meal(620)] },
    avatarLook: { background: 'lavender' },
  },
  {
    slug: 'high-bmi',
    rows: { weights: weights(ramp(126, 123.2, 30, 0.4)), goals: [goal(100, 126, 40)], meals: [meal(900)] },
  },
]

const AVATAR_BASE = { skinTone: 'brown', hairStyle: 'short', hairColor: 'darkBrown', facialHair: 'none', accessory: 'none', hat: 'none', clothingColor: 'teal', background: 'default', bodyBase: 'belly-forward' }
const AVATAR_SETTINGS = { bodyChanges: 'on', expressionMode: 'honest', healthStyle: 'vitality', showBmi: false }
function withAvatar(scenario: Scenario) {
  if (!scenario.avatarLook) return scenario.rows
  return { ...scenario.rows, avatar: [{ userId: 'local', updatedAt: Date.now(), config: { look: { ...AVATAR_BASE, ...scenario.avatarLook }, settings: AVATAR_SETTINGS } }] }
}

async function settle(page: Page, extraCss?: string) {
  await page.addStyleTag({ content: SAFE_AREA_CSS + (extraCss ?? '') })
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(900)
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`${scheme} mode`, () => {
    test.use({ colorScheme: scheme, reducedMotion: 'reduce' })

    for (const scenario of SCENARIOS) {
      test(`home ${scenario.slug}`, async ({ page }) => {
        await seedApp(page, { profile: scenario.profile, rows: withAvatar(scenario) })
        await page.goto('./#/')
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
        await expect(page.locator('.home-hero[aria-busy="false"]')).toBeVisible()
        await settle(page)
        await page.screenshot({ path: resolve(OUT_DIR, `home-${scenario.slug}-${scheme}.png`) })
        // Everything below the hero, so the goal bar and quick log are reviewable too.
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
        await page.waitForTimeout(200)
        await page.screenshot({ path: resolve(OUT_DIR, `home-${scenario.slug}-${scheme}-scrolled.png`) })
      })
    }

    test('home losing at 200% text', async ({ page }) => {
      const scenario = SCENARIOS.find((s) => s.slug === 'losing')!
      await seedApp(page, { rows: scenario.rows })
      await page.goto('./#/')
      await expect(page.locator('.home-hero[aria-busy="false"]')).toBeVisible()
      await settle(page, LARGE_TEXT_CSS)
      await page.screenshot({ path: resolve(OUT_DIR, `home-losing-${scheme}-200.png`) })
      // The cards and quick-log row in the middle of the page: the band the first round never shot.
      await page.getByRole('heading', { name: 'Calories' }).evaluate((el) => el.scrollIntoView({ block: 'start' }))
      await page.waitForTimeout(200)
      await page.screenshot({ path: resolve(OUT_DIR, `home-losing-${scheme}-200-cards.png`) })
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
      await page.waitForTimeout(200)
      await page.screenshot({ path: resolve(OUT_DIR, `home-losing-${scheme}-200-scrolled.png`) })
      await page.screenshot({ path: resolve(OUT_DIR, `home-losing-${scheme}-200-full.png`), fullPage: true })
      // No card may overflow its own box at 200% (a clipped title or number shows up as scrollWidth > clientWidth).
      const clipped = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('[data-slot=card] h2, [data-slot=card] .metric')].filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent),
      )
      expect(clipped).toEqual([])
    })

    test('home fresh at 200% text', async ({ page }) => {
      await seedApp(page)
      await page.goto('./#/')
      await expect(page.locator('.home-hero[aria-busy="false"]')).toBeVisible()
      await settle(page, LARGE_TEXT_CSS)
      await page.screenshot({ path: resolve(OUT_DIR, `home-fresh-${scheme}-200.png`) })
    })

    test('avatar editor sheet', async ({ page }) => {
      const scenario = SCENARIOS.find((s) => s.slug === 'losing')!
      await seedApp(page, { rows: scenario.rows })
      await page.goto('./#/')
      await expect(page.locator('.home-hero[aria-busy="false"]')).toBeVisible()
      await settle(page)
      await page.getByRole('button', { name: 'Edit avatar' }).click()
      const dialog = page.getByRole('dialog')
      await expect(dialog.getByRole('heading', { name: 'Edit avatar' })).toBeVisible()
      await page.waitForTimeout(900)
      await page.screenshot({ path: resolve(OUT_DIR, `editor-${scheme}.png`) })
      // Make a few choices and capture the preview responding.
      await dialog.getByRole('button', { name: 'Plum outfit colour' }).click()
      await dialog.getByRole('button', { name: 'Afro' }).click()
      await dialog.getByRole('button', { name: 'Round glasses' }).click()
      await dialog.getByRole('button', { name: 'Lavender background' }).click()
      await page.waitForTimeout(500)
      await page.screenshot({ path: resolve(OUT_DIR, `editor-edited-${scheme}.png`) })
      // Scroll the sheet to the bottom to see the Body base + Background rows.
      await dialog.getByRole('group', { name: 'Body base' }).evaluate((el) => el.scrollIntoView({ block: 'center' }))
      await page.waitForTimeout(300)
      await page.screenshot({ path: resolve(OUT_DIR, `editor-bottom-${scheme}.png`) })
    })

    test('avatar editor at 200% text still leaves room for option rows', async ({ page }) => {
      const scenario = SCENARIOS.find((s) => s.slug === 'losing')!
      await seedApp(page, { rows: scenario.rows })
      await page.goto('./#/')
      await expect(page.locator('.home-hero[aria-busy="false"]')).toBeVisible()
      await settle(page, LARGE_TEXT_CSS)
      await page.getByRole('button', { name: 'Edit avatar' }).click()
      await expect(page.getByRole('dialog').getByRole('heading', { name: 'Edit avatar' })).toBeVisible()
      await page.waitForTimeout(900)
      await page.screenshot({ path: resolve(OUT_DIR, `editor-200-${scheme}.png`) })
    })

    test('long-press the avatar opens the editor; a tap does not', async ({ page }) => {
      await seedApp(page)
      await page.goto('./#/')
      await expect(page.locator('.home-hero[aria-busy="false"]')).toBeVisible()
      const avatar = page.getByRole('button', { name: /^Your avatar, looking/ })
      await avatar.click()
      await expect(page.getByRole('dialog')).toHaveCount(0)
      const box = (await avatar.boundingBox())!
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      await page.mouse.down()
      await page.waitForTimeout(700)
      await page.mouse.up()
      await expect(page.getByRole('dialog').getByRole('heading', { name: 'Edit avatar' })).toBeVisible()
    })
  })
}

test.describe('lab', () => {
  test.use({ colorScheme: 'light', reducedMotion: 'reduce' })
  test('avatar lab has a back link and a preview note', async ({ page }) => {
    await seedApp(page)
    await page.goto('./#/lab')
    await expect(page.getByRole('link', { name: 'Back to You' })).toBeVisible()
    await expect(page.getByText('This is a preview tool.')).toBeVisible()
    // Release build: no raw band name, f/m/h or FPS next to the figure.
    await expect(page.getByText('Band', { exact: true })).toBeHidden()
    await expect(page.getByTestId('lab-fps')).toBeHidden()
    await settle(page)
    await page.screenshot({ path: resolve(OUT_DIR, 'lab-light.png') })
  })
})

test.describe('small phone', () => {
  test.use({ colorScheme: 'light', reducedMotion: 'reduce', viewport: { width: 375, height: 667 }, screen: { width: 375, height: 667 } })
  const small = SCENARIOS.find((s) => s.slug === 'losing')!

  test('iPhone SE first screen and 200% cards', async ({ page }) => {
    await seedApp(page, { profile: { unitsPref: 'imperial' }, rows: small.rows })
    await page.goto('./#/')
    await expect(page.locator('.home-hero[aria-busy="false"]')).toBeVisible()
    await settle(page)
    await page.screenshot({ path: resolve(OUT_DIR, 'se-losing-light.png') })
    await page.addStyleTag({ content: LARGE_TEXT_CSS })
    await page.waitForTimeout(300)
    await page.getByRole('heading', { name: 'Calories' }).evaluate((el) => el.scrollIntoView({ block: 'start' }))
    await page.waitForTimeout(200)
    await page.screenshot({ path: resolve(OUT_DIR, 'se-losing-light-200-cards.png') })
    const clipped = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('[data-slot=card] h2, [data-slot=card] .metric')].filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent),
    )
    expect(clipped).toEqual([])
  })
})

test.describe('storage trouble', () => {
  test.use({ colorScheme: 'light', reducedMotion: 'reduce' })
  test('a failing read shows a calm message and a way forward, never a blank hero', async ({ page }) => {
    const scenario = SCENARIOS.find((s) => s.slug === 'losing')!
    await seedApp(page, { rows: scenario.rows })
    // Make the weights count fail once, like iOS dropping the IndexedDB connection.
    await page.addInitScript(() => {
      const original = IDBIndex.prototype.count
      let failed = false
      IDBIndex.prototype.count = function (this: IDBIndex, ...args: unknown[]) {
        if (!failed) {
          failed = true
          throw new DOMException('Connection to Indexed Database server lost', 'UnknownError')
        }
        return (original as (...a: unknown[]) => IDBRequest<number>).apply(this, args)
      } as typeof IDBIndex.prototype.count
    })
    // seedApp already sits on this URL, so a hash-only goto would not reload and the init script would never run.
    await page.reload()
    await expect(page.getByText("I can't reach your data right now.")).toBeVisible()
    await expect(page.locator('.home-hero')).toHaveAttribute('aria-busy', 'false')
    await settle(page)
    await page.screenshot({ path: resolve(OUT_DIR, 'home-load-error-light.png') })
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(page.getByRole('heading', { name: 'Weight' })).toBeVisible()
  })
})

test.describe('flows from Home', () => {
  test.use({ colorScheme: 'light', reducedMotion: 'reduce' })

  test('"Set a goal" lands on the Goal card, not at the top of You', async ({ page }) => {
    await seedApp(page)
    await page.goto('./#/')
    await expect(page.locator('.home-hero[aria-busy="false"]')).toBeVisible()
    await page.getByRole('link', { name: 'Set a goal' }).last().click()
    const heading = page.getByRole('heading', { name: 'Goal', exact: true })
    await expect(heading).toBeVisible()
    await expect(heading).toBeInViewport()
    await expect(page).toHaveURL(/#\/you/)
    await settle(page)
    await page.screenshot({ path: resolve(OUT_DIR, 'flow-set-goal-landing.png') })
  })

  test('a weigh-in from the quick-log row brings the avatar back into view under the toast', async ({ page }) => {
    const scenario = SCENARIOS.find((s) => s.slug === 'losing')!
    await seedApp(page, { rows: scenario.rows })
    await page.goto('./#/')
    await expect(page.locator('.home-hero[aria-busy="false"]')).toBeVisible()
    await settle(page)
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    await page.waitForTimeout(200)
    await page.getByRole('region', { name: 'Quick log' }).or(page.locator('section[aria-labelledby=quick-log-title]')).getByRole('button', { name: 'Weigh in' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
    await expect(page.getByRole('status').filter({ hasText: 'Logged. Nice work showing up.' })).toBeVisible()
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(5)
    await page.waitForTimeout(700)
    await page.screenshot({ path: resolve(OUT_DIR, 'flow-weighin-saved.png') })
  })

  test('with Reduce Motion a tap on the avatar still answers, with a hello', async ({ page }) => {
    await seedApp(page)
    await page.goto('./#/')
    await expect(page.locator('.home-hero[aria-busy="false"]')).toBeVisible()
    await page.getByRole('button', { name: /^Your avatar, looking/ }).click()
    await expect(page.getByRole('status')).toHaveText('Hi there!')
  })
})
