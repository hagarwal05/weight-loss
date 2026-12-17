import { NotFoundError } from './errors'
import { TIME_MAX, TIME_MIN } from './keys'
import { withDb } from './status'
import { assertItems, cloneItems, sumKcal } from './validate'
import { LOCAL_USER, type MealItem, type SavedMeal, type UserId } from './types'

export interface SavedMealInput {
  name: string
  items: MealItem[]
}

export const savedMealRepo = {
  /** kcal is derived from the items so the list can show it without loading them. */
  async create(input: SavedMealInput, userId: UserId = LOCAL_USER): Promise<SavedMeal> {
    if (input.name.trim() === '') throw new TypeError('saved meal name is required')
    assertItems(input.items)
    const now = Date.now()
    const meal: SavedMeal = {
      userId,
      name: input.name.trim(),
      items: cloneItems(input.items),
      kcal: sumKcal(input.items),
      lastUsedAt: null,
      createdAt: now,
      updatedAt: now,
    }
    return withDb(async (db) => ({ ...meal, id: await db.savedMeals.add(meal) }))
  },

  get(id: number, userId: UserId = LOCAL_USER): Promise<SavedMeal | undefined> {
    return withDb(async (db) => {
      const meal = await db.savedMeals.get(id)
      return meal?.userId === userId ? meal : undefined
    })
  },

  async update(id: number, patch: Partial<SavedMealInput>, userId: UserId = LOCAL_USER): Promise<SavedMeal> {
    if (patch.items) assertItems(patch.items)
    return withDb((db) =>
      db.transaction('rw', db.savedMeals, async () => {
        const existing = await db.savedMeals.get(id)
        if (!existing || existing.userId !== userId) throw new NotFoundError('savedMeals', id)
        const items = patch.items ? cloneItems(patch.items) : existing.items
        const name = patch.name !== undefined ? patch.name.trim() : existing.name
        if (name === '') throw new TypeError('saved meal name is required')
        const next: SavedMeal = { ...existing, name, items, kcal: sumKcal(items), updatedAt: Date.now() }
        await db.savedMeals.put(next)
        return next
      }),
    )
  },

  delete(id: number, userId: UserId = LOCAL_USER): Promise<SavedMeal | undefined> {
    return withDb((db) =>
      db.transaction('rw', db.savedMeals, async () => {
        const existing = await db.savedMeals.get(id)
        if (!existing || existing.userId !== userId) return undefined
        await db.savedMeals.delete(id)
        return existing
      }),
    )
  },

  async restore(meal: SavedMeal): Promise<SavedMeal> {
    if (meal.id === undefined) throw new TypeError('cannot restore a saved meal without its id')
    return withDb(async (db) => {
      await db.savedMeals.put(meal)
      return meal
    })
  },

  /** Every saved meal, alphabetical. */
  list(userId: UserId = LOCAL_USER): Promise<SavedMeal[]> {
    return withDb(async (db) => {
      const rows = await db.savedMeals.where('userId').equals(userId).toArray()
      return rows.sort((a, b) => a.name.localeCompare(b.name))
    })
  },

  /** Most recently used first; never-used meals are excluded. */
  recents(limit = 20, userId: UserId = LOCAL_USER): Promise<SavedMeal[]> {
    return withDb((db) =>
      db.savedMeals
        .where('[userId+lastUsedAt]')
        .between([userId, TIME_MIN], [userId, TIME_MAX], true, true)
        .reverse()
        .limit(limit)
        .toArray(),
    )
  },

  touchUsed(id: number, userId: UserId = LOCAL_USER, now: number = Date.now()): Promise<void> {
    return withDb((db) =>
      db.transaction('rw', db.savedMeals, async () => {
        const existing = await db.savedMeals.get(id)
        if (existing?.userId === userId) await db.savedMeals.update(id, { lastUsedAt: now, updatedAt: now })
      }),
    )
  },
}
