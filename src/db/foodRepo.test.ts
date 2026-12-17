import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { disposeDb, useFreshAppDb } from '@/test/db'
import { NotFoundError } from './errors'
import { foodRepo, matchRank, type FoodInput } from './foodRepo'
import type { MirrorDB } from './schema'

let db: MirrorDB
beforeEach(async () => {
  db = await useFreshAppDb()
})
afterEach(async () => {
  vi.useRealTimers()
  await disposeDb(db)
})

const per100g = { kcal: 100, protein: 5, carbs: 10, fat: 2 }
const make = (name: string, extra: Partial<FoodInput> = {}) => foodRepo.create({ name, per100g, ...extra })
const names = (foods: { name: string }[]) => foods.map((f) => f.name)

describe('matchRank', () => {
  it.each([
    ['Apple pie', 'apple', 0],
    ['Green apple', 'apple', 1],
    ['Pineapple', 'apple', 2],
    ['Apple-sauce (sweet)', 'sauce', 1],
    ['Chicken', 'xyz', -1],
    ['Éclair', 'écl', 0],
  ])('%s vs %s = %i', (name, query, rank) => {
    expect(matchRank(name, query)).toBe(rank)
  })
})

describe('foodRepo CRUD', () => {
  it('create fills defaults, trims the name and stamps the user and timestamps', async () => {
    const food = await make('  Oat milk ')
    expect(food).toMatchObject({
      userId: 'local',
      name: 'Oat milk',
      brand: null,
      portions: [],
      source: 'user',
      barcode: null,
      attributionUrl: null,
      favorite: false,
      lastUsedAt: null,
      per100g,
    })
    expect(food.id).toBeTypeOf('number')
    expect(food.updatedAt).toBe(food.createdAt)
    expect(await foodRepo.get(food.id!)).toEqual(food)
  })

  it('create validates name and nutrients and writes nothing on failure', async () => {
    await expect(make('   ')).rejects.toThrow(TypeError)
    await expect(foodRepo.create({ name: 'x', per100g: { ...per100g, kcal: -1 } })).rejects.toThrow(RangeError)
    await expect(foodRepo.create({ name: 'x', per100g: { ...per100g, protein: Number.NaN } })).rejects.toThrow(RangeError)
    await expect(foodRepo.create({ name: 'x', per100g, portions: [{ label: 'cup', grams: 0 }] })).rejects.toThrow(RangeError)
    expect(await foodRepo.count()).toBe(0)
  })

  it('update patches fields, keeps id/user/createdAt and bumps updatedAt', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(1_000)
    const food = await make('Rice')
    vi.setSystemTime(9_000)
    const next = await foodRepo.update(food.id!, { name: ' Brown rice ', brand: 'Acme', userId: 'evil', createdAt: 5 } as never)
    expect(next).toMatchObject({ id: food.id, userId: 'local', name: 'Brown rice', brand: 'Acme', createdAt: 1_000, updatedAt: 9_000 })
    expect(await foodRepo.get(food.id!)).toEqual(next)
  })

  it('update ignores undefined fields and rejects an invalid result without writing', async () => {
    const food = await make('Rice', { barcode: '123' })
    const same = await foodRepo.update(food.id!, { barcode: undefined })
    expect(same.barcode).toBe('123')
    await expect(foodRepo.update(food.id!, { name: '' })).rejects.toThrow(TypeError)
    expect((await foodRepo.get(food.id!))?.name).toBe('Rice')
  })

  it('update on a missing or foreign row throws NotFoundError', async () => {
    const food = await make('Rice')
    await expect(foodRepo.update(999, { name: 'x' })).rejects.toBeInstanceOf(NotFoundError)
    await expect(foodRepo.update(food.id!, { name: 'x' }, 'u2')).rejects.toBeInstanceOf(NotFoundError)
  })

  it('delete returns the row and restore brings it back under the same id', async () => {
    const food = await make('Rice', { favorite: true })
    const removed = await foodRepo.delete(food.id!)
    expect(removed).toEqual(food)
    expect(await foodRepo.get(food.id!)).toBeUndefined()
    await foodRepo.restore(removed!)
    expect(await foodRepo.get(food.id!)).toEqual(food)
    expect(await foodRepo.delete(12345)).toBeUndefined()
  })

  it('restore refuses a row that has no id', () => {
    return expect(foodRepo.restore({} as never)).rejects.toThrow(TypeError)
  })

  it("cannot read or delete another user's food by id", async () => {
    const mine = await make('Mine')
    expect(await foodRepo.get(mine.id!, 'u2')).toBeUndefined()
    expect(await foodRepo.delete(mine.id!, 'u2')).toBeUndefined()
    expect(await foodRepo.get(mine.id!)).toBeDefined()
  })
})

