import { withDb } from './status'
import { NotFoundError } from './errors'
import { TIME_MAX, TIME_MIN } from './keys'
import { assertFiniteAtLeast } from './validate'
import { LOCAL_USER, type Food, type Nutrients, type UserId } from './types'

export type FoodInput = Omit<Food, 'id' | 'userId' | 'createdAt' | 'updatedAt' | 'favorite' | 'lastUsedAt' | 'source' | 'portions'> &
  Partial<Pick<Food, 'favorite' | 'lastUsedAt' | 'source' | 'portions'>>

export type FoodPatch = Partial<Omit<Food, 'id' | 'userId' | 'createdAt'>>

function assertNutrients(n: Nutrients): void {
  assertFiniteAtLeast(n.kcal, 0, 'kcal per 100 g')
  assertFiniteAtLeast(n.protein, 0, 'protein per 100 g')
  assertFiniteAtLeast(n.carbs, 0, 'carbs per 100 g')
  assertFiniteAtLeast(n.fat, 0, 'fat per 100 g')
  if (n.fiber !== undefined) assertFiniteAtLeast(n.fiber, 0, 'fiber per 100 g')
}

function assertFood(food: Pick<Food, 'name' | 'per100g' | 'portions'>): void {
  if (typeof food.name !== 'string' || food.name.trim() === '') throw new TypeError('food name is required')
  assertNutrients(food.per100g)
  for (const portion of food.portions) assertFiniteAtLeast(portion.grams, 0.001, `${portion.label} grams`)
}

/**
 * Rank for a name match against an already lower-cased query: 0 = name starts with it, 1 = a word
 * inside the name starts with it, 2 = plain substring, -1 = no match.
 */
export function matchRank(name: string, query: string): number {
  const haystack = name.toLowerCase()
  const at = haystack.indexOf(query)
  if (at < 0) return -1
  if (at === 0) return 0
  return /[^\p{L}\p{N}]/u.test(haystack.charAt(at - 1)) ? 1 : 2
}

export const foodRepo = {
  async create(input: FoodInput, userId: UserId = LOCAL_USER): Promise<Food> {
    const food: Food = {
      userId,
      name: input.name.trim(),
      brand: input.brand ?? null,
      per100g: input.per100g,
      portions: input.portions ?? [],
      source: input.source ?? 'user',
      barcode: input.barcode ?? null,
      attributionUrl: input.attributionUrl ?? null,
      favorite: input.favorite ?? false,
      lastUsedAt: input.lastUsedAt ?? null,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }
    assertFood(food)
    return withDb(async (db) => ({ ...food, id: await db.foods.add(food) }))
  },

  get(id: number, userId: UserId = LOCAL_USER): Promise<Food | undefined> {
    return withDb(async (db) => {
      const food = await db.foods.get(id)
      return food?.userId === userId ? food : undefined
    })
  },

  /** Patch a food. Throws NotFoundError if it doesn't exist for this user. */
  update(id: number, patch: FoodPatch, userId: UserId = LOCAL_USER): Promise<Food> {
    return withDb((db) =>
      db.transaction('rw', db.foods, async () => {
        const existing = await db.foods.get(id)
        if (!existing || existing.userId !== userId) throw new NotFoundError('foods', id)
        const clean = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined))
        const next: Food = { ...existing, ...clean, id, userId, createdAt: existing.createdAt, updatedAt: Date.now() }
        if (typeof next.name === 'string') next.name = next.name.trim()
        assertFood(next)
        await db.foods.put(next)
        return next
      }),
    )
  },

  /** Returns the removed row (for undo) or undefined. Meal items keep their own copy of the numbers. */
  delete(id: number, userId: UserId = LOCAL_USER): Promise<Food | undefined> {
    return withDb((db) =>
      db.transaction('rw', db.foods, async () => {
        const existing = await db.foods.get(id)
        if (!existing || existing.userId !== userId) return undefined
        await db.foods.delete(id)
        return existing
      }),
    )
  },

  /** Put a deleted row back under its old id. */
  async restore(food: Food): Promise<Food> {
    if (food.id === undefined) throw new TypeError('cannot restore a food without its id')
    return withDb(async (db) => {
      await db.foods.put(food)
      return food
    })
  },

  /**
   * Case-insensitive substring search on the name, best matches first: prefix, then word-start, then
   * anywhere; ties go to favourites, recently used, then shorter names (alphabetical last).
   */
  search(query: string, limit = 25, userId: UserId = LOCAL_USER): Promise<Food[]> {
    const needle = query.trim().toLowerCase()
    if (needle === '') return Promise.resolve([])
    return withDb(async (db) => {
      const rows = await db.foods.where('userId').equals(userId).toArray()
      return rows
        .flatMap((food) => {
          const rank = matchRank(food.name, needle)
          return rank < 0 ? [] : [{ food, rank }]
        })
        .sort(
          (a, b) =>
            a.rank - b.rank ||
            Number(b.food.favorite) - Number(a.food.favorite) ||
            (b.food.lastUsedAt ?? 0) - (a.food.lastUsedAt ?? 0) ||
            a.food.name.length - b.food.name.length ||
            a.food.name.localeCompare(b.food.name),
        )
        .slice(0, limit)
        .map((entry) => entry.food)
    })
  },

  /** Favourites, most recently used first, then by name. */
  favorites(userId: UserId = LOCAL_USER): Promise<Food[]> {
    return withDb(async (db) => {
      const rows = await db.foods
        .where('userId')
        .equals(userId)
        .filter((food) => food.favorite)
        .toArray()
      return rows.sort((a, b) => (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0) || a.name.localeCompare(b.name))
    })
  },

  /** Most recently used first; foods never used are excluded. */
  recents(limit = 20, userId: UserId = LOCAL_USER): Promise<Food[]> {
    return withDb((db) =>
      db.foods
        .where('[userId+lastUsedAt]')
        .between([userId, TIME_MIN], [userId, TIME_MAX], true, true)
        .reverse()
        .limit(limit)
        .toArray(),
    )
  },

  /** Stamp lastUsedAt (default: now). No-op when the food is gone. */
  touchUsed(id: number, userId: UserId = LOCAL_USER, now: number = Date.now()): Promise<void> {
    return withDb((db) =>
      db.transaction('rw', db.foods, async () => {
        const existing = await db.foods.get(id)
        if (existing?.userId === userId) await db.foods.update(id, { lastUsedAt: now, updatedAt: now })
      }),
    )
  },

  setFavorite(id: number, favorite: boolean, userId: UserId = LOCAL_USER): Promise<Food> {
    return foodRepo.update(id, { favorite }, userId)
  },

  findByBarcode(barcode: string, userId: UserId = LOCAL_USER): Promise<Food | undefined> {
    const code = barcode.trim()
    if (code === '') return Promise.resolve(undefined)
    return withDb((db) =>
      db.foods
        .where('barcode')
        .equals(code)
        .filter((food) => food.userId === userId)
        .first(),
    )
  },

  count(userId: UserId = LOCAL_USER): Promise<number> {
    return withDb((db) => db.foods.where('userId').equals(userId).count())
  },
}
