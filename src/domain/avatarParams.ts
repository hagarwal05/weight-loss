/**
 * Avatar parameters f / m / h from the trend series (REPORT §4.2, §9.6) with the DECISIONS D2
 * safety rules. Everything reads the smoothed TREND, never a raw reading, and the whole result is
 * recomputed from the series (no stored state), so it is deterministic and survives edits/imports.
 */
import type { ExpressionMode } from '@/avatar/config'
import type { DayKey } from '@/db/types'
import { fatness, health } from './avatarScalars'
import {
  type BmiBand,
  type BmiCutoffs,
  BAND_BOUNDS,
  BAND_ORDER,
  UNDERWEIGHT_BMI,
  bandIndex,
  bmiOf,
  cutoffsFor,
} from './bmi'
import { diffDays } from './dayKey'
import { isInMaintenanceBand, validateGoal } from './goal'
import { type TrendPoint, currentSegment, latestPoint, readingCount, trendChangePerWeek } from './trend'

export const MIN_READINGS_FOR_MOOD = 7
export const MOOD_DEAD_BAND_KG_PER_WEEK = 0.1
export const MOOD_RATE_SCALE_KG_PER_WEEK = 0.5
export const NEAR_GOAL_MOOD_FLOOR = 0.6
/**
 * A maintenance goal (start within 0.1 kg of goal) has no journey to divide by; fracDone then
 * falls from 1 at the goal to 0 at this distance away, so drifting off still shows.
 */
export const MAINTENANCE_SCALE_KG = 2.5
const MAINTENANCE_START_TOLERANCE_KG = 0.1
export const BAND_HYSTERESIS_BMI = 0.2
export const BAND_HYSTERESIS_DAYS = 3
export const MAX_F_STEP_PER_DAY = 0.02
/** A long gap can't buy a big jump: a typo seeding a restarted trend moves f at most 3 days' worth. */
export const MAX_F_STEP_DAYS = 3

export interface MoodDetail {
  /** kg/week toward the goal (>0 good), null when the trend has no usable 7-day span. */
  rateTowardKgPerWeek: number | null
  progress: number
  fracDone: number
  nearGoal: boolean
  /** The formula's value after the near-goal floor and range clamp, before safety and mode. */
  raw: number
}

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value))

/** m = 0.7 * tanh(rate / 0.5) + 0.3 * (2 * fracDone - 1), with a +/-0.1 kg/wk dead-band on rate. */
export function moodScore(rateTowardKgPerWeek: number | null, fracDone: number): number {
  const rate = rateTowardKgPerWeek ?? 0
  const progress = Math.abs(rate) < MOOD_DEAD_BAND_KG_PER_WEEK ? 0 : Math.tanh(rate / MOOD_RATE_SCALE_KG_PER_WEEK)
  return 0.7 * progress + 0.3 * (2 * fracDone - 1)
}

/**
 * The §4.2 mood before D2 safety and the expression mode. Direction is toward the goal from where
 * the trend IS (sign(trend - goal), falling back to the start side), so overshooting past the band
 * doesn't keep rewarding the same direction. Inside the maintenance band m is at least 0.6; the
 * floor comes before any safety clamp.
 */
