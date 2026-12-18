import 'fake-indexeddb/auto'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MirrorDB } from '@/db'
import { addDaysKey } from '@/domain'
import { clearAvatarReaction } from '@/features/weight/reaction'
import { disposeDb, useOnboardedAppDb } from '@/test/db'
import { UNDO_MS, addToDiary, copyFromDay, deleteMealItem, updateMealItem } from './diaryActions'
import { item, seedMeal, today } from './testHelpers'

// Capture what each action tells the toast layer; the DOM can't show how long a toast lives.
vi.mock('sonner', () => {
  const toast = Object.assign(vi.fn(), { error: vi.fn(), dismiss: vi.fn() })
  return { toast }
})

const toastMock = vi.mocked(toast)
const lastOptions = () => toastMock.mock.calls.at(-1)?.[1] as { duration?: number; action?: { label: string; onClick(): void } } | undefined

let db: MirrorDB
beforeEach(async () => {
  db = await useOnboardedAppDb()
  toastMock.mockClear()
})
afterEach(async () => {
  clearAvatarReaction()
  await disposeDb(db)
})

describe('Undo windows', () => {
  it('give every Undo at least 8 seconds, longer than the 4 s default (WCAG 2.2.1)', async () => {
    expect(UNDO_MS).toBeGreaterThanOrEqual(8000)

    const id = await seedMeal(db, today(), 'snack', [item('Apple', 80, 150), item('Almonds', 170, 30)])
    const meal = (await db.meals.get(id))!
    await deleteMealItem(id, 0, meal.items[0]!)
    expect(lastOptions()?.action?.label).toBe('Undo')
    expect(lastOptions()?.duration).toBe(UNDO_MS)

    toastMock.mockClear()
    await addToDiary({ date: today(), slot: 'lunch', items: [item('Soup', 200)] })
    expect(lastOptions()?.action?.label).toBe('Undo')
    expect(lastOptions()?.duration).toBe(UNDO_MS)

    toastMock.mockClear()
    await seedMeal(db, addDaysKey(today(), -1), 'dinner', [item('Stew', 600)])
    await copyFromDay(addDaysKey(today(), -1), today())
    expect(lastOptions()?.action?.label).toBe('Undo')
    expect(lastOptions()?.duration).toBe(UNDO_MS)
  })
})

describe('updateMealItem', () => {
  it('reports saved, stale (changed or gone) and writes nothing when stale', async () => {
    const apple = item('Apple', 80, 150)
    const almonds = item('Almonds', 170, 30)
    const id = await seedMeal(db, today(), 'snack', [apple, almonds])

    expect(await updateMealItem(id, 1, almonds, { ...almonds, grams: 60, kcal: 340 })).toBe('saved')
    expect((await db.meals.get(id))!.items.map((i) => [i.name, i.grams])).toEqual([['Apple', 150], ['Almonds', 60]])

    // The editor still holds the 30 g version, which no longer exists in the meal.
    toastMock.mockClear()
    expect(await updateMealItem(id, 1, almonds, { ...almonds, grams: 10, kcal: 57 })).toBe('stale')
    expect(toastMock).toHaveBeenCalledWith('That entry changed. Open it again.')
    expect((await db.meals.get(id))!.items.map((i) => i.grams)).toEqual([150, 60])

    await db.meals.delete(id)
    toastMock.mockClear()
    expect(await updateMealItem(id, 0, apple, { ...apple, grams: 100 })).toBe('stale')
    expect(toastMock).toHaveBeenCalledWith('That entry was already removed.')
  })

  it('refuses numbers the repo would refuse (NaN) instead of storing them', async () => {
    const apple = item('Apple', 80, 150)
    const id = await seedMeal(db, today(), 'snack', [apple])
    expect(await updateMealItem(id, 0, apple, { ...apple, kcal: Number.NaN })).toBe('error')
    expect((await db.meals.get(id))!.items[0]?.kcal).toBe(80)
    expect(toastMock.error).toHaveBeenCalled()
  })
})

describe('deleteMealItem', () => {
  it('does nothing and says so when the item is no longer in the meal', async () => {
    const apple = item('Apple', 80, 150)
    const id = await seedMeal(db, today(), 'snack', [apple])
    const ghost = item('Pear', 60, 120)
    expect(await deleteMealItem(id, 0, ghost)).toBe(false)
    expect(toastMock).toHaveBeenCalledWith('That entry changed. Open it again.')
    expect((await db.meals.get(id))!.items.map((i) => i.name)).toEqual(['Apple'])
  })

  it('Undo puts the item back at its old position inside the current meal', async () => {
    const apple = item('Apple', 80, 150)
    const almonds = item('Almonds', 170, 30)
    const id = await seedMeal(db, today(), 'snack', [apple, almonds])
    await deleteMealItem(id, 0, apple)
    // Someone appends a third item before Undo is tapped.
    const current = (await db.meals.get(id))!
    await db.meals.put({ ...current, items: [...current.items, item('Pear', 60, 120)] })
    lastOptions()?.action?.onClick()
    await vi.waitFor(async () => expect((await db.meals.get(id))!.items.map((i) => i.name)).toEqual(['Apple', 'Almonds', 'Pear']))
  })
})
