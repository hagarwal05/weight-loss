/** Goal validation, projection and milestones (REPORT §9.5, DECISIONS D2 safety rules). */
import type { DayKey, UnitsPref } from '@/db/types'
import { UNDERWEIGHT_BMI, bmiOf, isPlausibleHeightCm, isPlausibleKg } from './bmi'
import { addDaysKey, diffDays, parseDayKey } from './dayKey'
import { type TrendPoint, currentSegment, latestPoint, leastSquaresSlope, readingCount } from './trend'
import { KG_PER_LB } from './units'

/** TrendWeight's maintenance range: goal +/- 2.5 lb. */
export const MAINTENANCE_BAND_KG = 1.134
export const MIN_READINGS_FOR_GOAL_DATE = 14
export const SLOPE_WINDOW_POINTS = 14
/** REPORT §9.5: a 14-day comparison needs at least 9 real readings. */
export const MIN_REAL_READINGS_IN_SLOPE_WINDOW = 9
export const MIN_PROJECTED_KG_PER_WEEK = 0.05
/** Beyond this the date is noise, not information. */
export const MAX_PROJECTION_DAYS = 5 * 365
/** Don't project from data older than this. */
export const MAX_STALE_DAYS = 14
export const MILESTONE_STEP_KG = 2
export const MILESTONE_STEP_LB = 5

/** Lightest goal weight that keeps BMI at 18.5 (REPORT §4.2 safety rule). */
export const minGoalKg = (heightCm: number): number => UNDERWEIGHT_BMI * (heightCm / 100) ** 2

// Floating point: 18.5 * 1.865^2 / 1.865^2 is 18.499999999999996, which is the boundary, not below it.
const BMI_EPSILON = 1e-9

/**
 * The minimum goal in display units, rounded UP to one decimal so the number we show is always
 * one validateGoal accepts (rounding half-away would tell half of all heights a refused value).
 */
export function minGoalDisplayValue(heightCm: number, units: UnitsPref): number {
  const kg = minGoalKg(heightCm)
  const value = units === 'imperial' ? kg / KG_PER_LB : kg
  return Math.ceil(value * 10 - 1e-9) / 10
}

export type GoalRefusal = 'invalid-weight' | 'invalid-height' | 'below-healthy-bmi' | 'date-not-in-future'

export type GoalCheck = { ok: true } | { ok: false; reason: GoalRefusal; minKg?: number }

/** Refuses goals that imply BMI < 18.5 (any direction, so a gain goal to 18.0 is refused too). */
export function validateGoal(input: {
  targetKg: number
  heightCm: number
  targetDate?: DayKey | null
  today?: DayKey
}): GoalCheck {
  if (!isPlausibleKg(input.targetKg)) return { ok: false, reason: 'invalid-weight' }
  if (!isPlausibleHeightCm(input.heightCm)) return { ok: false, reason: 'invalid-height' }
  if (bmiOf(input.targetKg, input.heightCm) < UNDERWEIGHT_BMI - BMI_EPSILON) {
    return { ok: false, reason: 'below-healthy-bmi', minKg: minGoalKg(input.heightCm) }
  }
  if (input.targetDate && input.today) {
    if (!parseDayKey(input.targetDate) || !parseDayKey(input.today) || input.targetDate <= input.today) {
      return { ok: false, reason: 'date-not-in-future' }
    }
  }
  return { ok: true }
}

// Epsilon: 76.134 - 75 is 1.1340000000000003 in floating point, which must still count as on the edge.
export const isInMaintenanceBand = (trendKg: number, goalKg: number): boolean =>
  Number.isFinite(trendKg) && Number.isFinite(goalKg) && Math.abs(trendKg - goalKg) <= MAINTENANCE_BAND_KG + 1e-9

export type GoalProjection =
  | { status: 'ok'; days: number; date: DayKey; ratePerWeekKg: number }
  | { status: 'reached' }
  | { status: 'not-enough-data' | 'stale' | 'wrong-direction' | 'too-slow' | 'too-far' }

/**
 * "At your current pace": days = (goal - trend) / slope, a positive number when the slope points
 * at the goal (the REPORT's `(trend - goal) / rate` has the sign backwards for a falling slope).
 * Anchored at the last trend point's date, since that is when the trend value was true.
 */
export function projectGoal(series: readonly TrendPoint[], goalKg: number, today: DayKey): GoalProjection {
  const last = latestPoint(series)
  if (!last || !Number.isFinite(goalKg) || !parseDayKey(today)) return { status: 'not-enough-data' }
  if (isInMaintenanceBand(last.trend, goalKg)) return { status: 'reached' }
  // Counted on the current segment: readings from before a >14-day gap say nothing about today's pace.
  const segment = currentSegment(series)
  if (readingCount(segment) < MIN_READINGS_FOR_GOAL_DATE) return { status: 'not-enough-data' }
  if (diffDays(last.date, today) > MAX_STALE_DAYS) return { status: 'stale' }
  const window = segment.slice(-SLOPE_WINDOW_POINTS)
  if (window.length < SLOPE_WINDOW_POINTS) return { status: 'not-enough-data' }
  if (readingCount(window) < MIN_REAL_READINGS_IN_SLOPE_WINDOW) return { status: 'not-enough-data' }
  const slope = leastSquaresSlope(window)
  if (slope === null) return { status: 'not-enough-data' }
  const ratePerWeekKg = slope * 7
  if (Math.abs(ratePerWeekKg) < MIN_PROJECTED_KG_PER_WEEK) return { status: 'too-slow' }
  const delta = goalKg - last.trend
  if (Math.sign(delta) !== Math.sign(slope)) return { status: 'wrong-direction' }
  const days = delta / slope
  if (days > MAX_PROJECTION_DAYS) return { status: 'too-far' }
  // Epsilon: (75 - 80) / -0.05 is 100.00000000000001 in floating point, which must not become 101.
  const whole = Math.max(1, Math.ceil(days - 1e-6))
  return { status: 'ok', days: whole, date: addDaysKey(last.date, whole), ratePerWeekKg }
}

/** Milestone weights between start and goal, every 2 kg (metric) or 5 lb (imperial), nearest first. */
export function milestoneKgs(startKg: number, goalKg: number, units: UnitsPref): number[] {
  if (!Number.isFinite(startKg) || !Number.isFinite(goalKg) || startKg === goalKg) return []
  const step = units === 'imperial' ? MILESTONE_STEP_LB * KG_PER_LB : MILESTONE_STEP_KG
  const direction = Math.sign(goalKg - startKg)
  const out: number[] = []
  for (let i = 1; ; i++) {
    const kg = startKg + direction * step * i
    // Epsilon: accumulated steps land on the goal as 30.200000000000003, which is the goal, not a milestone.
    if (direction * (goalKg - kg) <= 1e-6) break
    out.push(kg)
  }
  return out
}

/** How many milestones the trend has passed (0 until the first step). */
export function milestonesReached(startKg: number, goalKg: number, trendKg: number, units: UnitsPref): number {
  const direction = Math.sign(goalKg - startKg)
  return milestoneKgs(startKg, goalKg, units).filter((kg) => (direction < 0 ? trendKg <= kg : trendKg >= kg)).length
}
