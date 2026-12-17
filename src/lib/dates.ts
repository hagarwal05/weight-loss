/** Small calendar helpers (date-fns arrives with the data layer in M2). Local time throughout. */

/**
 * First instant of the local day. In zones whose DST change skips local midnight (Santiago, Havana,
 * Beirut) that is 01:00, not 00:00, so never compare days by epoch milliseconds: use the YYYY-MM-DD
 * keys in src/domain/dayKey.ts for day arithmetic.
 */
export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

export function addDays(date: Date, days: number): Date {
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  return next
}

export function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

/** The last `count` days ending today (oldest first). */
export function lastNDays(today: Date, count: number): Date[] {
  const end = startOfDay(today)
  return Array.from({ length: count }, (_, index) => addDays(end, index - (count - 1)))
}

export interface MonthCell {
  date: Date
  inMonth: boolean
}

/**
 * Month grid as full weeks (Sunday-first by default, as on a US iPhone).
 * Always 4-6 rows of 7 cells; leading/trailing cells belong to adjacent months.
 */
export function monthGrid(anyDayInMonth: Date, weekStartsOn: 0 | 1 = 0): MonthCell[][] {
  const first = new Date(anyDayInMonth.getFullYear(), anyDayInMonth.getMonth(), 1)
  const lead = (first.getDay() - weekStartsOn + 7) % 7
  const gridStart = addDays(first, -lead)
  const daysInMonth = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  const weeks = Math.ceil((lead + daysInMonth) / 7)
  return Array.from({ length: weeks }, (_, week) =>
    Array.from({ length: 7 }, (_, day) => {
      const date = addDays(gridStart, week * 7 + day)
      return { date, inMonth: date.getMonth() === first.getMonth() }
    }),
  )
}

export function greetingFor(date: Date): string {
  const hour = date.getHours()
  if (hour < 5) return 'Hello, night owl'
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}
