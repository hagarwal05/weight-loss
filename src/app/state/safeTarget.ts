/**
 * The calorie target every screen shows, with the D2 safety rules applied on top of the raw one: a
 * goal the app refuses (implied BMI < 18.5) budgets nothing, and a trend already in the low range is
 * never given a deficit. useAppState applies this once, so Home, Log and Calendar can't disagree.
 */
import type { DailyTarget, TdeeEstimate } from '@/domain'

export function safeTarget(input: {
  target: DailyTarget | null
  tdee: TdeeEstimate | null
  /** A goal exists and the app accepts it. */
  goalUsable: boolean
  underweight: boolean
  /** A loss goal the trend has already passed: the goal card shows it as paused, so the ring must not chase it either. */
  goalPaused?: boolean
}): DailyTarget | null {
  const { target, tdee, goalUsable, underweight, goalPaused = false } = input
  if (!target || !goalUsable) return null
  if (underweight && (target.appliedRateKgPerWeek > 0 || goalPaused)) {
    // Hold at maintenance: eating to lose is the one thing the low range must never be shown.
    const kcal = tdee ? Math.max(tdee.tdee, target.floor) : target.floor
    return { ...target, kcal, unclampedKcal: kcal, appliedRateKgPerWeek: 0, requiredRateKgPerWeek: 0, deficitKcal: 0, warnings: [] }
  }
  return target
}
