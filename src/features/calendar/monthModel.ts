/**
 * The month grid as data: one cell per day with its ring fraction and weigh-in flag. Pure, so the
 * leading/trailing blanks, the future dimming and the marks are testable without rendering.
 */
import type { DayKey } from '@/db/types'
import type { DaySummary } from '@/db'
import { calendarDayKey, dayKeyToDate, formatDayKey, parseDayKey } from '@/domain'
import { monthGrid } from '@/lib/dates'

export interface MonthKey {
  y: number
  /** 1-12 */
  m: number
}

export const monthOf = (day: DayKey): MonthKey => {
  const parts = parseDayKey(day)
  if (!parts) throw new RangeError(`Invalid day key: ${day}`)
  return { y: parts.y, m: parts.m }
}

export const shiftMonth = ({ y, m }: MonthKey, delta: number): MonthKey => {
  const index = y * 12 + (m - 1) + delta
  return { y: Math.floor(index / 12), m: (index % 12) + 1 }
}

export const sameMonth = (a: MonthKey, b: MonthKey): boolean => a.y === b.y && a.m === b.m

export const monthLabel = ({ y, m }: MonthKey): string => new Date(y, m - 1, 1, 12).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })

export interface Cell {
  date: DayKey
  /** Day number shown in the cell. */
  day: number
  /** Leading/trailing days of the neighbouring months are blank cells. */
  inMonth: boolean
  isToday: boolean
  isFuture: boolean
}

export interface Grid {
  weeks: Cell[][]
  /** First and last day of the whole grid (the range to ask the db for). */
  from: DayKey
  to: DayKey
}

/** Sunday-first weeks covering the month. `today` marks the outlined cell and dims what follows it. */
export function buildGrid(month: MonthKey, today: DayKey): Grid {
  const raw = monthGrid(new Date(month.y, month.m - 1, 1, 12), 0)
  const weeks = raw.map((week) =>
    week.map(({ date, inMonth }) => {
      const key = calendarDayKey(date)
      return { date: key, day: date.getDate(), inMonth, isToday: key === today, isFuture: key > today }
    }),
  )
  const first = weeks[0]?.[0]?.date ?? formatDayKey(month.y, month.m, 1)
  const last = weeks[weeks.length - 1]?.[6]?.date ?? first
  return { weeks, from: first, to: last }
}

/** Ring fill 0..1 for a day (kcal against the daily target), or null when there is nothing to draw. */
export function ringFraction(summary: DaySummary | undefined, target: number | null): number | null {
  if (!summary || summary.mealCount === 0) return null
  if (target === null || !(target > 0)) return 1 // logged, no target: a full quiet ring means "logged"
  return Math.min(summary.kcal / target, 1)
}

/** The sentence a screen reader hears for a cell. Neutral: no good/bad words. */
export function cellLabel(cell: Cell, summary: DaySummary | undefined, target: number | null, weightText: string | null): string {
  const date = dayKeyToDate(cell.date).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
  const parts = [date + (cell.isToday ? ', today' : '')]
  if (summary && summary.mealCount > 0) {
    const kcal = Math.round(summary.kcal).toLocaleString('en-US')
    parts.push(target && target > 0 ? `${kcal} of ${Math.round(target).toLocaleString('en-US')} calories` : `${kcal} calories`)
  } else if (!cell.isFuture) {
    parts.push('nothing logged')
  }
  if (summary?.hasWeight) parts.push(weightText ? `weighed in at ${weightText}` : 'weighed in')
  return parts.join(', ')
}

/** Days of the shown month with food logged. The grid also asks for the neighbouring months' leading/trailing days, which are blank cells and must not be counted. */
export function loggedDaysIn(grid: Grid, summaries: Readonly<Record<DayKey, DaySummary>>): number {
  return grid.weeks.flat().filter((cell) => cell.inMonth && (summaries[cell.date]?.mealCount ?? 0) > 0).length
}
