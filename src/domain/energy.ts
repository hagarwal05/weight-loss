/** Energy estimate and daily target (REPORT §9.3). Estimates, labelled "+/- 10 %" in the UI. */
import type { DayKey, Sex } from '@/db/types'
import { ASSUMED_AGE } from './age'
import { isPlausibleHeightCm, isPlausibleKg } from './bmi'
import { addDaysKey, diffDays } from './dayKey'
import { MAINTENANCE_BAND_KG } from './goal'
import { type TrendPoint, currentSegment, latestPoint, leastSquaresSlope } from './trend'

/** Wishnofsky 3500 kcal/lb. Short-horizon planning only (Hall 2011); the UI labels it so. */
export const KCAL_PER_KG = 7700
export const DEFAULT_PAL = 1.55
export const MAX_RATE_KG_PER_WEEK = 1
/** Pace used when the goal has no deadline (NHS: 0.5 to 1 kg a week). */
export const DEFAULT_RATE_KG_PER_WEEK = 0.5
export const FLOOR_KCAL_FEMALE = 1200
export const FLOOR_KCAL_MALE = 1500
/** Never auto-generate less than this, whatever the floors say. */
export const ABSOLUTE_MIN_KCAL = 1000

export const OBSERVED_WINDOW_DAYS = 21
export const MIN_LOGGED_DAYS_IN_WINDOW = 16
export const MIN_WEIGHINS_IN_WINDOW = 7
/** A day with less logged than this is treated as partially logged, not as a 500 kcal day. */
export const MIN_LOGGED_DAY_KCAL = 800
export const RETUNE_INTERVAL_DAYS = 14
const OBSERVED_TDEE_MIN_FACTOR = 0.75
const OBSERVED_TDEE_MAX_FACTOR = 1.35

/** Mifflin-St Jeor (1990). Unspecified sex uses the midpoint of the two constants (+5 / -161). */
export function mifflinBmr(input: { kg: number; heightCm: number; age: number; sex: Sex | null }): number {
  const { kg, heightCm, age, sex } = input
  const constant = sex === 'male' ? 5 : sex === 'female' ? -161 : -78
  return 10 * kg + 6.25 * heightCm - 5 * age + constant
}

export interface TdeeEstimate {
  bmr: number
  tdee: number
  /** True when no birth year was on file and ASSUMED_AGE was used. */
  assumedAge: boolean
}

/** Re-run on the CURRENT trend weight: BMR falls as weight falls. Null for implausible inputs. */
export function estimateTdee(input: {
  kg: number
  heightCm: number
  age: number | null
  sex: Sex | null
  pal: number
}): TdeeEstimate | null {
  if (!isPlausibleKg(input.kg) || !isPlausibleHeightCm(input.heightCm)) return null
  if (!Number.isFinite(input.pal) || input.pal < 1 || input.pal > 2.5) return null
  if (input.age !== null && !(Number.isFinite(input.age) && input.age > 0 && input.age < 130)) return null
  const assumedAge = input.age === null
  const bmr = mifflinBmr({ ...input, age: input.age ?? ASSUMED_AGE })
  return { bmr, tdee: bmr * input.pal, assumedAge }
}

export const calorieFloor = (sex: Sex | null): number => (sex === 'female' ? FLOOR_KCAL_FEMALE : FLOOR_KCAL_MALE)

export type TargetWarning = 'rate-capped' | 'floor-applied' | 'below-bmr' | 'no-estimate'

export interface DailyTarget {
  /** Final daily kcal, unrounded (round for display). */
  kcal: number
  /** TDEE minus deficit before the floor was applied. */
  unclampedKcal: number
  floor: number
  /** Signed kg/week the plan assumes (positive = loss). */
  appliedRateKgPerWeek: number
  /** Signed kg/week the goal and date would need, before the 1 kg/week cap. */
  requiredRateKgPerWeek: number
  deficitKcal: number
  warnings: TargetWarning[]
}

/**
 * target = max(floor, TDEE - deficit), deficit = rate * 7700 / 7 with |rate| capped at 1 kg/week.
 * `weeks` null/<=0 means no deadline (default pace). A goal inside the maintenance band eats at TDEE.
 */
