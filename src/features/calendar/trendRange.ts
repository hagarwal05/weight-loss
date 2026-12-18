/**
 * Pure maths behind the trend chart: which points a range shows, the sentence that describes them,
 * and the rows of the "Show as table" view. No Chart.js here, so it is cheap to test and the main
 * bundle never pays for the chart library.
 */
import type { DayKey, UnitsPref } from '@/db/types'
import { addDaysKey, diffDays, formatWeight, formatWeightDelta, roundTo, toDisplayWeight, type TrendPoint } from '@/domain'

export const RANGES = ['1M', '3M', '6M', '1Y', 'All'] as const
export type Range = (typeof RANGES)[number]

export const RANGE_LABELS: Record<Range, string> = { '1M': '1 month', '3M': '3 months', '6M': '6 months', '1Y': '1 year', All: 'all time' }

const RANGE_DAYS: Record<Exclude<Range, 'All'>, number> = { '1M': 30, '3M': 91, '6M': 182, '1Y': 365 }

/**
 * The days a bounded range covers. Normally the last N days up to today. When the newest reading is
 * older than that whole window (weigh-ins stopped a while ago), the window slides back to end on that
 * reading instead, so the chart shows what there is rather than claiming the user just started.
 * `anchoredTo` is that last reading's day in the slid case, else null (the screen says so).
 */
export function rangeWindow(series: readonly TrendPoint[], range: Exclude<Range, 'All'>, today: DayKey): { from: DayKey; to: DayKey; anchoredTo: DayKey | null } | null {
  const last = series[series.length - 1]
  if (!last) return null
  const days = RANGE_DAYS[range]
  const end = last.date > today ? last.date : today
  const from = addDaysKey(end, -days)
  if (last.date < from) return { from: addDaysKey(last.date, -days), to: last.date, anchoredTo: last.date }
  return { from, to: end, anchoredTo: null }
}

/** Points inside the range (see rangeWindow for an old series that stopped). */
export function pointsInRange(series: readonly TrendPoint[], range: Range, today: DayKey): TrendPoint[] {
  if (range === 'All') return [...series]
  const window = rangeWindow(series, range, today)
  if (!window) return []
  return series.filter((point) => point.date >= window.from && point.date <= window.to)
}

/** The last weigh-in's day when the range had to slide back to reach it (for the "last weigh-in" note), else null. */
export function staleAnchor(series: readonly TrendPoint[], range: Range, today: DayKey): DayKey | null {
  return range === 'All' ? null : (rangeWindow(series, range, today)?.anchoredTo ?? null)
}

/** Readings (non-interpolated) among points, for the faint raw dots. */
export const readingsOf = (points: readonly TrendPoint[]): TrendPoint[] => points.filter((point) => !point.interpolated)

export type TrendDirection = 'down' | 'up' | 'steady'

export interface TrendSummary {
  /** Spoken/visible sentence, e.g. "Trend down 1.2 kg over 30 days". */
  text: string
  direction: TrendDirection | null
}

/** Direction after rounding to what is shown, so "up 0.0 kg" never appears. */
export function summarizeTrend(points: readonly TrendPoint[], units: UnitsPref): TrendSummary {
  const first = points[0]
  const last = points[points.length - 1]
  if (!first || !last || points.length < 2 || readingsOf(points).length < 2) {
    return { text: 'Not enough weigh-ins for a trend yet.', direction: null }
  }
  const days = Math.max(1, diffDays(first.date, last.date))
  const span = `over ${days} ${days === 1 ? 'day' : 'days'}`
  const delta = last.trend - first.trend
  const shown = roundTo(toDisplayWeight(Math.abs(delta), units), 1)
  if (shown === 0) return { text: `Trend steady ${span}`, direction: 'steady' }
  const direction: TrendDirection = delta < 0 ? 'down' : 'up'
  return { text: `Trend ${direction} ${formatWeight(Math.abs(delta), units)} ${span}`, direction }
}

export interface TableRow {
  date: DayKey
  /** Raw reading, display text; null on interpolated days. */
  weight: string | null
  trend: string
  /** Change in trend from the previous row, e.g. "-0.1 kg". */
  change: string | null
}

/** Newest first, so the latest numbers are on screen without scrolling. */
export function tableRows(points: readonly TrendPoint[], units: UnitsPref, readingsOnly = true): TableRow[] {
  const used = readingsOnly ? readingsOf(points) : points
  return used
    .map((point, index) => {
      const before = used[index - 1]
      return {
        date: point.date,
        weight: point.interpolated ? null : formatWeight(point.kg, units),
        trend: formatWeight(point.trend, units),
        change: before ? formatWeightDelta(point.trend - before.trend, units) : null,
      }
    })
    .reverse()
}

/** Y-axis bounds with breathing room, whole numbers in the display unit (clean ticks). */
export function yBounds(values: readonly number[], units: UnitsPref): { min: number; max: number } | null {
  const shown = values.filter(Number.isFinite).map((kg) => toDisplayWeight(kg, units))
  if (shown.length === 0) return null
  const lo = Math.min(...shown)
  const hi = Math.max(...shown)
  const pad = Math.max(0.6, (hi - lo) * 0.12)
  return { min: Math.floor(lo - pad), max: Math.ceil(hi + pad) }
}
