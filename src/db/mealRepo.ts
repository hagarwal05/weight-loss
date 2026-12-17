import { bumpEntryCounter } from './backupState'
import { assertDayKey } from './dayKey'
import { NotFoundError } from './errors'
import { DAY_MAX, DAY_MIN } from './keys'
import { withDb } from './status'
import { assertItems, assertSlot, cloneItems, MEAL_SLOTS } from './validate'
import { LOCAL_USER, type DayKey, type Meal, type MealItem, type MealSlot, type UserId } from './types'

export interface MealInput {
  date: DayKey
  slot: MealSlot
  items: MealItem[]
  /** <= 50 KB JPEG thumbnail of an AI photo; the full photo is never stored. */
  thumb?: Blob | null
}

export type MealPatch = Partial<MealInput>

/** Chronological within a day: breakfast first, then insertion order. */
export function compareMeals(a: Meal, b: Meal): number {
  return (
    a.date.localeCompare(b.date) ||
    MEAL_SLOTS.indexOf(a.slot) - MEAL_SLOTS.indexOf(b.slot) ||
    a.createdAt - b.createdAt ||
    (a.id ?? 0) - (b.id ?? 0)
  )
}

export const mealRepo = {
  async add(input: MealInput, userId: UserId = LOCAL_USER): Promise<Meal> {
    assertDayKey(input.date)
    assertSlot(input.slot)
    assertItems(input.items)
    const now = Date.now()
    const meal: Meal = {
      userId,
      date: input.date,
      slot: input.slot,
      items: cloneItems(input.items),
      thumb: input.thumb ?? null,
      createdAt: now,
      updatedAt: now,
    }
    return withDb((db) =>
      db.transaction('rw', db.meals, db.settings, async () => {
        const id = await db.meals.add(meal)
        await bumpEntryCounter(db, userId, 1)
        return { ...meal, id }
      }),
    )
  },

  get(id: number, userId: UserId = LOCAL_USER): Promise<Meal | undefined> {
    return withDb(async (db) => {
      const meal = await db.meals.get(id)
      return meal?.userId === userId ? meal : undefined
    })
  },

  /** Patch a meal; omitted fields (including thumb) are kept. Throws NotFoundError if it's gone. */
  async update(id: number, patch: MealPatch, userId: UserId = LOCAL_USER): Promise<Meal> {
    if (patch.date !== undefined) assertDayKey(patch.date)
    if (patch.slot !== undefined) assertSlot(patch.slot)
    if (patch.items !== undefined) assertItems(patch.items)
    return withDb((db) =>
      db.transaction('rw', db.meals, async () => {
        const existing = await db.meals.get(id)
        if (!existing || existing.userId !== userId) throw new NotFoundError('meals', id)
        const next: Meal = {
          ...existing,
          date: patch.date ?? existing.date,
          slot: patch.slot ?? existing.slot,
          items: patch.items ? cloneItems(patch.items) : existing.items,
          thumb: patch.thumb !== undefined ? patch.thumb : (existing.thumb ?? null),
          updatedAt: Date.now(),
        }
        await db.meals.put(next)
        return next
      }),
    )
  },

  /** Returns the removed row so the UI can offer "Undo" via restore(row); undefined if it didn't exist. */
  delete(id: number, userId: UserId = LOCAL_USER): Promise<Meal | undefined> {
    return withDb((db) =>
      db.transaction('rw', db.meals, async () => {
        const existing = await db.meals.get(id)
        if (!existing || existing.userId !== userId) return undefined
        await db.meals.delete(id)
        return existing
      }),
    )
  },

  /** Put a deleted meal back under its ORIGINAL id (updatedAt is bumped). Doesn't count as a new entry. */
  async restore(meal: Meal): Promise<Meal> {
    if (meal.id === undefined) throw new TypeError('cannot restore a meal without its id')
    assertDayKey(meal.date)
    return withDb(async (db) => {
      const next = { ...meal, updatedAt: Date.now() }
      await db.meals.put(next)
      return next
    })
  },

  async forDay(date: DayKey, userId: UserId = LOCAL_USER): Promise<Meal[]> {
    assertDayKey(date)
    return withDb(async (db) => (await db.meals.where('[userId+date]').equals([userId, date]).toArray()).sort(compareMeals))
  },

  /** Inclusive on both ends, ordered by day then slot. */
  async forRange(from: DayKey, to: DayKey, userId: UserId = LOCAL_USER): Promise<Meal[]> {
    assertDayKey(from, 'from')
    assertDayKey(to, 'to')
    return withDb(async (db) =>
      (await db.meals.where('[userId+date]').between([userId, from], [userId, to], true, true).toArray()).sort(compareMeals),
    )
  },

  /**
   * Copy every meal of `fromDate` onto `toDate` ("same as yesterday"), appending to what is already
   * there. Items are deep copies; thumbnails are not copied (a photo belongs to one meal). Returns the
   * new rows, empty when the source day has no meals.
   */
  async copyDay(fromDate: DayKey, toDate: DayKey, userId: UserId = LOCAL_USER): Promise<Meal[]> {
    assertDayKey(fromDate, 'fromDate')
    assertDayKey(toDate, 'toDate')
    if (fromDate === toDate) throw new RangeError('copyDay needs two different days')
    return withDb((db) =>
      db.transaction('rw', db.meals, db.settings, async () => {
        const source = (await db.meals.where('[userId+date]').equals([userId, fromDate]).toArray()).sort(compareMeals)
        const now = Date.now()
        const copies: Meal[] = source.map((meal) => ({
          userId,
          date: toDate,
          slot: meal.slot,
          items: cloneItems(meal.items),
          thumb: null,
          createdAt: now,
          updatedAt: now,
        }))
        if (copies.length === 0) return []
        const ids = await db.meals.bulkAdd(copies, { allKeys: true })
        await bumpEntryCounter(db, userId, copies.length)
        return copies.map((copy, i) => ({ ...copy, id: ids[i] as number }))
      }),
    )
  },

  /** Earliest and latest day that has meals, or null. Handy to bound the calendar. */
  async dateSpan(userId: UserId = LOCAL_USER): Promise<{ first: DayKey; last: DayKey } | null> {
    return withDb(async (db) => {
      const range = db.meals.where('[userId+date]').between([userId, DAY_MIN], [userId, DAY_MAX], true, true)
      const [first, last] = await Promise.all([range.clone().first(), range.clone().last()])
      return first && last ? { first: first.date, last: last.date } : null
    })
  },

  count(userId: UserId = LOCAL_USER): Promise<number> {
    return withDb((db) => db.meals.where('userId').equals(userId).count())
  },
}
