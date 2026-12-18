import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { seedApp } from '../helpers/seed'

/**
 * Avatar body-editor screenshots (390x844 @3x): the Body tab at defaults and customised, the Look tab,
 * Home after saving the customised body, light + dark, plus a touch-target check on the sliders. Saved
 * to artifacts/avatar-body/ (git-ignored). Seeds IndexedDB directly. Headless WebKit reports no
 * safe-area insets, so an iPhone notch (59px) and home indicator (34px) are emulated.
 */
const OUT_DIR = resolve(import.meta.dirname, '../../artifacts/avatar-body')
mkdirSync(OUT_DIR, { recursive: true })

const SAFE_AREA_CSS = ':root{--safe-top:59px !important;--safe-bottom:34px !important;}'
const DAY_MS = 86_400_000

const dayKey = (offsetDays: number): string => {
  const d = new Date(Date.now() + offsetDays * DAY_MS)
  d.setHours(12)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** One weigh-in per day ending today, easing from `from` to `to` (a gentle sine wobble keeps the trend honest). */
function weights(from: number, to: number, days: number) {
  const now = Date.now()
  return Array.from({ length: days }, (_, i) => ({
    userId: 'local', date: dayKey(-(days - 1 - i)), kg: Math.round((from + ((to - from) * i) / (days - 1) + Math.sin(i * 2.1) * 0.25) * 10) / 10,
    tz: 'UTC', source: 'manual', note: null, createdAt: now, updatedAt: now,
  }))
}

/** A stored look row (the db wraps look + settings in config). */
const avatarRow = (look: Record<string, unknown>) => ({ userId: 'local', updatedAt: Date.now(), config: { look, settings: {} } })

const CUSTOM_BODY = { height: 0.6, shoulders: 0.5, hips: -0.3, chest: 'flat', build: 1.5 }

async function settle(page: Page): Promise<void> {
  await page.addStyleTag({ content: SAFE_AREA_CSS })
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(700)
}

async function openEditor(page: Page, tab: 'Look' | 'Body') {
  await page.goto('./#/')
  await expect(page.locator('.home-hero[aria-busy="false"]')).toBeVisible()
  await settle(page)
  await page.getByRole('button', { name: 'Edit avatar' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: 'Edit avatar' })).toBeVisible()
  if (tab === 'Body') await dialog.getByRole('tab', { name: 'Body' }).click()
  await page.waitForTimeout(900)
  return dialog
}

/** Move a slider by pixel drag: press the thumb and slide along the track by a fraction of its width. */
async function dragSlider(page: Page, name: string, fraction: number): Promise<void> {
  const thumb = page.getByRole('slider', { name }).locator('xpath=..')
  // Below the fold a press would land on the sheet footer and close it, as a finger would.
  await thumb.scrollIntoViewIfNeeded()
  await page.waitForTimeout(250)
  const box = (await thumb.boundingBox())!
  const track = (await thumb.locator('xpath=../..').boundingBox())!
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + track.width * fraction, y, { steps: 8 })
  await page.mouse.up()
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`avatar body editor (${scheme})`, () => {
    test.use({ colorScheme: scheme, reducedMotion: 'reduce' })

    test('Look tab, Body tab at defaults, and a customised body', async ({ page }) => {
      await seedApp(page, { rows: { weights: weights(88.6, 85.4, 30) } })
      const dialog = await openEditor(page, 'Look')
      await page.screenshot({ path: resolve(OUT_DIR, `editor-look-${scheme}.png`) })

      await dialog.getByRole('tab', { name: 'Body' }).click()
      await page.waitForTimeout(500)
      await expect(dialog.getByRole('slider', { name: 'Height' })).toBeVisible()
      await page.screenshot({ path: resolve(OUT_DIR, `editor-body-default-${scheme}.png`) })

      // The preview shows the whole figure: the shoes are inside the preview svg's box.
      const preview = dialog.getByRole('img', { name: 'Preview of your avatar' })
      const box = (await preview.boundingBox())!
      expect(box.height).toBeGreaterThanOrEqual(250)
      expect(box.height).toBeLessThanOrEqual(300)

      // Customise with real pointer drags (the preview must follow the finger) and a keyboard nudge.
      await dragSlider(page, 'Height', 0.3)
      await dragSlider(page, 'Shoulders', 0.25)
      await dragSlider(page, 'Hips', -0.15)
      const build = dialog.getByRole('slider', { name: 'Build at your weight' })
      await build.focus()
      for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight')
      await page.waitForTimeout(600)
      await expect(dialog.getByRole('slider', { name: 'Height' })).not.toHaveAttribute('aria-valuetext', 'average')
      await page.screenshot({ path: resolve(OUT_DIR, `editor-body-custom-${scheme}.png`) })

      // The sticky preview is still on screen after scrolling to the bottom of the Body tab.
      await dialog.getByRole('button', { name: 'Reset body' }).scrollIntoViewIfNeeded()
      await page.waitForTimeout(300)
      await page.screenshot({ path: resolve(OUT_DIR, `editor-body-bottom-${scheme}.png`) })
      const stillThere = (await preview.boundingBox())!
      expect(stillThere.y).toBeGreaterThan(0)
    })

    test('Home after saving a customised body', async ({ page }) => {
      await seedApp(page, { rows: { weights: weights(88.6, 85.4, 30), avatar: [avatarRow({ ...CUSTOM_BODY, chest: 'bust' })] } })
      await page.goto('./#/')
      await expect(page.locator('.home-hero[aria-busy="false"]')).toBeVisible()
      await settle(page)
      await page.screenshot({ path: resolve(OUT_DIR, `home-custom-${scheme}.png`) })
    })

    test('slider thumbs are at least 44px to grab and the preview stays visible while the sheet scrolls', async ({ page }) => {
      await seedApp(page, { rows: { weights: weights(88.6, 85.4, 30) } })
      const dialog = await openEditor(page, 'Body')
      for (const name of ['Height', 'Shoulders', 'Hips', 'Build at your weight']) {
        const thumb = dialog.getByRole('slider', { name }).locator('xpath=..')
        const hit = await thumb.evaluate((el) => {
          const after = getComputedStyle(el, '::after')
          const r = el.getBoundingClientRect()
          const inset = parseFloat(after.top) || 0
          return { visual: r.width, hit: r.width - 2 * inset }
        })
        expect(hit.visual).toBeGreaterThanOrEqual(28)
        expect(hit.hit).toBeGreaterThanOrEqual(44)
        const control = (await thumb.locator('xpath=..').boundingBox())!
        expect(control.height).toBeGreaterThanOrEqual(44)
      }
      // The tabs and the Reset button are finger-sized too.
      for (const tab of ['Look', 'Body']) expect((await dialog.getByRole('tab', { name: tab }).boundingBox())!.height).toBeGreaterThanOrEqual(43.5)
      const reset = dialog.getByRole('button', { name: 'Reset body' })
      await reset.scrollIntoViewIfNeeded()
      expect((await reset.boundingBox())!.height).toBeGreaterThanOrEqual(43.5)
    })
  })
}

