import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { disposeDb, useFreshAppDb } from '@/test/db'
import { NotFoundError } from './errors'
import type { MirrorDB } from './schema'
import { savedMealRepo } from './savedMealRepo'
import type { MealItem } from './types'

let db: MirrorDB
beforeEach(async () => {
  db = await useFreshAppDb()
})
afterEach(async () => {
  vi.useRealTimers()
  await disposeDb(db)
})

const item = (name: string, kcal: number, extra: Partial<MealItem> = {}): MealItem => ({ name, grams: 100, kcal, protein: 1, carbs: 1, fat: 1, ...extra })
const names = (rows: { name: string }[]) => rows.map((r) => r.name)

describe('savedMealRepo', () => {
  it('create derives kcal from the items, trims the name and stamps the user', async () => {
    const meal = await savedMealRepo.create({ name: ' Usual breakfast ', items: [item('Oats', 150), item('Milk', 90.5)] })
    expect(meal).toMatchObject({ userId: 'local', name: 'Usual breakfast', kcal: 240.5, lastUsedAt: null })
    expect(meal.updatedAt).toBe(meal.createdAt)
    expect(await savedMealRepo.get(meal.id!)).toEqual(meal)
  })

  it('stores a deep copy of the items, so later edits of the input do not leak in', async () => {
    const input = [item('Oats', 150)]
    const meal = await savedMealRepo.create({ name: 'A', items: input })
    input[0]!.kcal = 9999
    expect((await savedMealRepo.get(meal.id!))?.items[0]?.kcal).toBe(150)
  })

  it('rejects an empty name, an item without a name, and NaN/negative numbers', async () => {
    await expect(savedMealRepo.create({ name: ' ', items: [item('x', 1)] })).rejects.toThrow(TypeError)
    await expect(savedMealRepo.create({ name: 'A', items: [item('', 1)] })).rejects.toThrow(TypeError)
    await expect(savedMealRepo.create({ name: 'A', items: [item('x', Number.NaN)] })).rejects.toThrow(RangeError)
    await expect(savedMealRepo.create({ name: 'A', items: [item('x', -1)] })).rejects.toThrow(RangeError)
    expect(await db.savedMeals.count()).toBe(0)
  })

  it('update recomputes kcal when items change, keeps lastUsedAt and bumps updatedAt', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(1_000)
    const meal = await savedMealRepo.create({ name: 'A', items: [item('x', 100)] })
    await savedMealRepo.touchUsed(meal.id!, undefined, 1_500)
    vi.setSystemTime(2_000)
    const next = await savedMealRepo.update(meal.id!, { items: [item('x', 100), item('y', 50)] })
    expect(next).toMatchObject({ kcal: 150, name: 'A', lastUsedAt: 1_500, createdAt: 1_000, updatedAt: 2_000 })
    const renamed = await savedMealRepo.update(meal.id!, { name: ' B ' })
    expect(renamed).toMatchObject({ name: 'B', kcal: 150 })
  })

  it('update throws NotFoundError for a missing or foreign row and rejects a blank name', async () => {
    const meal = await savedMealRepo.create({ name: 'A', items: [item('x', 1)] })
    await expect(savedMealRepo.update(999, { name: 'B' })).rejects.toBeInstanceOf(NotFoundError)
    await expect(savedMealRepo.update(meal.id!, { name: 'B' }, 'u2')).rejects.toBeInstanceOf(NotFoundError)
    await expect(savedMealRepo.update(meal.id!, { name: '  ' })).rejects.toThrow(TypeError)
    expect((await savedMealRepo.get(meal.id!))?.name).toBe('A')
  })

  it('delete returns the row and restore keeps the id', async () => {
    const meal = await savedMealRepo.create({ name: 'A', items: [item('x', 1)] })
    const removed = await savedMealRepo.delete(meal.id!)
    expect(removed).toEqual(meal)
    expect(await savedMealRepo.get(meal.id!)).toBeUndefined()
    await savedMealRepo.restore(removed!)
    expect(await savedMealRepo.get(meal.id!)).toEqual(meal)
    expect(await savedMealRepo.delete(404)).toBeUndefined()
    await expect(savedMealRepo.restore({ ...meal, id: undefined })).rejects.toThrow(TypeError)
  })

  it('list is alphabetical; recents are by lastUsedAt, newest first, never-used excluded', async () => {
    const b = await savedMealRepo.create({ name: 'B', items: [item('x', 1)] })
    const a = await savedMealRepo.create({ name: 'A', items: [item('x', 1)] })
    await savedMealRepo.create({ name: 'C', items: [item('x', 1)] })
    expect(names(await savedMealRepo.list())).toEqual(['A', 'B', 'C'])
    expect(await savedMealRepo.recents()).toEqual([])
    await savedMealRepo.touchUsed(a.id!, undefined, 10)
    await savedMealRepo.touchUsed(b.id!, undefined, 20)
    expect(names(await savedMealRepo.recents())).toEqual(['B', 'A'])
    expect(names(await savedMealRepo.recents(1))).toEqual(['B'])
  })

  it("touchUsed ignores another user's meal and a missing id", async () => {
    const meal = await savedMealRepo.create({ name: 'A', items: [item('x', 1)] })
    await savedMealRepo.touchUsed(meal.id!, 'u2', 5)
    await savedMealRepo.touchUsed(321)
    expect((await savedMealRepo.get(meal.id!))?.lastUsedAt).toBeNull()
  })

  it("a second user's saved meals are invisible", async () => {
    await savedMealRepo.create({ name: 'Theirs', items: [item('x', 1)] }, 'u2')
    expect(await savedMealRepo.list()).toEqual([])
    expect(names(await savedMealRepo.list('u2'))).toEqual(['Theirs'])
  })
})
