import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { blobBytes, disposeDb, installJsdomBlobPolyfill, makeThumb, useFreshAppDb } from '@/test/db'
import { NotFoundError } from './errors'
import { compareMeals, mealRepo } from './mealRepo'
import type { MirrorDB } from './schema'
import type { MealItem } from './types'

installJsdomBlobPolyfill()

let db: MirrorDB
beforeEach(async () => {
  db = await useFreshAppDb()
})
afterEach(async () => {
  vi.useRealTimers()
  await disposeDb(db)
})

const item = (name: string, kcal: number, extra: Partial<MealItem> = {}): MealItem => ({ name, grams: 100, kcal, protein: 2, carbs: 3, fat: 4, ...extra })
const estimate = { provider: 'gemini', model: 'm', confidence: 'medium', kcalLow: 80, kcalHigh: 120, gramsLow: 90, gramsHigh: 110 } as const

describe('mealRepo.add / get / update', () => {
  it('stores the meal with user, timestamps and a null thumb by default', async () => {
    const meal = await mealRepo.add({ date: '2026-03-01', slot: 'lunch', items: [item('Soup', 200)] })
    expect(meal).toMatchObject({ userId: 'local', date: '2026-03-01', slot: 'lunch', thumb: null })
    expect(meal.id).toBeTypeOf('number')
    expect(meal.updatedAt).toBe(meal.createdAt)
    expect(await mealRepo.get(meal.id!)).toEqual(meal)
  })

  it('copies the items (including the AI estimate block) instead of sharing objects', async () => {
    const source = item('Pasta', 400, { estimate: { ...estimate } })
    const meal = await mealRepo.add({ date: '2026-03-01', slot: 'dinner', items: [source] })
    source.kcal = 1
    source.estimate!.kcalLow = 1
    const stored = await mealRepo.get(meal.id!)
    expect(stored?.items[0]?.kcal).toBe(400)
    expect(stored?.items[0]?.estimate?.kcalLow).toBe(80)
  })

  it.each([
    [{ date: '2026-3-1', slot: 'lunch', items: [] }, RangeError],
    [{ date: '2026-03-01', slot: 'brunch', items: [] }, RangeError],
    [{ date: '2026-03-01', slot: 'lunch', items: 'x' }, TypeError],
    [{ date: '2026-03-01', slot: 'lunch', items: [{ name: 'x', grams: 1, kcal: Number.NaN, protein: 0, carbs: 0, fat: 0 }] }, RangeError],
    [{ date: '2026-03-01', slot: 'lunch', items: [{ name: '', grams: 1, kcal: 1, protein: 0, carbs: 0, fat: 0 }] }, TypeError],
  ])('rejects invalid input %j', async (input, errorType) => {
    await expect(mealRepo.add(input as never)).rejects.toBeInstanceOf(errorType)
    expect(await mealRepo.count()).toBe(0)
  })

  it('update patches only given fields (thumb included) and bumps updatedAt', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(1_000)
    const meal = await mealRepo.add({ date: '2026-03-01', slot: 'lunch', items: [item('Soup', 200)], thumb: makeThumb() })
    vi.setSystemTime(2_000)
    const moved = await mealRepo.update(meal.id!, { slot: 'dinner', date: '2026-03-02' })
    expect(moved).toMatchObject({ slot: 'dinner', date: '2026-03-02', createdAt: 1_000, updatedAt: 2_000 })
    expect(moved.items).toEqual(meal.items)
    expect(await blobBytes(moved.thumb!)).toEqual(await blobBytes(meal.thumb!))
    const cleared = await mealRepo.update(meal.id!, { thumb: null })
    expect(cleared.thumb).toBeNull()
    expect(await mealRepo.forDay('2026-03-01')).toEqual([])
    expect(await mealRepo.forDay('2026-03-02')).toHaveLength(1)
  })

  it('update throws NotFoundError for a missing or foreign meal and validates the patch', async () => {
    const meal = await mealRepo.add({ date: '2026-03-01', slot: 'lunch', items: [item('Soup', 200)] })
    await expect(mealRepo.update(999, { slot: 'dinner' })).rejects.toBeInstanceOf(NotFoundError)
    await expect(mealRepo.update(meal.id!, { slot: 'dinner' }, 'u2')).rejects.toBeInstanceOf(NotFoundError)
    await expect(mealRepo.update(meal.id!, { date: 'nope' })).rejects.toThrow(RangeError)
    expect((await mealRepo.get(meal.id!))?.slot).toBe('lunch')
  })
})