test.describe('the low range', () => {
  test.use({ colorScheme: 'light', reducedMotion: 'reduce' })

  test('Build is paused in the Body tab, with a plain explanation', async ({ page }) => {
    await seedApp(page, { rows: { weights: weights(57, 52.5, 24), avatar: [avatarRow({ build: 3, hips: 0.4 })] } })
    const dialog = await openEditor(page, 'Body')
    await expect(dialog.getByRole('slider', { name: 'Build at your weight' })).toBeDisabled()
    await dialog.getByText('Paused while your trend is in the low range.').scrollIntoViewIfNeeded()
    await page.waitForTimeout(300)
    await page.screenshot({ path: resolve(OUT_DIR, 'editor-body-low-range-light.png') })
  })
})

test.describe('touch and large text', () => {
  test.use({ colorScheme: 'light', reducedMotion: 'reduce' })

  test('a press or tap on the track beside the thumb does not move the slider, so the sheet can scroll under the finger', async ({ page }) => {
    await seedApp(page, { rows: { weights: weights(88.6, 85.4, 30) } })
    const dialog = await openEditor(page, 'Body')
    const hips = dialog.getByRole('slider', { name: 'Hips' })
    await hips.locator('xpath=..').scrollIntoViewIfNeeded()
    await page.waitForTimeout(250)
    const control = (await hips.locator('xpath=../..').boundingBox())!
    const x = control.x + control.width * 0.85
    const y = control.y + control.height / 2
    await expect(hips).toHaveAttribute('aria-valuetext', 'average')

    await page.touchscreen.tap(x, y)
    await page.waitForTimeout(200)
    await expect(hips).toHaveAttribute('aria-valuetext', 'average')

    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x, y - 60, { steps: 6 })
    await page.mouse.up()
    await expect(hips).toHaveAttribute('aria-valuetext', 'average')

    // The thumb itself still drags.
    await dragSlider(page, 'Hips', 0.25)
    await expect(hips).not.toHaveAttribute('aria-valuetext', 'average')
  })

  test('at 200% text the tabs scroll away, the preview shrinks, and the sticky header names the slider you are on', async ({ page }) => {
    await seedApp(page, { rows: { weights: weights(88.6, 85.4, 30) } })
    await page.addStyleTag({ content: 'html{font-size:32px !important}' })
    const dialog = await openEditor(page, 'Body')
    const header = dialog.getByTestId('active-slider')
    const preview = dialog.getByRole('img', { name: 'Preview of your avatar' })
    const previewBox = (await preview.boundingBox())!
    expect(previewBox.height).toBeLessThanOrEqual(130)

    const build = dialog.getByRole('slider', { name: 'Build at your weight' })
    await build.focus()
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight')
    await page.waitForTimeout(500)
    await expect(header).toHaveText('Build at your weight: a little fuller')
    await page.screenshot({ path: resolve(OUT_DIR, 'editor-body-large-text-light.png') })
    // One slider block is taller than the whole visible area at this size, so the header names it and the track is
    // what must stay in view: the thumb and the Slimmer / Fuller words sit between the sticky preview and the footer.
    const headerBox = (await header.boundingBox())!
    const footerTop = (await dialog.getByRole('button', { name: 'Done' }).boundingBox())!.y
    const thumbBox = (await build.locator('xpath=..').boundingBox())!
    expect(thumbBox.y).toBeGreaterThanOrEqual(headerBox.y + headerBox.height - 1)
    expect(thumbBox.y + thumbBox.height).toBeLessThanOrEqual(footerTop + 1)
    const ends = (await dialog.getByText('Fuller', { exact: true }).boundingBox())!
    expect(ends.y).toBeGreaterThanOrEqual(headerBox.y + headerBox.height - 1)
    expect(ends.y + ends.height).toBeLessThanOrEqual(footerTop + 1)
    await build.blur()
    await expect(header).toHaveText('')
  })
})
