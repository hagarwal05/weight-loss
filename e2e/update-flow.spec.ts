import { execSync } from 'node:child_process'
import { resolve } from 'node:path'
import { seedApp } from './helpers/seed'
import { expect, test, type Page } from '@playwright/test'

/**
 * Service-worker update flow against real redeploys (REPORT §17.4 #5 / D4). Opt-in, because it
 * rebuilds dist/ underneath the running `vite preview`: `npm run e2e:update`.
 *
 * 1. Running build A; deploy B; "Check for update" → "Update available" toast → Reload → B runs.
 * 2. Deploy C; an update check leaves C waiting; relaunch → C is applied automatically at cold start.
 * 3. With the log sheet open, deploy D; a foreground check raises the toast above the sheet and
 *    tapping its Reload action switches to D (toasts live outside the sheet-inert #root).
 */
const ROOT = resolve(import.meta.dirname, '..')
const BASE_PATH = process.env.E2E_BASE_PATH ?? '/weight-loss/'

function redeploy() {
  execSync('npx vite build', { cwd: ROOT, env: { ...process.env, BASE_PATH }, stdio: 'pipe' })
}

/** Diagnostics is collapsed on You (and again after every reload), so expand it before reading it. */
async function openDiagnostics(page: Page) {
  const toggle = page.getByRole('button', { name: 'Diagnostics' })
  await toggle.waitFor()
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click()
}

async function diag(page: Page, id: string) {
  await openDiagnostics(page)
  return page.getByTestId(id)
}

/** null while the page is mid-reload, so expect.poll simply tries again. */
async function builtAt(page: Page) {
  try {
    await openDiagnostics(page)
    return await page.locator('[data-built-at]').getAttribute('data-built-at', { timeout: 2_000 })
  } catch {
    return null
  }
}

test.describe.configure({ mode: 'serial' })

test('prompted update and cold-start auto-apply', async ({ page }) => {
  test.setTimeout(240_000)

  // Past onboarding (a fresh profile-less DB would sit on the install gate), straight to You.
  await seedApp(page, {}, './#/you')
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 30_000 })
  await expect(await diag(page, 'diag-sw-controlled')).toHaveText('yes')
  const buildA = await builtAt(page)
  expect(buildA).toBeTruthy()

  // --- 1. prompt mode -------------------------------------------------------------------------
  await page.waitForTimeout(1100) // distinct build timestamp
  redeploy()
  await openDiagnostics(page)
  await page.getByRole('button', { name: 'Check for update' }).click()
  const toast = page.locator('[data-sonner-toast]').filter({ hasText: 'Update available' })
  await expect(toast).toBeVisible({ timeout: 30_000 })
  await expect(await diag(page, 'diag-sw-waiting')).toHaveText('yes')
  if (process.env.UPDATE_SCREENSHOT) {
    await page.waitForTimeout(500)
    await page.screenshot({ path: process.env.UPDATE_SCREENSHOT })
  }

  await toast.getByRole('button', { name: 'Reload' }).click()
  await expect.poll(() => builtAt(page), { timeout: 30_000 }).not.toBe(buildA)
  const buildB = await builtAt(page)
  await expect(page.locator('[data-sonner-toast]').filter({ hasText: 'Mirror updated' })).toBeVisible({ timeout: 10_000 })
  await expect(await diag(page, 'diag-sw-waiting')).toHaveText('no')

  // --- 2. cold start ----------------------------------------------------------------------------
  await page.waitForTimeout(1100)
  redeploy()
  // visibilitychange → visible is what wakes the check on iOS.
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(await diag(page, 'diag-sw-waiting')).toHaveText('yes', { timeout: 30_000 })
  expect(await builtAt(page)).toBe(buildB)

  await page.reload() // "relaunch" with a worker already waiting
  await expect.poll(() => builtAt(page), { timeout: 30_000 }).not.toBe(buildB)
  await expect(page.locator('[data-sonner-toast]').filter({ hasText: 'Mirror updated' })).toBeVisible({ timeout: 10_000 })
  await expect(await diag(page, 'diag-sw-waiting')).toHaveText('no')
  await expect(page.locator('[data-sonner-toast]').filter({ hasText: 'Update available' })).toHaveCount(0)
})

test('the update toast raised while the log sheet is open can be tapped', async ({ page }) => {
  test.setTimeout(180_000)

  // Past onboarding (a fresh profile-less DB would sit on the install gate), straight to You.
  await seedApp(page, {}, './#/you')
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 30_000 })
  await expect(await diag(page, 'diag-sw-controlled')).toHaveText('yes')
  const before = await builtAt(page)
  expect(before).toBeTruthy()

  await page.getByRole('button', { name: 'Add entry' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()

  await page.waitForTimeout(1100) // distinct build timestamp
  redeploy()
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  const toast = page.locator('[data-sonner-toast]').filter({ hasText: 'Update available' })
  await expect(toast).toBeVisible({ timeout: 30_000 })
  await expect(page.getByRole('dialog')).toBeVisible()

  const reload = toast.getByRole('button', { name: 'Reload' })
  const hitTest = () =>
    reload.evaluate((el) => {
      const box = el.getBoundingClientRect()
      const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
      return {
        rootInert: document.getElementById('root')?.inert ?? null,
        underInert: Boolean(el.closest('[inert]')),
        hitIsReload: el.contains(top),
        hit: top ? `${top.tagName} ${top.getAttribute('data-slot') ?? ''}` : null,
      }
    })
  // Polled: the toast slides in from above the viewport, where elementFromPoint finds nothing.
  await expect.poll(async () => (await hitTest()).hitIsReload, { timeout: 5_000 }).toBe(true)
  const hit = await hitTest()
  expect(hit.rootInert, 'the sheet is still open over the app').toBe(true)
  expect(hit, `topmost element at Reload: ${hit.hit}`).toMatchObject({ underInert: false, hitIsReload: true })
  if (process.env.UPDATE_SHEET_SCREENSHOT) {
    await page.waitForTimeout(500)
    await page.screenshot({ path: process.env.UPDATE_SHEET_SCREENSHOT })
  }

  await reload.click()
  await expect.poll(() => builtAt(page), { timeout: 30_000 }).not.toBe(before)
  await expect(page.locator('[data-sonner-toast]').filter({ hasText: 'Mirror updated' })).toBeVisible({ timeout: 10_000 })
})
