/** Weight-card numbers derived from the trend series (REPORT §8.3), shared by the card and its tests. */
import { addDaysKey, currentSegment, diffDays, formatWeight, latestPoint, roundTo, toDisplayWeight, trendChangePerWeek, type TrendPoint } from '@/domain'
import type { DayKey, UnitsPref } from '@/db/types'

export const SPARK_POINTS = 14
/** A weigh-in older than this is "last time", not "this week": the card and the bubble say so. */
export const STALE_WEIGH_IN_DAYS = 3

export interface WeekDelta {
  /** Signed trend change over the last 7 days, kg (negative = lower). */
  deltaKg: number
  /** The day of the newest reading the change is measured at (may be days before today). */
  asOf: DayKey
  /** Days the change really spans (at most 7); under 7 it is a weekly pace, not a full-week change. */
  spanDays: number
}

/**
 * The trend's change over the last week. It IS the domain's rate (the same one the avatar's mood
 * reads), so the card, the speech bubble and the face can never disagree about whether a week has a
 * trend: null until the window holds enough real weigh-ins, and after a long gap (the trend restarts).
 */
export function weekDelta(series: readonly TrendPoint[]): WeekDelta | null {
  const segment = currentSegment(series)
  const last = latestPoint(segment)
  const deltaKg = trendChangePerWeek(series, 7)
  if (!last || deltaKg === null) return null
  const oldest = addDaysKey(last.date, -7)
  const first = segment.find((point) => point.date >= oldest) ?? last
  return { deltaKg, asOf: last.date, spanDays: diffDays(first.date, last.date) }
}

export type DeltaDirection = 'down' | 'up' | 'steady'

/** Direction after rounding to the displayed precision, so "+0.0 kg" never reads as a change. */
export function deltaDirection(deltaKg: number, units: UnitsPref): DeltaDirection {
  const shown = roundTo(toDisplayWeight(Math.abs(deltaKg), units), 1)
  if (shown === 0) return 'steady'
  return deltaKg < 0 ? 'down' : 'up'
}

export interface SparkPoint {
  date: string
  trend: number
  /** The real reading on that day (absent for interpolated days). */
  kg?: number
}

/** The last 14 trend points of the current segment. */
export function sparkPoints(series: readonly TrendPoint[], count = SPARK_POINTS): SparkPoint[] {
  return currentSegment(series)
    .slice(-count)
    .map((point) => (point.interpolated ? { date: point.date, trend: point.trend } : { date: point.date, trend: point.trend, kg: point.kg }))
}

/** The sparkline's spoken description: direction over the plotted span, in the display unit. */
export function sparkSummary(points: readonly SparkPoint[], units: UnitsPref): string {
  const first = points[0]
  const last = points[points.length - 1]
  if (!first || !last || points.length < 2) return 'Not enough weigh-ins for a trend line yet'
  const days = diffDays(first.date, last.date)
  const delta = last.trend - first.trend
  const span = `over ${days} day${days === 1 ? '' : 's'}`
  const direction = deltaDirection(delta, units)
  if (direction === 'steady') return `Trend steady ${span}`
  return `Trend ${direction} ${formatWeight(Math.abs(delta), units)} ${span}`
}
