/** Milestone-segmented goal bar maths (REPORT §8.3), pure so the card stays presentational. */
import { MAINTENANCE_SCALE_KG, dayKeyToDate, diffDays, milestoneKgs } from '@/domain'
import type { DayKey, UnitsPref } from '@/db/types'

export const MAX_SEGMENTS = 16
const MAINTENANCE_START_TOLERANCE_KG = 0.1

const clamp01 = (value: number): number => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0)

/**
 * One fill (0..1) per segment, nearest milestone first. Segments follow the milestones (every 2 kg
 * or 5 lb): the last one is the stretch from the final milestone to the goal. A journey with more
 * than 16 milestones is drawn as 16 equal slices of the overall progress instead. A maintenance
 * goal (start at the goal) is one segment that fills as the trend settles near it.
 */
export function goalSegments(startKg: number, goalKg: number, trendKg: number, units: UnitsPref): number[] {
  if (![startKg, goalKg, trendKg].every(Number.isFinite)) return [0]
  if (Math.abs(startKg - goalKg) < MAINTENANCE_START_TOLERANCE_KG) return [clamp01(1 - Math.abs(trendKg - goalKg) / MAINTENANCE_SCALE_KG)]
  const bounds = [startKg, ...milestoneKgs(startKg, goalKg, units), goalKg]
  const count = bounds.length - 1
  if (count > MAX_SEGMENTS) {
    const progress = clamp01((trendKg - startKg) / (goalKg - startKg))
    return Array.from({ length: MAX_SEGMENTS }, (_, i) => clamp01(progress * MAX_SEGMENTS - i))
  }
  return Array.from({ length: count }, (_, i) => clamp01((trendKg - bounds[i]!) / (bounds[i + 1]! - bounds[i]!)))
}

/** Overall progress 0..1 from start to goal (the spoken percentage; segments weight a short last stretch like a full step). */
export function goalProgress(startKg: number, goalKg: number, trendKg: number): number {
  if (![startKg, goalKg, trendKg].every(Number.isFinite)) return 0
  if (Math.abs(startKg - goalKg) < MAINTENANCE_START_TOLERANCE_KG) return clamp01(1 - Math.abs(trendKg - goalKg) / MAINTENANCE_SCALE_KG)
  return clamp01((trendKg - startKg) / (goalKg - startKg))
}

/** "Mar 14", or "Mar 14, 2028" when the date is not in the current year of `today`. */
export function formatProjectionDate(date: DayKey, today: DayKey, locale?: string): string {
  const sameYear = date.slice(0, 4) === today.slice(0, 4)
  return dayKeyToDate(date).toLocaleDateString(locale, sameYear ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' })
}

/** True for a date far enough ahead that the year helps (used only for wording, not logic). */
export const isFarAway = (date: DayKey, today: DayKey): boolean => diffDays(today, date) > 300