export function moodDetail(input: {
  series: readonly TrendPoint[]
  startKg: number
  goalKg: number
}): MoodDetail | null {
  const last = latestPoint(input.series)
  const { startKg, goalKg } = input
  if (!last || !Number.isFinite(startKg) || !Number.isFinite(goalKg)) return null
  const trend = last.trend
  const direction = Math.sign(trend - goalKg) || Math.sign(startKg - goalKg)
  const change = trendChangePerWeek(input.series, 7)
  const rateToward = change === null || direction === 0 ? null : -direction * change
  const span = Math.abs(startKg - goalKg)
  const journey = span >= MAINTENANCE_START_TOLERANCE_KG ? span : MAINTENANCE_SCALE_KG
  const fracDone = clamp(1 - Math.abs(trend - goalKg) / journey, 0, 1)
  const nearGoal = isInMaintenanceBand(trend, goalKg)
  const progress = rateToward === null || Math.abs(rateToward) < MOOD_DEAD_BAND_KG_PER_WEEK
    ? 0
    : Math.tanh(rateToward / MOOD_RATE_SCALE_KG_PER_WEEK)
  let raw = moodScore(rateToward, fracDone)
  if (nearGoal) raw = Math.max(raw, NEAR_GOAL_MOOD_FLOOR)
  return { rateTowardKgPerWeek: rateToward, progress, fracDone, nearGoal, raw: clamp(raw, -1, 1) }
}

/**
 * D2 safety and mode on top of the formula. Below BMI 18.5 loss is never rewarded (m <= 0, applied
 * after the near-goal floor); 'gentle' floors at neutral, 'honest' (default) leaves the frown.
 */
export function finalMood(raw: number, options: { underweight: boolean; expressionMode: ExpressionMode }): number {
  let m = Number.isFinite(raw) ? clamp(raw, -1, 1) : 0
  if (options.underweight) m = Math.min(m, 0)
  if (options.expressionMode === 'gentle') m = Math.max(m, 0)
  return m === 0 ? 0 : m
}

export interface BandState {
  index: number
  pending: { index: number; days: number; lastDate: DayKey } | null
}

export function initialBandState(bmi: number, cutoffs: BmiCutoffs = 'standard'): BandState | null {
  const index = bandIndex(bmi, cutoffs)
  return index < 0 ? null : { index, pending: null }
}

/**
 * Hysteresis on the discrete band: switch only when the trend is >= 0.2 BMI past the boundary, or
 * has stayed in the new band for 3 consecutive days. Same-date repeats don't advance the count.
 */
export function stepBand(state: BandState, bmi: number, date: DayKey, cutoffs: BmiCutoffs = 'standard'): BandState {
  const raw = bandIndex(bmi, cutoffs)
  if (raw < 0) return state
  if (raw === state.index) return state.pending ? { index: state.index, pending: null } : state
  const bounds = BAND_BOUNDS[cutoffs]
  const past = raw > state.index
    ? bmi >= bounds[state.index]! + BAND_HYSTERESIS_BMI
    : bmi <= bounds[state.index - 1]! - BAND_HYSTERESIS_BMI
  if (past) return { index: raw, pending: null }
  const pending = state.pending
  let days = 1
  if (pending && pending.index === raw) {
    const gap = diffDays(pending.lastDate, date)
    if (gap === 0) days = pending.days
    else if (gap === 1) days = pending.days + 1
  }
  if (days >= BAND_HYSTERESIS_DAYS) return { index: raw, pending: null }
  return { index: state.index, pending: { index: raw, days, lastDate: date } }
}

export const bandOfState = (state: BandState | null): BmiBand | null => (state ? (BAND_ORDER[state.index] ?? null) : null)

export interface BodyState {
  f: number
  date: DayKey
}

/**
 * The drawn fatness moves at most 0.02 per elapsed day toward the target (swallows typos), and a
 * second call on the same day changes nothing (body re-renders once per day).
 */
export function stepBodyState(prev: BodyState | null, targetF: number, today: DayKey): BodyState {
  if (!Number.isFinite(targetF)) return prev ?? { f: fatness(Number.NaN), date: today }
  if (!prev || !Number.isFinite(prev.f)) return { f: targetF, date: today }
  const days = diffDays(prev.date, today)
  if (days <= 0) return prev
  const limit = MAX_F_STEP_PER_DAY * Math.min(days, MAX_F_STEP_DAYS)
  return { f: prev.f + clamp(targetF - prev.f, -limit, limit), date: today }
}

