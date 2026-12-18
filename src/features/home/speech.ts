/**
 * The one-line speech bubble (REPORT §8.3, §8.8): warm, short, keyed off the trend direction and the
 * logging state. Never numeric scolding: a number appears only when the trend is moving toward the
 * goal at a sensible pace (or there is no goal to judge it against); away-from-goal weeks get "totally
 * normal", and a week faster than the app's own 1 kg/week ceiling gets no praise and no number. Below
 * BMI 18.5 it never praises loss, whatever the numbers say (DECISIONS D2).
 */
import { LOGGED_REACTION_LINE, MAX_RATE_KG_PER_WEEK, MIN_READINGS_FOR_MOOD, MOOD_DEAD_BAND_KG_PER_WEEK, formatWeight } from '@/domain'
import type { UnitsPref } from '@/db/types'
import { STALE_WEIGH_IN_DAYS, deltaDirection } from './trendSummary'

export interface BubbleInput {
  /** The brief positive reaction is playing: a weigh-in or meal was just saved. */
  justLogged: boolean
  underweight: boolean
  hasWeights: boolean
  calibrating: boolean
  /** Real readings in the CURRENT trend segment (after a long gap the count starts again). */
  readings: number
  loggedToday: boolean
  /** Whole days since the last log; null when nothing was logged within the lookback window. */
  daysSinceLog: number | null
  /** Whole days since the newest weigh-in (null when there is none). */
  daysSinceWeighIn: number | null
  /** Trend within the maintenance band of a usable goal. */
  nearGoal: boolean
  /** Trend change over 7 days in kg (the domain's rate; null when there is not enough data). */
  weekDeltaKg: number | null
  /** True when the week moved toward the goal, false away, null when there is no usable goal. */
  towardGoal: boolean | null
  units: UnitsPref
}

export const WELCOME_LINE = 'Welcome! Log anything to wake me up.'
export const WELCOME_BACK_LINE = 'Welcome back! Log anything to wake me up.'
export const STALE_LINE = "Hop on the scale when you can and I'll catch up."
export const QUICK_WEEK_LINE = "That's a quick week. Slow and steady is good too."
export const HOLD_STEADY_LINE = "You're at your goal. Time to hold steady."
/** Days without a log before the bubble says "welcome back" (no guilt, just a hello). */
export const WELCOME_BACK_AFTER_DAYS = 3

export function bubbleLine(i: BubbleInput): string {
  if (i.justLogged) return LOGGED_REACTION_LINE
  if (i.underweight) {
    return i.loggedToday ? "Glad you checked in. Be kind to yourself today." : "Be kind to yourself today. I'm here when you want to check in."
  }
  if (!i.hasWeights) {
    if (i.loggedToday) return "Nice start! Add a weigh-in and I'll wake right up."
    return i.daysSinceLog !== null && i.daysSinceLog >= WELCOME_BACK_AFTER_DAYS ? WELCOME_BACK_LINE : WELCOME_LINE
  }
  // null = nothing logged within the lookback window: also a long absence.
  if (!i.loggedToday && (i.daysSinceLog === null || i.daysSinceLog >= WELCOME_BACK_AFTER_DAYS)) return WELCOME_BACK_LINE
  if (i.calibrating) {
    const left = Math.max(1, MIN_READINGS_FOR_MOOD - i.readings)
    return `${left} more weigh-in${left === 1 ? '' : 's'} and I'll start reacting.`
  }
  // The trend only moves with weigh-ins: meals logged today don't make "this week" current.
  if (i.daysSinceWeighIn !== null && i.daysSinceWeighIn > STALE_WEIGH_IN_DAYS) return STALE_LINE
  if (i.nearGoal) return i.weekDeltaKg !== null && Math.abs(i.weekDeltaKg) > MAX_RATE_KG_PER_WEEK ? HOLD_STEADY_LINE : 'Right around your goal. Lovely work.'
  if (i.weekDeltaKg !== null) {
    const direction = deltaDirection(i.weekDeltaKg, i.units)
    // Same dead-band as the avatar's mood: a drift smaller than that is not a direction.
    if (direction === 'steady' || Math.abs(i.weekDeltaKg) < MOOD_DEAD_BAND_KG_PER_WEEK) return 'Holding steady this week. Steady counts.'
    if (Math.abs(i.weekDeltaKg) > MAX_RATE_KG_PER_WEEK && (direction === 'down' || i.towardGoal === true)) return QUICK_WEEK_LINE
    const word = direction === 'down' ? 'down' : 'up'
    const amount = formatWeight(Math.abs(i.weekDeltaKg), i.units)
    if (i.towardGoal === true) return `Nice! Trend's ${word} ${amount} this week.`
    if (i.towardGoal === false) return `Trend's ${word} a bit. Totally normal.`
    return direction === 'down' ? `Trend's down ${amount} this week.` : "Trend's up a bit. Totally normal."
  }
  return i.loggedToday ? 'Nice work showing up today.' : 'Good to see you. Log anything to keep me going.'
}