describe('foodRepo.search', () => {
  beforeEach(async () => {
    for (const name of ['Pineapple', 'Apple pie', 'Green Apple', 'Apple', 'Banana', 'Crab-apple jelly', 'APPLE sauce']) await make(name)
  })

  it('is a case-insensitive substring match', async () => {
    expect(names(await foodRepo.search('BANAN'))).toEqual(['Banana'])
    expect(names(await foodRepo.search('  pple  ')).sort()).toEqual(['APPLE sauce', 'Apple', 'Apple pie', 'Crab-apple jelly', 'Green Apple', 'Pineapple'])
  })

  it('ranks prefix matches first, then word-start, then anywhere inside', async () => {
    const result = names(await foodRepo.search('apple'))
    expect(result.slice(0, 3).sort()).toEqual(['APPLE sauce', 'Apple', 'Apple pie'])
    expect(result.slice(3, 5).sort()).toEqual(['Crab-apple jelly', 'Green Apple'])
    expect(result[5]).toBe('Pineapple')
  })

  it('breaks rank ties by favourite, then recent use, then shorter name', async () => {
    const all = await foodRepo.search('apple')
    const byName = (n: string) => all.find((f) => f.name === n)!
    await foodRepo.touchUsed(byName('Apple pie').id!, undefined, 5_000)
    await foodRepo.touchUsed(byName('APPLE sauce').id!, undefined, 9_000)
    expect(names(await foodRepo.search('apple')).slice(0, 3)).toEqual(['APPLE sauce', 'Apple pie', 'Apple'])
    await foodRepo.setFavorite(byName('Apple').id!, true)
    expect(names(await foodRepo.search('apple')).slice(0, 3)).toEqual(['Apple', 'APPLE sauce', 'Apple pie'])
  })

  it('applies the limit after ranking, and ignores blank queries', async () => {
    expect(await foodRepo.search('apple', 2)).toHaveLength(2)
    expect(names(await foodRepo.search('apple', 1))).toHaveLength(1)
    expect(await foodRepo.search('')).toEqual([])
    expect(await foodRepo.search('   ')).toEqual([])
  })

  it('treats regex characters literally', async () => {
    await make('Mac (large)')
    expect(names(await foodRepo.search('(large'))).toEqual(['Mac (large)'])
    expect(await foodRepo.search('.*')).toEqual([])
  })

  it("never returns another user's foods", async () => {
    await foodRepo.create({ name: 'Apple strudel', per100g }, 'u2')
    expect(names(await foodRepo.search('strudel'))).toEqual([])
    expect(names(await foodRepo.search('strudel', 25, 'u2'))).toEqual(['Apple strudel'])
  })
})

describe('foodRepo favourites, recents, barcode', () => {
  it('favorites lists only favourites, most recently used first', async () => {
    const a = await make('A', { favorite: true })
    const b = await make('B', { favorite: true })
    await make('C')
    await foodRepo.touchUsed(a.id!, undefined, 100)
    await foodRepo.touchUsed(b.id!, undefined, 200)
    expect(names(await foodRepo.favorites())).toEqual(['B', 'A'])
    await foodRepo.setFavorite(b.id!, false)
    expect(names(await foodRepo.favorites())).toEqual(['A'])
  })

  it('recents orders by lastUsedAt descending, excludes never-used, honours the limit', async () => {
    const [a, b, c] = [await make('A'), await make('B'), await make('C')]
    await make('Never')
    await foodRepo.touchUsed(a!.id!, undefined, 300)
    await foodRepo.touchUsed(b!.id!, undefined, 100)
    await foodRepo.touchUsed(c!.id!, undefined, 200)
    expect(names(await foodRepo.recents())).toEqual(['A', 'C', 'B'])
    expect(names(await foodRepo.recents(2))).toEqual(['A', 'C'])
    await foodRepo.touchUsed(b!.id!, undefined, 400)
    expect(names(await foodRepo.recents())).toEqual(['B', 'A', 'C'])
  })

  it('touchUsed stamps lastUsedAt and updatedAt, and is a no-op for a missing/foreign food', async () => {
    const food = await make('A')
    await foodRepo.touchUsed(food.id!, undefined, 777)
    expect(await foodRepo.get(food.id!)).toMatchObject({ lastUsedAt: 777, updatedAt: 777 })
    await foodRepo.touchUsed(food.id!, 'u2', 1)
    await foodRepo.touchUsed(4242)
    expect((await foodRepo.get(food.id!))?.lastUsedAt).toBe(777)
    expect(await foodRepo.count()).toBe(1)
  })

  it('findByBarcode returns the exact match for this user only', async () => {
    const food = await make('Cereal', { barcode: '0123456789012' })
    await foodRepo.create({ name: 'Other cereal', per100g, barcode: '0123456789012' }, 'u2')
    expect((await foodRepo.findByBarcode('0123456789012'))?.id).toBe(food.id)
    expect((await foodRepo.findByBarcode(' 0123456789012 '))?.id).toBe(food.id)
    expect((await foodRepo.findByBarcode('0123456789012', 'u2'))?.name).toBe('Other cereal')
    expect(await foodRepo.findByBarcode('999')).toBeUndefined()
    expect(await foodRepo.findByBarcode('  ')).toBeUndefined()
  })

  it("recents and favourites are scoped to the user", async () => {
    const mine = await make('Mine', { favorite: true })
    await foodRepo.touchUsed(mine.id!, undefined, 1)
    const theirs = await foodRepo.create({ name: 'Theirs', per100g, favorite: true }, 'u2')
    await foodRepo.touchUsed(theirs.id!, 'u2', 2)
    expect(names(await foodRepo.favorites())).toEqual(['Mine'])
    expect(names(await foodRepo.recents())).toEqual(['Mine'])
    expect(names(await foodRepo.recents(20, 'u2'))).toEqual(['Theirs'])
  })
})