export interface AvatarParamsInput {
  series: readonly TrendPoint[]
  heightCm: number
  today: DayKey
  goal: { startKg: number; targetKg: number } | null
  expressionMode: ExpressionMode
  ethnicityCutoffs: boolean
  /** True when a weight or meal was logged today: fires the positive reaction, independent of m. */
  loggedToday: boolean
}

export interface AvatarParams {
  /** No usable trend or height: the neutral avatar, no chip, no mood. */
  hasData: boolean
  /** Fewer than 7 readings: neutral mood and a "calibrating" label. */
  calibrating: boolean
  readings: number
  trendKg: number | null
  /** Unrounded trend BMI, null when it can't be computed. */
  bmi: number | null
  /** Band after hysteresis: drives the chip and tint. Null when there is no BMI. */
  band: BmiBand | null
  /** Drawn fatness (per-day capped) and the uncapped value it is moving toward. */
  f: number
  fTarget: number
  h: number
  m: number
  mood: MoodDetail | null
  /**
   * Trend BMI < 18.5 OR the debounced band is still underweight: show the GP / eating-disorder
   * prompt and stop rewarding loss. Sticky on the safe side, so it switches on immediately and off
   * only with the band, and never contradicts the chip on a trend hovering at 18.5.
   */
  underweight: boolean
  /** The stored goal implies BMI < 18.5 (or is unusable), so it is ignored for mood. */
  goalRefused: boolean
  /** A brief positive reaction for logging, never suppressed by mood or safety. */
  reaction: 'happy' | null
}

export function computeAvatarParams(input: AvatarParamsInput): AvatarParams {
  const cutoffs = cutoffsFor(input.ethnicityCutoffs)
  const readings = readingCount(input.series)
  const reaction = input.loggedToday ? ('happy' as const) : null
  const last = latestPoint(input.series)
  const bmi = last ? bmiOf(last.trend, input.heightCm) : Number.NaN
  if (!last || !Number.isFinite(bmi)) {
    const fNeutral = fatness(Number.NaN)
    return {
      hasData: false, calibrating: true, readings, trendKg: last?.trend ?? null, bmi: null, band: null,
      f: fNeutral, fTarget: fNeutral, h: health(Number.NaN), m: 0, mood: null,
      underweight: false, goalRefused: false, reaction,
    }
  }

  // Replay the per-day hysteresis and f cap over the whole series (cheap: one step per day).
  let band: BandState | null = null
  let body: BodyState | null = null
  for (const point of input.series) {
    const pointBmi = bmiOf(point.trend, input.heightCm)
    if (!Number.isFinite(pointBmi)) continue
    band = band ? stepBand(band, pointBmi, point.date, cutoffs) : initialBandState(pointBmi, cutoffs)
    body = stepBodyState(body, fatness(pointBmi), point.date)
  }
  body = stepBodyState(body, fatness(bmi), input.today)

  const debounced = bandOfState(band)
  const underweight = bmi < UNDERWEIGHT_BMI || debounced === 'under' || debounced === 'under-severe'
  // Counted since the last restart: after a long gap the EMA re-seeds, so old readings don't vouch for it.
  const calibrating = readingCount(currentSegment(input.series)) < MIN_READINGS_FOR_MOOD
  const goalOk = input.goal !== null && validateGoal({ targetKg: input.goal.targetKg, heightCm: input.heightCm }).ok
  const goalRefused = input.goal !== null && !goalOk
  const mood = goalOk && !calibrating && input.goal
    ? moodDetail({ series: input.series, startKg: input.goal.startKg, goalKg: input.goal.targetKg })
    : null
  const m = finalMood(mood?.raw ?? 0, { underweight, expressionMode: input.expressionMode })

  return {
    hasData: true, calibrating, readings, trendKg: last.trend, bmi, band: debounced,
    f: body.f, fTarget: fatness(bmi), h: health(bmi), m, mood,
    underweight, goalRefused, reaction,
  }
}
