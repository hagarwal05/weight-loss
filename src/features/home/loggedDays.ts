import { useMemo, useState } from 'react'
import { LOCAL_USER, useLiveState, withDb, type DayKey, type UserId } from '@/db'
import { addDaysKey } from '@/domain'
import { STREAK_LOOKBACK_DAYS } from './streak'

/**
 * Days with a weigh-in or a meal, read from the two date indexes only (keys, not rows): the streak
 * chip needs nothing else, and a year of photo-logged meals would otherwise drag every thumbnail
 * Blob through memory on each log.
 */
export async function loggedDayKeys(from: DayKey, to: DayKey, userId: UserId = LOCAL_USER): Promise<DayKey[]> {
  return withDb(async (db) => {
    const range = [[userId, from], [userId, to]] as const
    const [meals, weights] = await Promise.all([
      db.meals.where('[userId+date]').between(range[0], range[1], true, true).keys(),
      db.weights.where('[userId+date]').between(range[0], range[1], true, true).keys(),
    ])
    const days = new Set<DayKey>()
    for (const key of [...meals, ...weights]) days.add(String((key as unknown as [UserId, DayKey])[1]))
    return [...days]
  })
}

const NO_DAYS: DayKey[] = []

/**
 * The logged days over the last year, or null until the first read lands. After that the previous set
 * is held while a new day's query loads, so a midnight rollover never flashes "Start a streak".
 */
export function useLoggedDays(today: DayKey): ReadonlySet<DayKey> | null {
  const from = addDaysKey(today, -STREAK_LOOKBACK_DAYS)
  const live = useLiveState(() => loggedDayKeys(from, today), [from, today], NO_DAYS)
  const days = useMemo(() => new Set(live.data), [live.data])
  const [held, setHeld] = useState<ReadonlySet<DayKey> | null>(null)
  if (!live.loading && held !== days) setHeld(days)
  return held
}
