import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { seedApp } from './helpers/seed'
import { expect, test, type Page } from '@playwright/test'

/**
 * Design-review screenshots (390x844 @3x) of every tab and the FAB sheet, light + dark, plus the
 * same at 200% text, saved to artifacts/m1/ (git-ignored). Run with `npm run screenshots`.
 *
 * Headless WebKit reports env(safe-area-inset-*) = 0, so an iPhone 17 Pro-style notch (59px) and
 * home indicator (34px) are emulated through the --safe-* variables the layout already uses.
 */
const OUT_DIR = resolve(import.meta.dirname, '../artifacts/m1')
mkdirSync(OUT_DIR, { recursive: true })

const SAFE_AREA_CSS = ':root{--safe-top:59px !important;--safe-bottom:34px !important;}'
const LARGE_TEXT_CSS = 'html{font-size:32px !important}'

const TABS = [
  { slug: 'home', hash: '#/', ready: (page: Page) => page.getByText('Welcome! Log anything to wake me up.') },
  { slug: 'log', hash: '#/log', ready: (page: Page) => page.getByRole('heading', { level: 1, name: 'Log' }) },
  {
    slug: 'calendar',
    hash: '#/calendar',
    ready: (page: Page) => page.getByRole('heading', { level: 1, name: 'Calendar' }),
  },
  { slug: 'you', hash: '#/you', ready: (page: Page) => page.getByRole('heading', { level: 1, name: 'You' }) },
] as const

/** Diagnostics is collapsed on You: expand it and scroll it to the top for its own shot. */
async function openDiagnostics(page: Page) {
  const toggle = page.getByRole('button', { name: 'Diagnostics' })
  await toggle.click()
  await page.getByRole('heading', { name: 'Diagnostics' }).evaluate((el) => el.scrollIntoView({ block: 'start' }))
  await page.evaluate(() => window.scrollBy(0, -80))
}

async function settle(page: Page) {
  await page.addStyleTag({ content: SAFE_AREA_CSS })
  await page.evaluate(() => document.fonts.ready)
  // Let entrance transitions finish.
  await page.waitForTimeout(400)
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`${scheme} mode`, () => {
  test.beforeEach(async ({ page }) => {
    await seedApp(page)
  })

    test.use({ colorScheme: scheme, reducedMotion: 'reduce' })

    for (const tab of TABS) {
      test(`${tab.slug}`, async ({ page }) => {
        await page.goto(`./${tab.hash}`)
        await expect(tab.ready(page)).toBeVisible()
        await settle(page)
        await page.screenshot({ path: resolve(OUT_DIR, `${tab.slug}-${scheme}.png`) })
        if (tab.slug === 'you') {
          // Scrolled viewport shots of the Diagnostics card (fullPage would draw the fixed tab bar mid-page).
          await openDiagnostics(page)
          await page.waitForTimeout(150)
          await page.screenshot({ path: resolve(OUT_DIR, `you-diagnostics-${scheme}.png`) })
          await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
          await page.waitForTimeout(150)
          await page.screenshot({ path: resolve(OUT_DIR, `you-bottom-${scheme}.png`) })
        }
      })
    }

    test('fab sheet', async ({ page }) => {
      await page.goto('./#/')
      await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
      await settle(page)
      await page.getByRole('button', { name: 'Add entry' }).click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await page.waitForTimeout(700)
      await page.screenshot({ path: resolve(OUT_DIR, `fab-sheet-${scheme}.png`) })
    })

    test('toast over the fab sheet', async ({ page }) => {
      await page.goto('./#/')
      await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
      await settle(page)
      await page.getByRole('button', { name: 'Add entry' }).click()
      await page.getByRole('dialog').getByRole('button', { name: /^Weigh in/ }).click()
      await page.getByRole('textbox', { name: 'Weight' }).fill('80')
      await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
      await expect(page.locator('[data-sonner-toast]').filter({ hasText: 'Weighed in' })).toBeVisible()
      await page.getByRole('button', { name: 'Add entry' }).click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await page.waitForTimeout(700)
      await page.screenshot({ path: resolve(OUT_DIR, `fab-sheet-toast-${scheme}.png`) })
    })

    // 200% text (REPORT §8.7): every rem-based size doubles; the tab bar stays px-sized.
    for (const tab of TABS) {
      test(`${tab.slug} at 200% text`, async ({ page }) => {
        await page.goto(`./${tab.hash}`)
        await expect(tab.ready(page)).toBeVisible()
        await page.addStyleTag({ content: LARGE_TEXT_CSS })
        await settle(page)
        await page.screenshot({ path: resolve(OUT_DIR, `${tab.slug}-${scheme}-200.png`) })
        if (tab.slug === 'you') {
          await openDiagnostics(page)
          await page.waitForTimeout(150)
          await page.screenshot({ path: resolve(OUT_DIR, `you-diagnostics-${scheme}-200.png`) })
        }
      })
    }

    test('fab sheet at 200% text, scrolled to the end', async ({ page }) => {
      await page.goto('./#/')
      await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
      await page.addStyleTag({ content: LARGE_TEXT_CSS })
      await settle(page)
      await page.getByRole('button', { name: 'Add entry' }).click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await page.waitForTimeout(700)
      await page.screenshot({ path: resolve(OUT_DIR, `fab-sheet-${scheme}-200.png`) })
      await page.getByRole('dialog').getByRole('button', { name: 'Close' }).scrollIntoViewIfNeeded()
      await page.waitForTimeout(200)
      await page.screenshot({ path: resolve(OUT_DIR, `fab-sheet-${scheme}-200-end.png`) })
    })
  })
}
