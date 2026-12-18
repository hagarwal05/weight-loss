import type { DayKey } from '@/db/types'
import { addDaysKey, dayKeyToDate } from '@/domain'

/** "Today", "Yesterday", else "Tue, Dec 15" (with the year once it isn't this year). */
export function dayLabel(date: DayKey, today: DayKey): string {
  if (date === today) return 'Today'
  if (date === addDaysKey(today, -1)) return 'Yesterday'
  const sameYear = date.slice(0, 4) === today.slice(0, 4)
  return dayKeyToDate(date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) })
}

/** "Tuesday, December 15" for headings and screen readers. */
export function longDayLabel(date: DayKey): string {
  return dayKeyToDate(date).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
}

export const fmtInt = (n: number): string => Math.round(n).toLocaleString('en-US')
