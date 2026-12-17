import { bumpEntryCounter } from './backupState'
import { assertDayKey, localTimeZone } from './dayKey'
import { DAY_MAX, DAY_MIN } from './keys'
import { withDb } from './status'
import { assertFiniteAtLeast } from './validate'
import { LOCAL_USER, type DayKey, type UserId, type WeightEntry } from './types'

export interface WeightInput {
  date: DayKey
  /** Kilograms at full precision; never round-trip through display units. */
  kg: number
  tz?: string
  source?: WeightEntry['source']
  /** Omit to keep an existing note when re-weighing the same day; pass null to clear it. */
  note?: string | null
}

export const MAX_KG = 700

export const weightRepo = {
  /** One row per day: a second weigh-in on the same date overwrites kg (createdAt is kept). */
  async upsert(input: WeightInput, userId: UserId = LOCAL_USER): Promise<WeightEntry> {
    assertDayKey(input.date)
    assertFiniteAtLeast(input.kg, 0.001, 'kg')
    if (input.kg > MAX_KG) throw new RangeError(`kg must be at most ${MAX_KG}`)
    return withDb((db) =>
      db.transaction('rw', db.weights, db.settings, async () => {
        const existing = await db.weights.get([userId, input.date])
        const now = Date.now()
        const entry: WeightEntry = {
          userId,
          date: input.date,
          kg: input.kg,
          tz: input.tz ?? existing?.tz ?? localTimeZone(),
          source: input.source ?? existing?.source ?? 'manual',
          note: input.note !== undefined ? input.note : (existing?.note ?? null),
          createdAt: existing?.createdAt ?? now,
          updatedAt: now,
        }
        await db.weights.put(entry)
        if (!existing) await bumpEntryCounter(db, userId, 1)
        return entry
      }),
    )
  },

  async getByDay(date: DayKey, userId: UserId = LOCAL_USER): Promise<WeightEntry | undefined> {
    assertDayKey(date)
    return withDb((db) => db.weights.get([userId, date]))
  },

  /** Inclusive on both ends; lexicographic order on 'YYYY-MM-DD' makes month/year boundaries work. */
  async range(from: DayKey, to: DayKey, userId: UserId = LOCAL_USER): Promise<WeightEntry[]> {
    assertDayKey(from, 'from')
    assertDayKey(to, 'to')
    return withDb((db) =>
      db.weights
        .where('[userId+date]')
        .between([userId, from], [userId, to], true, true)
        .toArray(),
    )
  },

  /** Every entry, oldest first. */
  listAll(userId: UserId = LOCAL_USER): Promise<WeightEntry[]> {
    return withDb((db) =>
      db.weights
        .where('[userId+date]')
        .between([userId, DAY_MIN], [userId, DAY_MAX], true, true)
        .toArray(),
    )
  },

  /** Most recent entry, if any. */
  latest(userId: UserId = LOCAL_USER): Promise<WeightEntry | undefined> {
    return withDb((db) =>
      db.weights
        .where('[userId+date]')
        .between([userId, DAY_MIN], [userId, DAY_MAX], true, true)
        .reverse()
        .first(),
    )
  },

  /** Returns the removed row (so the UI can offer undo via restore), or undefined if there was none. */
  async delete(date: DayKey, userId: UserId = LOCAL_USER): Promise<WeightEntry | undefined> {
    assertDayKey(date)
    return withDb((db) =>
      db.transaction('rw', db.weights, async () => {
        const existing = await db.weights.get([userId, date])
        if (existing) await db.weights.delete([userId, date])
        return existing
      }),
    )
  },

  /** Put back a row returned by delete(). Idempotent for the same row. */
  async restore(entry: WeightEntry): Promise<WeightEntry> {
    assertDayKey(entry.date)
    return withDb(async (db) => {
      const next = { ...entry, updatedAt: Date.now() }
      await db.weights.put(next)
      return next
    })
  },

  count(userId: UserId = LOCAL_USER): Promise<number> {
    return withDb((db) => db.weights.where('userId').equals(userId).count())
  },
}
