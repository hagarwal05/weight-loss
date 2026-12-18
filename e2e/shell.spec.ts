import { seedApp } from './helpers/seed'
import { expect, test, type Page } from '@playwright/test'

/** Same default as playwright.config.ts, so the suite follows E2E_BASE_PATH. */
const BASE = process.env.E2E_BASE_PATH ?? '/weight-loss/'

/** Emulate 200% text: every rem-based size doubles (the tab bar is px-sized on purpose). */
async function largeText(page: Page) {
  await page.addStyleTag({ content: 'html{font-size:32px !important}' })
}

async function openSheet(page: Page) {
  await page.getByRole('button', { name: 'Add entry' }).click()
  const sheet = page.getByRole('dialog')
  await expect(sheet).toBeVisible()
  await page.waitForTimeout(600) // entrance transition
  return sheet
}

/**
 * A sheet button is reachable by a finger: no ancestor that overflows clips it (overflow hidden/clip
 * can still be scrolled by script, but not by the user), and once scrolled it sits on screen.
 */
async function expectReachable(page: Page, name: RegExp | string) {
  const target = page.getByRole('dialog').getByRole('button', { name })
  const clippedBy = await target.evaluate((el) => {
    const dialog = el.closest('[role="dialog"]')
    for (let node = el.parentElement; node && dialog?.contains(node); node = node.parentElement) {
      const overflowY = getComputedStyle(node).overflowY
      if (node.scrollHeight > node.clientHeight + 1 && (overflowY === 'hidden' || overflowY === 'clip')) {
        return node.getAttribute('data-slot') ?? node.tagName
      }
    }
    return null
  })
  expect(clippedBy, `${String(name)} is clipped by a non-scrollable ancestor`).toBeNull()
  await target.scrollIntoViewIfNeeded()
  const box = await target.boundingBox()
  const viewport = page.viewportSize()!
  expect(box, `${String(name)} has a box`).not.toBeNull()
  expect(box!.y).toBeGreaterThanOrEqual(0)
  expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height + 0.5)
}

