/**
 * Trend weight (REPORT §9.4): Hacker's Diet EMA, alpha 0.1, on a linearly interpolated daily
 * series (TrendWeight approach). Pure; never mutates its input.
 */
import type { DayKey, WeightEntry } from '@/db/types'
import { isPlausibleKg } from './bmi'
import { addDaysKey, diffDays, isDayKey } from './dayKey'

export const TREND_ALPHA = 0.1
/** Gaps longer than this are not interpolated: the EMA restarts at the first new reading. */
export const MAX_INTERPOLATION_GAP_DAYS = 14
/** A raw reading further than this fraction from the trend asks for confirmation (REPORT §4.2). */
export const OUTLIER_FRACTION = 0.03

export type Reading = Pick<WeightEntry, 'date' | 'kg'> & Partial<Pick<WeightEntry, 'source' | 'createdAt'>>

export interface TrendPoint {
  date: DayKey
  /** The reading, or the linear interpolation between the neighbouring readings. */
  kg: number
  trend: number
  interpolated: boolean
  /** First point of a segment: the series start or the first reading after a >14-day gap. */
  restart: boolean
}

/**
 * Drops unusable rows (bad date, non-finite or implausible kg), keeps one reading per day
 * (manual beats import, then the earliest createdAt, then input order) and sorts by date.
 */
export function normalizeReadings(readings: readonly Reading[]): Reading[] {
  const byDay = new Map<DayKey, Reading>()
  for (const reading of readings) {
    if (!isDayKey(reading.date) || !isPlausibleKg(reading.kg)) continue
    const existing = byDay.get(reading.date)
    if (!existing || beats(reading, existing)) byDay.set(reading.date, reading)
  }
  return [...byDay.values()].sort((a, b) => (a.date < b.date ? -1 : 1))
}

function beats(candidate: Reading, existing: Reading): boolean {
  const candidateManual = candidate.source !== 'import'
  const existingManual = existing.source !== 'import'
  if (candidateManual !== existingManual) return candidateManual
  return (candidate.createdAt ?? Infinity) < (existing.createdAt ?? Infinity)
}

export function computeTrend(readings: readonly Reading[], alpha: number = TREND_ALPHA): TrendPoint[] {
  const a = Number.isFinite(alpha) && alpha > 0 && alpha <= 1 ? alpha : TREND_ALPHA
  const real = normalizeReadings(readings)
  const points: TrendPoint[] = []
  let trend = 0
  let previous: Reading | undefined
  for (const reading of real) {
    const gap = previous ? diffDays(previous.date, reading.date) : 0
    if (!previous || gap > MAX_INTERPOLATION_GAP_DAYS) {
      trend = reading.kg
      points.push({ date: reading.date, kg: reading.kg, trend, interpolated: false, restart: true })
    } else {
      for (let step = 1; step < gap; step++) {
        const kg = previous.kg + ((reading.kg - previous.kg) * step) / gap
        trend += a * (kg - trend)
        points.push({ date: addDaysKey(previous.date, step), kg, trend, interpolated: true, restart: false })
      }
      trend += a * (reading.kg - trend)
      points.push({ date: reading.date, kg: reading.kg, trend, interpolated: false, restart: false })
    }
    previous = reading
  }
  return points
}

export const latestPoint = (series: readonly TrendPoint[]): TrendPoint | null => series[series.length - 1] ?? null

/** Real (non-interpolated) readings in the whole series. */
export const readingCount = (series: readonly TrendPoint[]): number => series.filter((p) => !p.interpolated).length

/** The points since the last restart (a vacation gap must not feed a slope or a rate). */
export function currentSegment(series: readonly TrendPoint[]): TrendPoint[] {
  for (let i = series.length - 1; i >= 0; i--) {
    if (series[i]!.restart) return series.slice(i)
  }
  return [...series]
}

/** Least-squares slope of trend over calendar days (kg/day); null with fewer than 2 points. */
export function leastSquaresSlope(points: readonly TrendPoint[]): number | null {
  const first = points[0]
  if (!first || points.length < 2) return null
  let sx = 0
  let sy = 0
  let sxx = 0
  let sxy = 0
  for (const point of points) {
    const x = diffDays(first.date, point.date)
    sx += x
    sy += point.trend
    sxx += x * x
    sxy += x * point.trend
  }
  const n = points.length
  const denominator = n * sxx - sx * sx
  return denominator === 0 ? null : (n * sxy - sx * sy) / denominator
}

/** Real readings needed inside a 7 / 14 / 28-day window before a change over it means anything (REPORT §9.5). */
export const MIN_REAL_READINGS_FOR_WINDOW: Readonly<Record<number, number>> = Object.freeze({ 7: 4, 14: 9, 28: 19 })

export function minRealReadingsFor(windowDays: number): number {
  return MIN_REAL_READINGS_FOR_WINDOW[windowDays] ?? Math.ceil((windowDays * 4) / 7)
}

/**
 * Signed trend change in kg per week (negative = losing) over the last `windowDays`, from the
 * current segment only. Uses the oldest point inside the window and scales to 7 days, so 7
 * consecutive readings (span 6) still give a rate. Null when the span is under 3 days or the
 * window holds too few real readings: two weigh-ins after a restart are the raw scale, not a trend.
 */
export function trendChangePerWeek(series: readonly TrendPoint[], windowDays = 7): number | null {
  const segment = currentSegment(series)
  const last = segment[segment.length - 1]
  if (!last) return null
  const oldest = addDaysKey(last.date, -windowDays)
  const inWindow = segment.filter((p) => p.date >= oldest)
  const then = inWindow[0]
  if (!then) return null
  if (inWindow.filter((p) => !p.interpolated).length < minRealReadingsFor(windowDays)) return null
  const span = diffDays(then.date, last.date)
  return span < 3 ? null : ((last.trend - then.trend) * 7) / span
}

/** True when a raw reading is more than 3 % off the trend (confirm before saving, typo guard). */
export function deviatesFromTrend(kg: number, trendKg: number, fraction = OUTLIER_FRACTION): boolean {
  if (!Number.isFinite(kg) || !Number.isFinite(trendKg) || trendKg <= 0) return false
  return Math.abs(kg - trendKg) / trendKg > fraction
}