describe('mealRepo.delete / restore (undo)', () => {
  it('delete returns the removed row and restore puts it back with the SAME id and thumb', async () => {
    const meal = await mealRepo.add({ date: '2026-03-01', slot: 'lunch', items: [item('Soup', 200)], thumb: makeThumb() })
    const other = await mealRepo.add({ date: '2026-03-01', slot: 'dinner', items: [item('Fish', 300)] })
    const removed = await mealRepo.delete(meal.id!)
    expect(removed?.id).toBe(meal.id)
    expect((await mealRepo.forDay('2026-03-01')).map((m) => m.id)).toEqual([other.id])
    const restored = await mealRepo.restore(removed!)
    expect(restored.id).toBe(meal.id)
    const back = await mealRepo.get(meal.id!)
    expect(back).toMatchObject({ id: meal.id, date: '2026-03-01', slot: 'lunch', items: meal.items })
    expect(await blobBytes(back!.thumb!)).toEqual(await blobBytes(meal.thumb!))
    expect((await mealRepo.forDay('2026-03-01')).map((m) => m.id)).toEqual([meal.id, other.id])
    // The auto-increment counter is not reset: the next new meal still gets a fresh id.
    const next = await mealRepo.add({ date: '2026-03-01', slot: 'snack', items: [item('Nut', 10)] })
    expect(next.id).toBeGreaterThan(other.id!)
  })

  it('restoring does not count as a new entry for the backup nudge', async () => {
    const meal = await mealRepo.add({ date: '2026-03-01', slot: 'lunch', items: [item('Soup', 200)] })
    const entries = async () => (await db.settings.get(['local', 'entriesSinceBackup']))?.value
    expect(await entries()).toBe(1)
    const removed = await mealRepo.delete(meal.id!)
    await mealRepo.restore(removed!)
    expect(await entries()).toBe(1)
  })

  it('delete of a missing or foreign meal returns undefined and removes nothing', async () => {
    const meal = await mealRepo.add({ date: '2026-03-01', slot: 'lunch', items: [item('Soup', 200)] })
    expect(await mealRepo.delete(404)).toBeUndefined()
    expect(await mealRepo.delete(meal.id!, 'u2')).toBeUndefined()
    expect(await mealRepo.count()).toBe(1)
  })

  it('restore needs an id and a valid date', async () => {
    const meal = await mealRepo.add({ date: '2026-03-01', slot: 'lunch', items: [item('Soup', 200)] })
    await expect(mealRepo.restore({ ...meal, id: undefined })).rejects.toThrow(TypeError)
    await expect(mealRepo.restore({ ...meal, date: 'bad' })).rejects.toThrow(RangeError)
  })
})

describe('mealRepo queries', () => {
  it('forDay orders breakfast..snack, then by insertion, and only returns that day', async () => {
    await mealRepo.add({ date: '2026-03-01', slot: 'snack', items: [item('Nut', 10)] })
    await mealRepo.add({ date: '2026-03-01', slot: 'dinner', items: [item('Fish', 300)] })
    await mealRepo.add({ date: '2026-03-01', slot: 'breakfast', items: [item('Oats', 150)] })
    await mealRepo.add({ date: '2026-03-01', slot: 'breakfast', items: [item('Toast', 100)] })
    await mealRepo.add({ date: '2026-03-02', slot: 'breakfast', items: [item('Other day', 1)] })
    const day = await mealRepo.forDay('2026-03-01')
    expect(day.map((m) => m.items[0]?.name)).toEqual(['Oats', 'Toast', 'Fish', 'Nut'])
  })

  it('forRange is inclusive and crosses month and year boundaries in order', async () => {
    for (const date of ['2025-12-30', '2025-12-31', '2026-01-01', '2026-01-31', '2026-02-01']) {
      await mealRepo.add({ date, slot: 'lunch', items: [item(date, 100)] })
    }
    const dates = async (from: string, to: string) => (await mealRepo.forRange(from, to)).map((m) => m.date)
    expect(await dates('2025-12-31', '2026-01-01')).toEqual(['2025-12-31', '2026-01-01'])
    expect(await dates('2026-01-01', '2026-02-01')).toEqual(['2026-01-01', '2026-01-31', '2026-02-01'])
    expect(await dates('2025-01-01', '2026-12-31')).toHaveLength(5)
    expect(await dates('2026-02-02', '2026-03-01')).toEqual([])
  })

  it('dateSpan gives the first and last day with meals, or null', async () => {
    expect(await mealRepo.dateSpan()).toBeNull()
    await mealRepo.add({ date: '2026-03-05', slot: 'lunch', items: [item('a', 1)] })
    await mealRepo.add({ date: '2025-11-20', slot: 'lunch', items: [item('b', 1)] })
    await mealRepo.add({ date: '2026-01-09', slot: 'lunch', items: [item('c', 1)] })
    expect(await mealRepo.dateSpan()).toEqual({ first: '2025-11-20', last: '2026-03-05' })
    expect(await mealRepo.dateSpan('u2')).toBeNull()
  })

  it('compareMeals is a total order on date, slot, createdAt, id', () => {
    const base = { userId: 'local', items: [], createdAt: 1, updatedAt: 1 }
    const a = { ...base, id: 1, date: '2026-03-01', slot: 'lunch' } as const
    expect(compareMeals(a, { ...a, id: 2 })).toBeLessThan(0)
    expect(compareMeals({ ...a, slot: 'breakfast' }, a)).toBeLessThan(0)
    expect(compareMeals({ ...a, date: '2026-03-02', slot: 'breakfast' }, a)).toBeGreaterThan(0)
    expect(compareMeals(a, a)).toBe(0)
  })
})

