import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { seedApp } from '../helpers/seed'
import { expect, test, type Page, type Route } from '@playwright/test'

/**
 * M5 design-review screenshots (390x844 @3x) of the AI estimator UI, light + dark, plus 200% text for
 * the result sheet and the settings card. They go through the REAL adapters and the REAL WebKit key
 * vault: the Gemini request is answered by a Playwright route with canned JSON (no network, no real
 * key). The key typed in is a placeholder that only ever shows as "••••TEST".
 * Output: artifacts/ai/*.png (git-ignored).
 *
 * Headless WebKit reports env(safe-area-inset-*) = 0, so a notch and home indicator are emulated
 * through the --safe-* variables the layout already uses.
 */
const OUT_DIR = resolve(import.meta.dirname, '../../artifacts/ai')
mkdirSync(OUT_DIR, { recursive: true })

const SAFE_AREA_CSS = ':root{--safe-top:59px !important;--safe-bottom:34px !important;}'
const LARGE_TEXT_CSS = 'html{font-size:32px !important}'
const PLACEHOLDER_KEY = 'placeholder-not-a-real-key-TEST'

// ---------- a meal photo (drawn, not a real photo) ----------

const require = createRequire(import.meta.url)
function mealPng(): Buffer {
  const { Resvg } = require('@resvg/resvg-js') as { Resvg: new (svg: string, options?: object) => { render(): { asPng(): Buffer } } }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900" viewBox="0 0 1200 900">
    <rect width="1200" height="900" fill="#b98b5e"/>
    <rect y="0" width="1200" height="900" fill="url(#wood)" opacity="0.25"/>
    <defs><linearGradient id="wood" x1="0" x2="1"><stop offset="0" stop-color="#6b4423"/><stop offset="1" stop-color="#d9b48a"/></linearGradient></defs>
    <circle cx="600" cy="450" r="380" fill="#f4f1ea"/><circle cx="600" cy="450" r="330" fill="#fbfaf6" stroke="#e1dbcd" stroke-width="10"/>
    <ellipse cx="450" cy="400" rx="170" ry="130" fill="#c8561f"/><ellipse cx="450" cy="400" rx="140" ry="100" fill="#d9712f"/>
    <circle cx="395" cy="370" r="26" fill="#a93f12"/><circle cx="470" cy="420" r="30" fill="#a93f12"/><circle cx="500" cy="350" r="22" fill="#a93f12"/>
    <ellipse cx="760" cy="520" rx="160" ry="120" fill="#fff9e6"/><ellipse cx="760" cy="505" rx="130" ry="85" fill="#fffdf4"/>
    <ellipse cx="640" cy="640" rx="140" ry="70" fill="#e0a85a" transform="rotate(-18 640 640)"/><ellipse cx="640" cy="632" rx="120" ry="52" fill="#edbf74" transform="rotate(-18 640 632)"/>
    <circle cx="560" cy="250" r="34" fill="#5c9b3c"/><circle cx="600" cy="230" r="22" fill="#79b54f"/>
  </svg>`
  return new Resvg(svg).render().asPng()
}

// ---------- the mocked Gemini ----------

const MEAL = {
  reasoning: 'A dinner plate (about 27 cm) with a chicken curry, basmati rice and a piece of naan. The curry looks creamy, so likely cooked with oil or ghee.',
  items: [
    { name: 'Chicken tikka masala', portion_desc: 'about 1 cup of curry', grams_low: 180, grams_mid: 240, grams_high: 320, kcal_per_100g: 150, protein_g: 30, carbs_g: 18, fat_g: 18, confidence: 'medium' },
    { name: 'Basmati rice, cooked', portion_desc: 'a heaped half plate', grams_low: 150, grams_mid: 200, grams_high: 260, kcal_per_100g: 130, protein_g: 5, carbs_g: 56, fat_g: 1, confidence: 'high' },
    { name: 'Naan bread', portion_desc: 'one piece, torn', grams_low: 50, grams_mid: 90, grams_high: 110, kcal_per_100g: 290, protein_g: 8, carbs_g: 47, fat_g: 7, confidence: 'low' },
  ],
  hidden_additions: [
    { name: 'Ghee or cooking oil', kcal: 90 },
    { name: 'Cream in the sauce', kcal: 60 },
  ],
  notes: 'Portion sizes are hard to judge from above.',
}
const interaction = (body: unknown) => ({ id: 'int_1', status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify(body) }] }] })

const GEMINI_429_DAILY = {
  error: {
    code: 429,
    message: 'You exceeded your current quota. Please retry in 4h58m5s.',
    status: 'RESOURCE_EXHAUSTED',
    details: [
      { '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaMetric: 'generate_content_free_tier_requests', quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier', quotaDimensions: { model: 'gemini-3.5-flash-lite' }, quotaValue: '500' }] },
      { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '17885s' },
    ],
  },
}

/** Same plate with a long item name and a long hidden addition: checks that names and chips wrap instead of clipping. */
const LONG_MEAL = {
  ...MEAL,
  items: [
    { ...MEAL.items[0], name: 'Grilled chicken caesar salad with parmesan and croutons' },
    ...MEAL.items.slice(1),
  ],
  hidden_additions: [...MEAL.hidden_additions, { name: 'Creamy caesar dressing poured over the whole salad', kcal: 160 }],
}

type Mode = 'ok' | 'ok-long' | 'rate-limit-day' | 'network' | 'network-followup' | 'held'
interface Mock {
  mode: Mode
  /** While 'held', requests wait here. */
  gate: Promise<void>
  release(): void
}

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type,x-goog-api-key', 'access-control-allow-methods': 'POST, GET, OPTIONS' }

async function mockGemini(page: Page): Promise<Mock> {
  let release: () => void = () => undefined
  const mock: Mock = { mode: 'ok', gate: new Promise<void>((resolve) => (release = resolve)), release: () => release() }
  await page.route('https://generativelanguage.googleapis.com/**', async (route: Route) => {
    const request = route.request()
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    if (mock.mode === 'held') await mock.gate
    if (mock.mode === 'network') return route.abort('failed')
    // A first request works; every later one (a correction, "what did I miss?") fails to connect.
    if (mock.mode === 'network-followup') {
      mock.mode = 'network'
      return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(interaction(MEAL)) })
    }
    if (mock.mode === 'ok-long') return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(interaction(LONG_MEAL)) })
    if (mock.mode === 'rate-limit-day') return route.fulfill({ status: 429, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(GEMINI_429_DAILY) })
    return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(interaction(MEAL)) })
  })
  return mock
}

// ---------- page helpers ----------

async function settle(page: Page, ms = 500) {
  await page.addStyleTag({ content: SAFE_AREA_CSS })
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(ms)
}

async function shot(page: Page, name: string, scheme: string) {
  await page.screenshot({ path: resolve(OUT_DIR, `${name}-${scheme}.png`) })
}

async function scrollSheetToEnd(page: Page) {
  await page.getByRole('dialog').evaluate((dialog) => {
    for (const el of dialog.querySelectorAll<HTMLElement>('[class*="overflow-y-auto"]')) el.scrollTop = el.scrollHeight
  })
  await page.waitForTimeout(250)
}

async function openFromFab(page: Page, label: RegExp) {
  await page.getByRole('button', { name: 'Add entry' }).click()
  await page.getByRole('dialog').getByRole('button', { name: label }).click()
  await expect(page.getByRole('dialog').getByRole('heading', { name: /Photo estimate|Describe a meal/ })).toBeVisible()
}

/** Paste the placeholder key through the real UI, so the real WebKit vault is exercised. */
async function saveKeyViaUi(page: Page) {
  await page.goto('./#/you')
  const card = page.getByRole('region', { name: 'AI meal estimates' })
  await card.waitFor()
  const gemini = card.getByTestId('provider-gemini')
  await gemini.getByRole('button', { expanded: false }).first().click()
  const panel = card.getByTestId('panel-gemini')
  await panel.getByLabel('Paste your key').fill(PLACEHOLDER_KEY)
  await panel.getByRole('checkbox', { name: /I understand Google may use what I send/ }).click()
  await panel.getByRole('button', { name: 'Save key' }).click()
  await expect(panel.getByTestId('key-mask-gemini')).toHaveText('••••TEST')
  return { card, panel }
}

async function pickMealPhoto(page: Page) {
  await page.getByTestId('photo-pick-input').setInputFiles({ name: 'lunch.png', mimeType: 'image/png', buffer: mealPng() })
  await expect(page.getByRole('button', { name: 'Analyze' })).toBeVisible()
  await page.getByAltText('Your meal photo').first().evaluate((img) => (img as HTMLImageElement).decode())
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`${scheme} mode`, () => {
    test.use({ colorScheme: scheme, reducedMotion: 'reduce' })

    test.beforeEach(async ({ page }) => {
      await seedApp(page)
    })

    test('photo start without a key', async ({ page }) => {
      await page.goto('./#/log')
      await openFromFab(page, /^Photo/)
      await expect(page.getByTestId('no-key-prompt')).toBeVisible()
      await settle(page, 700)
      await shot(page, 'photo-nokey', scheme)
    })

    test('"Set up AI" lands on the You tab with the Gemini panel open', async ({ page }) => {
      await page.goto('./#/log')
      await openFromFab(page, /^Photo/)
      await page.getByRole('button', { name: 'Set up AI' }).click()
      await expect(page.getByRole('dialog')).toBeHidden()
      await expect(page).toHaveURL(/#\/you$/)
      await expect(page.getByTestId('panel-gemini')).toBeVisible()
      await expect(page.getByTestId('panel-gemini').getByLabel('Paste your key')).toBeVisible()
      await settle(page, 800)
      await shot(page, 'ai-setup-from-sheet', scheme)
    })

    test('describe start without a key', async ({ page }) => {
      await page.goto('./#/log')
      await openFromFab(page, /^Describe/)
      await expect(page.getByTestId('no-key-prompt')).toBeVisible()
      await settle(page, 700)
      await shot(page, 'describe-nokey', scheme)
    })

    test('photo flow: start, preview with hint, analyzing, result, add', async ({ page }) => {
      const mock = await mockGemini(page)
      await saveKeyViaUi(page)
      await page.goto('./#/log')
      await openFromFab(page, /^Photo/)
      await expect(page.getByText('Take photo')).toBeVisible()
      await settle(page, 700)
      await shot(page, 'photo-start', scheme)

      await pickMealPhoto(page)
      await page.getByRole('textbox', { name: /A hint/ }).fill('chicken curry, small naan')
      await page.getByRole('textbox', { name: /A hint/ }).blur()
      await page.waitForTimeout(400)
      await shot(page, 'photo-preview-hint', scheme)

      mock.mode = 'held'
      await page.getByRole('button', { name: 'Analyze' }).click()
      await expect(page.getByTestId('analyzing')).toBeVisible()
      await page.waitForTimeout(500)
      await shot(page, 'photo-analyzing', scheme)
      mock.mode = 'ok'
      mock.release()

      await expect(page.getByText('What the AI saw')).toBeVisible()
      await page.waitForTimeout(500)
      await shot(page, 'photo-result-top', scheme)
      await page.getByRole('dialog').evaluate((dialog) => {
        const item = dialog.querySelector('[data-testid="draft-item"]')
        item?.scrollIntoView({ block: 'start' })
      })
      await page.waitForTimeout(300)
      await shot(page, 'photo-result-items', scheme)
      await scrollSheetToEnd(page)
      await shot(page, 'photo-result-bottom', scheme)

      // 200% text on the result.
      await page.addStyleTag({ content: LARGE_TEXT_CSS })
      await page.getByRole('dialog').evaluate((dialog) => {
        for (const el of dialog.querySelectorAll<HTMLElement>('[class*="overflow-y-auto"]')) el.scrollTop = 0
      })
      await page.waitForTimeout(400)
      await shot(page, 'photo-result-200', scheme)
      await scrollSheetToEnd(page)
      await shot(page, 'photo-result-200-end', scheme)
    })

    test('photo flow: add to day shows the toast and the entry in the log', async ({ page }) => {
      await mockGemini(page)
      await saveKeyViaUi(page)
      await page.goto('./#/log')
      await openFromFab(page, /^Photo/)
      await pickMealPhoto(page)
      await page.getByRole('button', { name: 'Analyze' }).click()
      await expect(page.getByText('What the AI saw')).toBeVisible()
      await page.getByRole('button', { name: /^Add to / }).click()
      await expect(page.getByText(/^Added to /)).toBeVisible()
      await page.waitForTimeout(900)
      await shot(page, 'photo-added-log', scheme)
    })

    test('photo errors: daily rate limit and no connection', async ({ page }) => {
      const mock = await mockGemini(page)
      await saveKeyViaUi(page)
      await page.goto('./#/log')
      await openFromFab(page, /^Photo/)
      await pickMealPhoto(page)
      await page.getByRole('textbox', { name: /A hint/ }).fill('chicken curry, small naan')

      mock.mode = 'rate-limit-day'
      await page.getByRole('button', { name: 'Analyze' }).click()
      await expect(page.getByRole('alert')).toContainText("Today's free limit is used up")
      await page.waitForTimeout(500)
      await shot(page, 'photo-error-429', scheme)

      mock.mode = 'network'
      await page.getByRole('button', { name: 'Analyze again' }).click()
      await expect(page.getByRole('alert')).toContainText("Couldn't reach")
      await page.waitForTimeout(500)
      await shot(page, 'photo-error-network', scheme)
    })

    test('describe flow: input and result', async ({ page }) => {
      await mockGemini(page)
      await saveKeyViaUi(page)
      await page.goto('./#/log')
      await openFromFab(page, /^Describe/)
      await settle(page, 700)
      await shot(page, 'describe-start', scheme)
      await page.getByRole('textbox', { name: /What did you eat/ }).fill('chicken tikka masala with rice and a naan')
      await page.getByRole('textbox', { name: /What did you eat/ }).blur()
      await page.waitForTimeout(300)
      await shot(page, 'describe-typed', scheme)
      await page.getByRole('button', { name: 'Analyze' }).click()
      await expect(page.getByText('What the AI saw')).toBeVisible()
      await page.waitForTimeout(500)
      await shot(page, 'describe-result', scheme)
    })

    test('leaving for AI settings after an error keeps the photo, and the sheet picks it up again', async ({ page }) => {
      const mock = await mockGemini(page)
      await saveKeyViaUi(page)
      await page.goto('./#/log')
      await openFromFab(page, /^Photo/)
      await pickMealPhoto(page)
      await page.getByRole('textbox', { name: /A hint/ }).fill('chicken curry, small naan')
      mock.mode = 'rate-limit-day'
      await page.getByRole('button', { name: 'Analyze' }).click()
      await expect(page.getByRole('alert')).toContainText("Today's free limit is used up")
      await page.waitForTimeout(400)
      await shot(page, 'photo-error-429-v2', scheme)

      // "Analyze again" is the quiet button now; Enter it myself / AI settings are the next steps.
      await page.getByRole('alert').getByRole('button', { name: 'AI settings' }).click()
      await expect(page).toHaveURL(/#\/you$/)
      await page.goto('./#/log')
      await openFromFab(page, /^Photo/)
      await expect(page.getByRole('textbox', { name: /A hint/ })).toHaveValue('chicken curry, small naan')
      await expect(page.getByText(/Picked up where you left off/)).toBeVisible()
      await page.waitForTimeout(400)
      await shot(page, 'photo-restored', scheme)
    })

    test('typed-but-unsent correction asks before Add; follow-up result sits under its buttons', async ({ page }) => {
      await mockGemini(page)
      await saveKeyViaUi(page)
      await page.goto('./#/log')
      await openFromFab(page, /^Photo/)
      await pickMealPhoto(page)
      await page.getByRole('button', { name: 'Analyze' }).click()
      await expect(page.getByText('What the AI saw')).toBeVisible()

      await page.getByRole('button', { name: 'What did I miss?' }).click()
      await expect(page.getByRole('status').filter({ hasText: /Nothing else spotted|Added \d/ })).toBeVisible()
      await page.waitForTimeout(500)
      await shot(page, 'photo-missed-notice', scheme)

      await page.getByRole('textbox', { name: /Tell the AI what to change/ }).fill('actually no rice, and two naans')
      await page.getByRole('textbox', { name: /Tell the AI what to change/ }).blur()
      await page.getByRole('button', { name: /^Add to / }).click()
      await expect(page.getByText(/You typed a change that wasn't sent/)).toBeVisible()
      await page.waitForTimeout(400)
      await shot(page, 'photo-unsent-correction', scheme)
      await page.addStyleTag({ content: LARGE_TEXT_CSS })
      await page.waitForTimeout(400)
      await shot(page, 'photo-unsent-correction-200', scheme)
    })

    test('failed correction keeps its text and offers Try again; removed item can be undone; empty state', async ({ page }) => {
      const mock = await mockGemini(page)
      await saveKeyViaUi(page)
      await page.goto('./#/log')
      await openFromFab(page, /^Photo/)
      await pickMealPhoto(page)
      mock.mode = 'ok-long'
      await page.getByRole('button', { name: 'Analyze' }).click()
      await expect(page.getByText('What the AI saw')).toBeVisible()
      await page.waitForTimeout(400)
      await shot(page, 'photo-longnames', scheme)

      mock.mode = 'network'
      await page.getByRole('textbox', { name: /Tell the AI what to change/ }).fill('actually two naans')
      await page.getByRole('button', { name: 'Update the estimate' }).click()
      const alert = page.getByRole('alert').filter({ hasText: /reach/ })
      await expect(alert).toBeVisible({ timeout: 30_000 })
      await expect(page.getByRole('textbox', { name: /Tell the AI what to change/ })).toHaveValue('actually two naans')
      await expect(alert.getByRole('button', { name: 'Try again' })).toBeVisible()
      await expect(alert.getByRole('button', { name: 'Enter it myself' })).toBeVisible()
      await alert.scrollIntoViewIfNeeded()
      await page.waitForTimeout(400)
      await shot(page, 'photo-followup-error', scheme)

      await alert.getByRole('button', { name: 'Dismiss' }).click()
      await page.getByRole('button', { name: /^Remove Naan bread/ }).click()
      await expect(page.getByTestId('removed-item')).toContainText('Removed Naan bread')
      await page.getByTestId('removed-item').scrollIntoViewIfNeeded()
      await page.waitForTimeout(300)
      await shot(page, 'photo-removed-undo', scheme)

      for (const name of [/^Remove Grilled chicken/, /^Remove Basmati rice/]) await page.getByRole('button', { name }).click()
      for (const name of [/Ghee or cooking oil/, /Cream in the sauce/, /Creamy caesar dressing/]) await page.getByRole('button', { name, pressed: true }).click()
      await expect(page.getByTestId('draft-empty')).toBeVisible()
      await page.getByRole('dialog').evaluate((dialog) => {
        for (const el of dialog.querySelectorAll<HTMLElement>('[class*="overflow-y-auto"]')) el.scrollTop = 0
      })
      await page.waitForTimeout(400)
      await shot(page, 'photo-empty-draft', scheme)
    })

    test('the "Add" with the small-thumbnail switch works in a normal profile', async ({ page }) => {
      await mockGemini(page)
      await saveKeyViaUi(page)
      await page.goto('./#/log')
      await openFromFab(page, /^Photo/)
      await pickMealPhoto(page)
      await page.getByRole('button', { name: 'Analyze' }).click()
      await expect(page.getByText('What the AI saw')).toBeVisible()
      await page.getByRole('switch', { name: 'Save a small thumbnail' }).click()
      await page.getByRole('button', { name: /^Add to / }).click()
      await expect(page.getByText(/^Added to /)).toBeVisible()
      // The sheet closed and the meal exists, thumbnail or not.
      await expect(page.getByRole('dialog')).toBeHidden()
    })

    test('photo start on a small phone: the hint is above the fold', async ({ page }) => {
      await mockGemini(page)
      await saveKeyViaUi(page)
      await page.setViewportSize({ width: 375, height: 667 })
      await page.goto('./#/log')
      await openFromFab(page, /^Photo/)
      await pickMealPhoto(page)
      const hint = page.getByRole('textbox', { name: /A hint/ })
      await page.waitForTimeout(500)
      const box = await hint.boundingBox()
      const footer = await page.getByRole('button', { name: 'Analyze' }).boundingBox()
      expect(box && footer && box.y + box.height <= footer.y).toBe(true)
      await shot(page, 'photo-preview-se', scheme)
    })

    test('settings card: no key, key saved (masked), custom endpoint error', async ({ page }) => {
      await page.goto('./#/you')
      const card = page.getByRole('region', { name: 'AI meal estimates' })
      await card.waitFor()
      await settle(page)
      await card.evaluate((el) => el.scrollIntoView({ block: 'start' }))
      await page.evaluate(() => window.scrollBy(0, -12))
      await page.waitForTimeout(250)
      await shot(page, 'ai-card-nokey', scheme)

      // Gemini expanded: disclosure before the first key.
      await card.getByTestId('provider-gemini').getByRole('button', { expanded: false }).first().click()
      await page.waitForTimeout(250)
      await card.getByTestId('panel-gemini').evaluate((el) => el.scrollIntoView({ block: 'start' }))
      await page.waitForTimeout(250)
      await shot(page, 'ai-card-gemini-disclosure', scheme)

      // Save the key: masked afterwards, with models and the test button.
      const panel = card.getByTestId('panel-gemini')
      await panel.getByLabel('Paste your key').fill(PLACEHOLDER_KEY)
      await panel.getByRole('checkbox', { name: /I understand Google may use what I send/ }).click()
      await panel.getByRole('button', { name: 'Save key' }).click()
      await expect(panel.getByTestId('key-mask-gemini')).toHaveText('••••TEST')
      await panel.getByTestId('key-mask-gemini').evaluate((el) => el.scrollIntoView({ block: 'start' }))
      await page.evaluate(() => window.scrollBy(0, -80))
      await page.waitForTimeout(300)
      await shot(page, 'ai-card-key-saved', scheme)
      await panel.getByRole('button', { name: 'Test connection' }).evaluate((el) => el.scrollIntoView({ block: 'center' }))
      await page.waitForTimeout(250)
      await shot(page, 'ai-card-key-saved-lower', scheme)

      // Custom endpoint with an address the allowlist refuses.
      await card.getByTestId('provider-gemini').getByRole('button', { expanded: true }).first().click()
      await card.getByTestId('provider-custom').getByRole('button', { expanded: false }).first().click()
      const custom = card.getByTestId('panel-custom')
      await custom.getByLabel('Web address (base URL)').fill('https://api.example.com/v1')
      await custom.getByLabel('Model name').click()
      await expect(custom.getByRole('alert').filter({ hasText: /allowlist/ })).toBeVisible()
      await custom.getByLabel('Web address (base URL)').evaluate((el) => el.scrollIntoView({ block: 'center' }))
      await page.waitForTimeout(300)
      await shot(page, 'ai-card-custom-error', scheme)
    })

    test('settings card at 200% text', async ({ page }) => {
      await page.goto('./#/you')
      const card = page.getByRole('region', { name: 'AI meal estimates' })
      await card.waitFor()
      await settle(page)
      await page.addStyleTag({ content: LARGE_TEXT_CSS })
      await page.waitForTimeout(300)
      await card.evaluate((el) => el.scrollIntoView({ block: 'start' }))
      await page.waitForTimeout(250)
      await shot(page, 'ai-card-200', scheme)
      await card.getByTestId('provider-groq').getByRole('button', { expanded: false }).first().click()
      await card.getByTestId('panel-groq').evaluate((el) => el.scrollIntoView({ block: 'start' }))
      await page.waitForTimeout(300)
      await shot(page, 'ai-card-groq-200', scheme)
    })
  })
}
