import { addDaysKey, calendarDayKey, dayKeysBetween, isDayKey } from '@/domain/dayKey'
import type { DayKey } from './types'

/**
 * Day-key plumbing for the repos. The calendar maths lives in src/domain/dayKey.ts (single source of
 * truth, type-only import back into db, so no runtime cycle); this file only adds the guards the
 * repos need and the device zone with a safe fallback.
 */
export { addDaysKey, calendarDayKey, isDayKey }
export const eachDayKey: (from: DayKey, to: DayKey) => DayKey[] = dayKeysBetween

export function assertDayKey(value: unknown, label = 'date'): asserts value is DayKey {
  if (!isDayKey(value)) throw new RangeError(`${label} must be a 'YYYY-MM-DD' date, got ${JSON.stringify(value)}`)
}

/** IANA zone of this device, e.g. 'America/New_York'; 'UTC' when the runtime can't tell. */
export function localTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}
