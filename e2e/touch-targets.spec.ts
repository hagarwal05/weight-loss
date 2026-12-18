import { expect, test, type Locator } from '@playwright/test'
import { seedApp } from './helpers/seed'

/**
 * REPORT §8.7: every control a finger has to hit is at least 44 points. jsdom has no layout, so this
 * measures real boxes in WebKit for the controls that were 36 px before the final review.
 */
const MIN = 44

async function expectTouchSized(target: Locator, what: string) {
  await target.scrollIntoViewIfNeeded()
  const box = await target.boundingBox()
  expect(box, `${what} has a box`).not.toBeNull()
  expect(box!.height, `${what} height`).toBeGreaterThanOrEqual(MIN - 0.5)
  expect(box!.width, `${what} width`).toBeGreaterThanOrEqual(MIN - 0.5)
}

const DAY = 86_400_000
const key = (offset: number) => {
  const d = new Date(Date.now() + offset * DAY)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

test.describe('touch targets', () => {
  test('the weigh-in unit toggle', async ({ page }) => {
    await seedApp(page)
    await page.getByRole('button', { name: 'Add entry' }).click()
    await page.getByRole('dialog').getByRole('button', { name: /^Weigh in/ }).click()
    const units = page.getByRole('radiogroup', { name: 'Weight unit' })
    await expect(units).toBeVisible()
    for (const radio of await units.getByRole('radio').all()) await expectTouchSized(radio, 'unit toggle')
  })

  test('Back up now, Past goals and the dialog close button', async ({ page }) => {
    const now = Date.now()
    await seedApp(page, {
      rows: {
        goals: [
          { id: 1, userId: 'local', targetKg: 80, startKg: 90, startDate: key(-90), targetDate: null, active: false, createdAt: now, updatedAt: now },
          { id: 2, userId: 'local', targetKg: 75, startKg: 90, startDate: key(-30), targetDate: null, active: true, createdAt: now, updatedAt: now },
        ],
      },
      // Due: nothing backed up and plenty added since.
      settings: { entriesSinceBackup: 30 },
    })
    await page.goto('./#/you')
    await expectTouchSized(page.getByTestId('backup-nudge').getByRole('button', { name: 'Back up now' }), 'Back up now')
    await expectTouchSized(page.getByRole('button', { name: /^Past goals/ }), 'Past goals')
  })

  test('the Log tab save-meal dialog close button', async ({ page }) => {
    const now = Date.now()
    await seedApp(page, {
      rows: {
        meals: [{ userId: 'local', date: key(0), slot: 'lunch', createdAt: now, updatedAt: now, items: [{ foodId: null, name: 'Soup', grams: 300, kcal: 200, protein: 8, carbs: 20, fat: 6 }] }],
      },
    })
    await page.goto('./#/log')
    await page.getByRole('button', { name: /Save as meal/i }).first().click()
    const close = page.getByRole('dialog').getByRole('button', { name: 'Close' })
    await expect(close).toBeVisible()
    await expectTouchSized(close, 'dialog close')
  })
})