test.describe('Mirror shell', () => {
  test.beforeEach(async ({ page }) => {
    await seedApp(page)
  })

  test('loads the app under the base path', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text())
    })

    await page.goto('./')
    await expect(page).toHaveTitle('Mirror')
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.getByText('Welcome! Log anything to wake me up.')).toBeVisible()
    expect(new URL(page.url()).pathname).toBe(BASE)

    // Fonts are self-hosted and load under the base path.
    await page.evaluate(() => document.fonts.ready)
    const fontsLoaded = await page.evaluate(() =>
      [...document.fonts].filter((face) => face.status === 'loaded').map((face) => face.family),
    )
    expect(fontsLoaded.join(',')).toMatch(/Inter Variable/)
    expect(fontsLoaded.join(',')).toMatch(/Nunito Variable/)

    // No CSP violations or runtime errors.
    expect(errors.filter((text) => /Content Security Policy|Refused to/i.test(text))).toEqual([])
    expect(errors).toEqual([])
  })

  test('the four tabs navigate via the hash', async ({ page }) => {
    await page.goto('./')
    const nav = page.getByRole('navigation', { name: 'Main' })

    const tabs = [
      { name: 'Log', hash: '#/log', heading: 'Log' },
      { name: 'Calendar', hash: '#/calendar', heading: 'Calendar' },
      { name: 'You', hash: '#/you', heading: 'You' },
      { name: 'Home', hash: '#/', heading: null },
    ] as const

    for (const tab of tabs) {
      await nav.getByRole('link', { name: tab.name }).click()
      await expect(page).toHaveURL((url) => url.pathname === BASE && url.hash === tab.hash)
      await expect(nav.getByRole('link', { name: tab.name })).toHaveAttribute('aria-current', 'page')
      if (tab.heading) await expect(page.getByRole('heading', { level: 1, name: tab.heading })).toBeVisible()
    }

    // Deep link straight to a hash route (what a reload on Pages does).
    await page.goto('./#/calendar')
    await expect(page.getByRole('heading', { level: 1, name: 'Calendar' })).toBeVisible()
  })

  test('the FAB opens the log sheet with the four actions', async ({ page }) => {
    await page.goto('./')
    const fab = page.getByRole('button', { name: 'Add entry' })
    const box = await fab.boundingBox()
    expect(box?.width).toBeGreaterThanOrEqual(56)
    expect(box?.height).toBeGreaterThanOrEqual(56)

    await fab.click()
    const sheet = page.getByRole('dialog')
    await expect(sheet).toBeVisible()
    await expect(sheet.getByRole('heading', { name: 'What would you like to log?' })).toBeVisible()
    for (const label of ['Weigh in', 'Photo', 'Describe', 'Search / Quick add']) {
      await expect(sheet.getByRole('button', { name: new RegExp(`^${label.replace('/', '\\/')}`) })).toBeVisible()
    }

    // The chooser closes and the real Photo flow takes its place in the shared sheet (no key yet, so
    // it offers AI setup and a manual way to log instead of a dead end).
    await sheet.getByRole('button', { name: /^Photo/ }).click()
    await expect(page.getByRole('heading', { name: 'Photo estimate' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Set up AI' })).toBeVisible()
  })

  test('a toast stays on top of an open sheet, outside the inert app, and takes taps', async ({ page }) => {
    await page.goto('./')
    // Raise a real toast (a weigh-in's "Weighed in" with Undo), then open the sheet over it. The
    // update-flow spec covers a toast *raised* while the sheet is open, and tapping its action.
    await page.getByRole('button', { name: 'Add entry' }).click()
    await page.getByRole('dialog').getByRole('button', { name: /^Weigh in/ }).click()
    await page.getByRole('textbox', { name: 'Weight' }).fill('80')
    await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
    const toast = page.locator('[data-sonner-toast]').filter({ hasText: 'Weighed in' })
    await expect(toast).toBeVisible()
    await expect(page.getByRole('dialog')).toBeHidden()
    await page.getByRole('button', { name: 'Add entry' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()

    await page.waitForTimeout(600) // sheet entrance transition
    const layer = await toast.evaluate((el) => {
      const box = el.getBoundingClientRect()
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
      return {
        rootInert: document.getElementById('root')?.inert ?? null,
        insideRoot: Boolean(document.getElementById('root')?.contains(el)),
        underInert: Boolean(el.closest('[inert]')),
        underAriaHidden: Boolean(el.closest('[aria-hidden="true"]')),
        hitIsToast: el.contains(hit),
        hit: hit ? `${hit.tagName} ${hit.getAttribute('data-slot') ?? ''}` : null,
      }
    })
    expect(layer.rootInert, 'the sheet makes the app behind it inert').toBe(true)
    expect(layer, `topmost element at the toast: ${layer.hit}`).toMatchObject({
      insideRoot: false,
      underInert: false,
      underAriaHidden: false,
      hitIsToast: true,
    })
    // Playwright's own hit-target check: a tap at the toast lands on the toast, not the backdrop.
    await toast.click({ trial: true, timeout: 2_000 })
    await expect(page.getByRole('dialog')).toBeVisible()
  })

  test('every sheet action and Close stay reachable at 200% text', async ({ page }) => {
    await page.goto('./')
    await largeText(page)
    await openSheet(page)
    for (const name of [/^Weigh in/, /^Photo/, /^Describe/, /^Search \/ Quick add/, 'Close']) await expectReachable(page, name)
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
    await expect(page.getByRole('dialog')).toBeHidden()
  })

  test('every sheet action and Close stay reachable in landscape', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 })
    await page.goto('./')
    await openSheet(page)
    for (const name of [/^Weigh in/, /^Photo/, /^Describe/, /^Search \/ Quick add/, 'Close']) await expectReachable(page, name)
  })

  test('Tab keeps focus inside the open sheet (WebKit)', async ({ page }) => {
    await page.goto('./')
    const fab = page.getByRole('button', { name: 'Add entry' })
    await fab.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.waitForTimeout(600)
    // Plain Tab (WebKit's default skips buttons) and Option+Tab (Full Keyboard Access order).
    for (const key of ['Tab', 'Alt+Tab']) {
      for (let press = 0; press < 12; press += 1) {
        await page.keyboard.press(key)
        const where = await page.evaluate(() => {
          const active = document.activeElement
          const dialog = document.querySelector('[role="dialog"]')
          const root = document.getElementById('root')
          return {
            inDialog: Boolean(dialog && active && dialog.contains(active)),
            inApp: Boolean(root && active && active !== document.body && root.contains(active)),
            label: active ? `${active.tagName} ${active.getAttribute('aria-label') ?? active.textContent?.trim().slice(0, 24) ?? ''}` : 'none',
          }
        })
        // Focus may rest on the drawer's focus guards or <body> for a moment, never on the app behind.
        expect(where.inApp, `${key} #${press + 1} landed on ${where.label}`).toBe(false)
      }
    }
    expect(await page.evaluate(() => document.getElementById('root')?.inert)).toBe(true)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toBeHidden()
    expect(await page.evaluate(() => document.getElementById('root')?.inert)).toBe(false)
    await expect(fab).toBeFocused()
  })

  test('no tab scrolls sideways at 200% text, and the tab bar keeps its size', async ({ page }) => {
    for (const hash of ['#/', '#/log', '#/calendar', '#/you']) {
      await page.goto(`./${hash}`)
      await largeText(page)
      await page.evaluate(() => document.fonts.ready)
      const metrics = await page.evaluate(() => {
        const nav = document.querySelector('nav[aria-label="Main"]')!.getBoundingClientRect()
        const fab = document.querySelector('[aria-label="Add entry"]')!.getBoundingClientRect()
        return {
          scrollWidth: document.documentElement.scrollWidth,
          width: window.innerWidth,
          navHeight: nav.height,
          fab: [Math.round(fab.width), Math.round(fab.height)],
        }
      })
      expect(metrics.scrollWidth, hash).toBeLessThanOrEqual(metrics.width)
      expect(metrics.navHeight, hash).toBeLessThan(80)
      expect(metrics.fab, hash).toEqual([56, 56])
    }
  })

  test('the Log search field opens the real Add food sheet', async ({ page }) => {
    await page.goto('./#/log')
    await page.getByRole('button', { name: /Search foods/ }).click()
    const sheet = page.getByRole('dialog')
    await expect(sheet.getByRole('heading', { name: 'Add food' })).toBeVisible()
    await expect(sheet.getByRole('searchbox').or(sheet.getByRole('textbox')).first()).toBeVisible()
  })

  test('the licence notices ship with the build', async ({ page, request }) => {
    await page.goto('./#/you')
    const href = await page.getByRole('link', { name: 'Open-source licences' }).getAttribute('href')
    expect(href).toBe(`${BASE}licenses.txt`)
    const response = await request.get(new URL(href!, page.url()).href)
    expect(response.ok()).toBe(true)
    const text = await response.text()
    for (const name of ['react', '@base-ui/react', 'sonner', '@fontsource-variable/inter']) expect(text).toContain(name)
  })

  test('tab targets are at least 48px tall', async ({ page }) => {
    await page.goto('./')
    const links = page.getByRole('navigation', { name: 'Main' }).getByRole('link')
    await expect(links).toHaveCount(4)
    for (const link of await links.all()) {
      const box = await link.boundingBox()
      expect(box?.height).toBeGreaterThanOrEqual(48)
      expect(box?.width).toBeGreaterThanOrEqual(48)
    }
  })

  test('manifest link and service worker registration are present', async ({ page, request }) => {
    await page.goto('./')

    const manifestHref = await page.locator('link[rel="manifest"]').getAttribute('href')
    expect(manifestHref).toBe(`${BASE}manifest.webmanifest`)
    const manifestResponse = await request.get(new URL(manifestHref!, page.url()).href)
    expect(manifestResponse.ok()).toBe(true)
    const manifest = await manifestResponse.json()
    expect(manifest).toMatchObject({
      name: 'Mirror',
      short_name: 'Mirror',
      display: 'standalone',
      start_url: BASE,
      scope: BASE,
    })
    expect(manifest.icons.some((icon: { purpose?: string }) => icon.purpose === 'maskable')).toBe(true)

    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', `${BASE}apple-touch-icon-180x180.png`)

    const registration = await page.evaluate(async () => {
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 15_000)),
      ])
      return reg ? { scope: reg.scope, script: reg.active?.scriptURL ?? null } : null
    })
    expect(registration).not.toBeNull()
    expect(new URL(registration!.scope).pathname).toBe(BASE)
    expect(new URL(registration!.script!).pathname).toBe(`${BASE}sw.js`)

    // Diagnostics reflects it (collapsed by default on You).
    await page.goto('./#/you')
    await page.getByRole('button', { name: 'Diagnostics' }).click()
    // A cold start precaches ~1.8 MB, so give registration longer than the 5 s default.
    await expect(page.getByTestId('diag-sw-status')).toHaveText('registered', { timeout: 20_000 })
    await expect(page.getByTestId('diag-display-mode')).toHaveText('browser')
  })

  test('no CSP violations across tabs, the sheet and toasts', async ({ page }) => {
    await page.addInitScript(() => {
      const violations: string[] = []
      ;(window as unknown as { __cspViolations: string[] }).__cspViolations = violations
      document.addEventListener('securitypolicyviolation', (event) => {
        violations.push(`${event.violatedDirective} ${event.blockedURI}`)
      })
    })
    await page.goto('./')
    const nav = page.getByRole('navigation', { name: 'Main' })
    for (const name of ['Log', 'Calendar', 'You', 'Home']) await nav.getByRole('link', { name }).click()
    await page.getByRole('button', { name: 'Add entry' }).click()
    await page.getByRole('dialog').getByRole('button', { name: /^Weigh in/ }).click()
    await expect(page.getByRole('textbox', { name: 'Weight' })).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    expect(await page.evaluate(() => (window as unknown as { __cspViolations: string[] }).__cspViolations)).toEqual([])
  })

  test('Diagnostics camera test reports the picked file without uploading it', async ({ page }) => {
    await page.goto('./#/you')
    await page.getByRole('button', { name: 'Diagnostics' }).click()
    const input = page.getByTestId('camera-input')
    await expect(input).toHaveAttribute('capture', 'environment')
    await expect(input).toHaveAttribute('accept', 'image/*')

    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1])
    const requests: string[] = []
    page.on('request', (req) => {
      if (req.method() !== 'GET') requests.push(`${req.method()} ${req.url()}`)
    })
    await input.setInputFiles({ name: 'image.jpg', mimeType: 'image/jpeg', buffer: jpeg })
    const result = page.getByTestId('camera-result')
    await expect(result).toContainText('image.jpg')
    await expect(result).toContainText('image/jpeg')
    await expect(result).toContainText('12 B')
    await expect(result).toContainText('jpeg')
    expect(requests).toEqual([])
  })
})
