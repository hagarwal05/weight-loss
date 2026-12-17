import { eachDayKey } from './dayKey'
import { withDb } from './status'
import { LOCAL_USER, type DayKey, type UserId } from './types'

export interface DaySummary {
  date: DayKey
  /** Total kcal of every meal item that day (0 when nothing is logged). */
  kcal: number
  mealCount: number
  hasWeight: boolean
  /** Raw weigh-in for the day, kg at full precision. */
  weightKg: number | null
}

export const EMPTY_DAY_SUMMARIES: Readonly<Record<DayKey, DaySummary>> = Object.freeze({})

/**
 * One summary per day in [from, to] (inclusive), including empty days, for the month calendar.
 * Both queries run in one read transaction so the numbers can't disagree mid-write.
 */
export function daySummaries(from: DayKey, to: DayKey, userId: UserId = LOCAL_USER): Promise<Record<DayKey, DaySummary>> {
  const days = eachDayKey(from, to)
  return withDb((db) =>
    db.transaction('r', db.meals, db.weights, async () => {
      const [meals, weights] = await Promise.all([
        db.meals.where('[userId+date]').between([userId, from], [userId, to], true, true).toArray(),
        db.weights.where('[userId+date]').between([userId, from], [userId, to], true, true).toArray(),
      ])
      const summaries: Record<DayKey, DaySummary> = {}
      for (const date of days) summaries[date] = { date, kcal: 0, mealCount: 0, hasWeight: false, weightKg: null }
      for (const meal of meals) {
        const day = summaries[meal.date]
        if (!day) continue
        day.mealCount += 1
        day.kcal += meal.items.reduce((total, item) => total + item.kcal, 0)
      }
      for (const entry of weights) {
        const day = summaries[entry.date]
        if (day) {
          day.hasWeight = true
          day.weightKg = entry.kg
        }
      }
      return summaries
    }),
  )
}
