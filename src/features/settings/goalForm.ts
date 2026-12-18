/**
 * Goal-weight validation and the target preview, shared by onboarding and You > Goal. Wraps the
 * domain rules (validateGoal refuses BMI < 18.5, D2) with display-unit parsing and the wording.
 */
import type { DayKey, Sex } from '@/db/types'
import {
  MAX_RATE_KG_PER_WEEK,
  type DailyTarget,
  ageFromBirthYear,
  dailyTarget,
  estimateTdee,
  fromDisplayWeight,
  goalRefusalMessage,
  minGoalDisplayValue,
  validateGoal,
  weeksUntil,
} from '@/domain'
import { parseDecimal } from '@/components/NumberField'
import { unitLabel, type WeightDraft } from '@/features/weight/weighInMath'

export interface GoalCheck {
  /** Goal in kg at full precision, or null while empty/refused. */
  targetKg: number | null
  /** Why the goal can't be used, in plain words; null when empty or fine. */
  error: string | null
  /** A target date that is not in the future (reported separately so the date field can show it). */
  dateError: string | null
}

export function checkGoal(input: { goal: WeightDraft; heightCm: number; targetDate: DayKey | ''; today: DayKey }): GoalCheck {
  const { goal, heightCm, targetDate, today } = input
  const { units } = goal
  if (goal.text.trim() === '') return { targetKg: null, error: null, dateError: null }
  const value = parseDecimal(goal.text)
  const targetKg = goal.exactKg ?? (value === null ? Number.NaN : fromDisplayWeight(value, units))
  const check = validateGoal({ targetKg, heightCm, targetDate: targetDate || null, today })
  if (check.ok) return { targetKg, error: null, dateError: null }
  if (check.reason === 'date-not-in-future') return { targetKg, error: null, dateError: goalRefusalMessage(check.reason) }
  const min = check.reason === 'below-healthy-bmi' ? `${minGoalDisplayValue(heightCm, units).toFixed(1)} ${unitLabel(units)}` : undefined
  return { targetKg: null, error: goalRefusalMessage(check.reason, min), dateError: null }
}

export interface TargetPreview {
  target: DailyTarget | null
  /** The pace a deadline would need, kg/week, or null without a deadline. */
  requiredKgPerWeek: number | null
  /** The deadline needs more than 1 kg a week (works without an adult gate: it is about the date, not calories). */
  tooFast: boolean
}

/** What the goal implies. `target` needs a confirmed adult (REPORT §9.2); the pace warning does not. */
export function previewTarget(input: {
  currentKg: number
  goalKg: number
  targetDate: DayKey | ''
  today: DayKey
  adult: boolean
  heightCm: number
  sex: Sex | null
  birthYear: number | null
  pal: number
}): TargetPreview {
  const weeks = weeksUntil(input.targetDate || null, input.today)
  const requiredKgPerWeek = weeks === null ? null : (input.currentKg - input.goalKg) / weeks
  const tooFast = requiredKgPerWeek !== null && Math.abs(requiredKgPerWeek) > MAX_RATE_KG_PER_WEEK
  let target: DailyTarget | null = null
  if (input.adult) {
    const tdee = estimateTdee({
      kg: input.currentKg,
      heightCm: input.heightCm,
      age: ageFromBirthYear(input.birthYear, input.today),
      sex: input.sex,
      pal: input.pal,
    })
    if (tdee) target = dailyTarget({ trendKg: input.currentKg, goalKg: input.goalKg, weeks, tdee: tdee.tdee, bmr: tdee.bmr, sex: input.sex })
  }
  return { target, requiredKgPerWeek, tooFast }
}
