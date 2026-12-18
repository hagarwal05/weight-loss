/**
 * Logging streak for the Home chip. A "logged day" is any day with a weigh-in or a meal. Zero decay
 * and never shaming (REPORT §8.6, §8.8): today not being logged yet does not break the streak (the
 * count simply ends yesterday), and a gap just starts a fresh count with no penalty or scolding.
 */
import { addDaysKey, diffDays } from '@/domain'
import type { DaySummary } from '@/db'
import type { DayKey } from '@/db/types'

/** How far back the Home screen looks for logged days (bounds the live query). */
export const STREAK_LOOKBACK_DAYS = 365

/** The consecutive logged days ending today, or ending yesterday while today is still empty. */
export function currentStreak(loggedDays: Iterable<DayKey>, today: DayKey): number {
  const set = loggedDays instanceof Set ? (loggedDays as Set<DayKey>) : new Set(loggedDays)
  let day = set.has(today) ? today : addDaysKey(today, -1)
  let count = 0
  while (set.has(day) && count <= STREAK_LOOKBACK_DAYS + 1) {
    count += 1
    day = addDaysKey(day, -1)
  }
  return count
}

/** Whole days since the most recent logged day on or before today; null when nothing was ever logged. */
export function daysSinceLastLog(loggedDays: Iterable<DayKey>, today: DayKey): number | null {
  let latest: DayKey | null = null
  for (const day of loggedDays) {
    if (day <= today && (latest === null || day > latest)) latest = day
  }
  return latest === null ? null : diffDays(latest, today)
}

/** Days with at least one meal or a weigh-in, from the per-day summaries the calendar also uses. */
export function loggedDaysOf(summaries: Readonly<Record<DayKey, DaySummary>>): Set<DayKey> {
  const days = new Set<DayKey>()
  for (const summary of Object.values(summaries)) {
    if (summary.mealCount > 0 || summary.hasWeight) days.add(summary.date)
  }
  return days
}