export function dailyTarget(input: {
  trendKg: number
  goalKg: number
  weeks: number | null
  tdee: number
  bmr: number
  sex: Sex | null
  maintenanceBandKg?: number
}): DailyTarget {
  const { trendKg, goalKg, tdee, bmr, sex } = input
  const band = input.maintenanceBandKg ?? MAINTENANCE_BAND_KG
  const delta = trendKg - goalKg
  const floor = Math.max(ABSOLUTE_MIN_KCAL, calorieFloor(sex))
  // NaN would slip through Math.max and skip every floor; an unusable input gets the floor, flagged.
  if (![trendKg, goalKg, tdee].every(Number.isFinite)) {
    return {
      kcal: floor, unclampedKcal: floor, floor, appliedRateKgPerWeek: 0, requiredRateKgPerWeek: 0,
      deficitKcal: 0, warnings: ['no-estimate'],
    }
  }
  let required = 0
  if (Math.abs(delta) > band) {
    required = input.weeks !== null && input.weeks > 0 && Number.isFinite(input.weeks)
      ? delta / input.weeks
      : Math.sign(delta) * DEFAULT_RATE_KG_PER_WEEK
  }
  const applied = Math.max(-MAX_RATE_KG_PER_WEEK, Math.min(MAX_RATE_KG_PER_WEEK, required))
  const deficitKcal = (applied * KCAL_PER_KG) / 7
  const unclampedKcal = tdee - deficitKcal
  const kcal = Math.max(floor, unclampedKcal)
  const warnings: TargetWarning[] = []
  if (Math.abs(required) > MAX_RATE_KG_PER_WEEK) warnings.push('rate-capped')
  if (kcal > unclampedKcal) warnings.push('floor-applied')
  if (Number.isFinite(bmr) && kcal < bmr) warnings.push('below-bmr')
  return { kcal, unclampedKcal, floor, appliedRateKgPerWeek: applied, requiredRateKgPerWeek: required, deficitKcal, warnings }
}

export function weeksUntil(targetDate: DayKey | null, today: DayKey): number | null {
  if (!targetDate) return null
  const days = diffDays(today, targetDate)
  return days > 0 ? days / 7 : null
}

export interface IntakeDay {
  date: DayKey
  kcal: number
}

export type ObservedTdee =
  | {
      ok: true
      /** Used value, clamped to a plausible band around the estimate. */
      tdee: number
      rawTdee: number
      clamped: boolean
      slopeKgPerDay: number
      meanKcal: number
      loggedDays: number
    }
  | { ok: false; reason: 'too-short' | 'too-few-weigh-ins' | 'too-few-logged-days' | 'no-estimate' }

/**
 * Observed TDEE = mean logged intake - slope * 7700 (energy balance: intake - expenditure =
 * 7700 * slope). The REPORT's `TDEE_est - slope * 7700` is wrong: it is independent of what was
 * eaten and inflates the target by the deficit. Needs a full 21-day window in one segment, enough
 * weigh-ins and enough logged days; sparse logging under-states intake and so TDEE.
 */
export function observedTdee(
  series: readonly TrendPoint[],
  intake: readonly IntakeDay[],
  estimatedTdee: number,
): ObservedTdee {
  if (!Number.isFinite(estimatedTdee) || estimatedTdee <= 0) return { ok: false, reason: 'no-estimate' }
  const segment = currentSegment(series)
  const last = latestPoint(segment)
  if (!last) return { ok: false, reason: 'too-short' }
  const from = addDaysKey(last.date, -(OBSERVED_WINDOW_DAYS - 1))
  const window = segment.filter((p) => p.date >= from)
  if (window.length < OBSERVED_WINDOW_DAYS) return { ok: false, reason: 'too-short' }
  if (window.filter((p) => !p.interpolated).length < MIN_WEIGHINS_IN_WINDOW) {
    return { ok: false, reason: 'too-few-weigh-ins' }
  }
  const perDay = new Map<DayKey, number>()
  for (const day of intake) {
    if (day.date >= from && day.date <= last.date && Number.isFinite(day.kcal) && day.kcal >= MIN_LOGGED_DAY_KCAL) {
      perDay.set(day.date, day.kcal)
    }
  }
  if (perDay.size < MIN_LOGGED_DAYS_IN_WINDOW) return { ok: false, reason: 'too-few-logged-days' }
  const slope = leastSquaresSlope(window)
  if (slope === null) return { ok: false, reason: 'too-short' }
  const meanKcal = [...perDay.values()].reduce((sum, kcal) => sum + kcal, 0) / perDay.size
  const rawTdee = meanKcal - slope * KCAL_PER_KG
  const tdee = Math.min(estimatedTdee * OBSERVED_TDEE_MAX_FACTOR, Math.max(estimatedTdee * OBSERVED_TDEE_MIN_FACTOR, rawTdee))
  return { ok: true, tdee, rawTdee, clamped: tdee !== rawTdee, slopeKgPerDay: slope, meanKcal, loggedDays: perDay.size }
}

/** Re-tune at most every 2 weeks (Hacker's Diet: give any change two weeks to show up). */
export function retuneDue(lastTunedOn: DayKey | null, today: DayKey): boolean {
  return lastTunedOn === null || diffDays(lastTunedOn, today) >= RETUNE_INTERVAL_DAYS
}