describe('mealRepo.copyDay', () => {
  it('deep-copies every meal of the source day onto the target, without thumbs, with new ids', async () => {
    const lunch = await mealRepo.add({
      date: '2026-03-01',
      slot: 'lunch',
      items: [item('Soup', 200, { estimate: { ...estimate }, foodId: 7 })],
      thumb: makeThumb(),
    })
    await mealRepo.add({ date: '2026-03-01', slot: 'breakfast', items: [item('Oats', 150)] })
    await mealRepo.add({ date: '2026-03-02', slot: 'snack', items: [item('Already there', 50)] })
    const copies = await mealRepo.copyDay('2026-03-01', '2026-03-02')
    expect(copies).toHaveLength(2)
    expect(copies.map((m) => m.slot)).toEqual(['breakfast', 'lunch'])
    expect(copies.every((m) => m.date === '2026-03-02' && m.thumb === null && m.userId === 'local')).toBe(true)
    expect(copies.map((m) => m.id)).not.toContain(lunch.id)

    const target = await mealRepo.forDay('2026-03-02')
    expect(target.map((m) => m.items[0]?.name)).toEqual(['Oats', 'Soup', 'Already there'])
    const copiedLunch = target.find((m) => m.items[0]?.name === 'Soup')!
    expect(copiedLunch.thumb).toBeNull()
    expect(copiedLunch.items[0]).toMatchObject({ kcal: 200, foodId: 7, estimate })
    expect(copiedLunch.items[0]).not.toBe(lunch.items[0])

    // The source day is untouched, thumb included.
    const source = await mealRepo.forDay('2026-03-01')
    expect(source).toHaveLength(2)
    expect(source.find((m) => m.id === lunch.id)?.thumb).not.toBeNull()
  })

  it('editing a copy does not change the original (no shared item objects)', async () => {
    await mealRepo.add({ date: '2026-03-01', slot: 'lunch', items: [item('Soup', 200)] })
    const [copy] = await mealRepo.copyDay('2026-03-01', '2026-03-02')
    await mealRepo.update(copy!.id!, { items: [item('Soup', 999)] })
    expect((await mealRepo.forDay('2026-03-01'))[0]?.items[0]?.kcal).toBe(200)
  })

  it('returns [] for an empty source day and rejects same-day or invalid dates', async () => {
    expect(await mealRepo.copyDay('2026-03-01', '2026-03-02')).toEqual([])
    expect(await mealRepo.count()).toBe(0)
    await expect(mealRepo.copyDay('2026-03-01', '2026-03-01')).rejects.toThrow(RangeError)
    await expect(mealRepo.copyDay('2026-03-01', 'x')).rejects.toThrow(RangeError)
  })

  it('copies only the calling user\'s meals and counts them toward the backup nudge', async () => {
    await mealRepo.add({ date: '2026-03-01', slot: 'lunch', items: [item('Mine', 1)] })
    await mealRepo.add({ date: '2026-03-01', slot: 'lunch', items: [item('Theirs', 1)] }, 'u2')
    const copies = await mealRepo.copyDay('2026-03-01', '2026-03-02')
    expect(copies.map((m) => m.items[0]?.name)).toEqual(['Mine'])
    expect(await mealRepo.forDay('2026-03-02', 'u2')).toEqual([])
    expect((await db.settings.get(['local', 'entriesSinceBackup']))?.value).toBe(2)
    expect((await db.settings.get(['u2', 'entriesSinceBackup']))?.value).toBe(1)
  })
})

describe('user isolation', () => {
  it("a second userId's meals are invisible to the first (day, range, id lookups)", async () => {
    const theirs = await mealRepo.add({ date: '2026-03-01', slot: 'lunch', items: [item('Theirs', 500)] }, 'u2')
    expect(theirs.userId).toBe('u2')
    expect(await mealRepo.forDay('2026-03-01')).toEqual([])
    expect(await mealRepo.forRange('2026-01-01', '2026-12-31')).toEqual([])
    expect(await mealRepo.get(theirs.id!)).toBeUndefined()
    expect(await mealRepo.count()).toBe(0)
    expect(await mealRepo.forDay('2026-03-01', 'u2')).toHaveLength(1)
  })
})
