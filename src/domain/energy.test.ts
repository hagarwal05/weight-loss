import { describe, expect, it } from 'vitest'
import { addDaysKey, dayKeysBetween } from './dayKey'
import {
  KCAL_PER_KG,
  calorieFloor,
  dailyTarget,
  estimateTdee,
  mifflinBmr,
  observedTdee,
  retuneDue,
  weeksUntil,
} from './energy'
import { linearSeries } from './testing'

describe('Mifflin-St Jeor', () => {
  it('matches the published equation', () => {
    expect(mifflinBmr({ kg: 80, heightCm: 180, age: 35, sex: 'male' })).toBe(1755)
    expect(mifflinBmr({ kg: 65, heightCm: 165, age: 30, sex: 'female' })).toBe(1370.25)
  })

  it('uses the midpoint constant when sex is unspecified', () => {
    const base = { kg: 70, heightCm: 170, age: 40 }
    const male = mifflinBmr({ ...base, sex: 'male' })
    const female = mifflinBmr({ ...base, sex: 'female' })
    expect(mifflinBmr({ ...base, sex: null })).toBe((male + female) / 2)
  })

  it('multiplies by PAL and flags an assumed age', () => {
    const known = estimateTdee({ kg: 80, heightCm: 180, age: 35, sex: 'male', pal: 1.55 })
    expect(known).toEqual({ bmr: 1755, tdee: 1755 * 1.55, assumedAge: false })
    const assumed = estimateTdee({ kg: 80, heightCm: 180, age: null, sex: 'male', pal: 1.55 })
    expect(assumed?.assumedAge).toBe(true)
    expect(assumed?.bmr).toBe(mifflinBmr({ kg: 80, heightCm: 180, age: 40, sex: 'male' }))
  })

  it('falls as weight falls, so the estimate must be re-run on the trend weight', () => {
    const heavy = estimateTdee({ kg: 90, heightCm: 175, age: 40, sex: 'female', pal: 1.55 })!.tdee
    const lighter = estimateTdee({ kg: 80, heightCm: 175, age: 40, sex: 'female', pal: 1.55 })!.tdee
    expect(heavy - lighter).toBeCloseTo(10 * 10 * 1.55, 8)
  })
})

describe('dailyTarget', () => {
  it('floors a 1 kg/week female plan at 1,200 and warns it is below BMR', () => {
    // 65 -> 55 kg in 10 weeks is exactly 1 kg/week: deficit 1100.
    const result = dailyTarget({ trendKg: 65, goalKg: 55, weeks: 10, tdee: 2123.89, bmr: 1370.25, sex: 'female' })
    expect(result.deficitKcal).toBe(1100)
    expect(result.unclampedKcal).toBeCloseTo(1023.89, 2)
    expect(result.kcal).toBe(1200)
    expect(result.warnings).toEqual(['floor-applied', 'below-bmr'])
  })

  it('subtracts the deficit when above the floor (0.25 kg/week = 275 kcal)', () => {
    const result = dailyTarget({ trendKg: 80, goalKg: 75, weeks: 20, tdee: 1755 * 1.55, bmr: 1755, sex: 'male' })
    expect(result.kcal).toBeCloseTo(2445.25, 8)
    expect(result.appliedRateKgPerWeek).toBeCloseTo(0.25, 10)
    expect(result.warnings).toEqual([])
  })

  it('caps the rate at 1 kg/week and warns; unspecified sex gets the higher 1,500 floor', () => {
    const result = dailyTarget({ trendKg: 100, goalKg: 80, weeks: 10, tdee: 2500, bmr: 1800, sex: null })
    expect(result.requiredRateKgPerWeek).toBe(2)
    expect(result.appliedRateKgPerWeek).toBe(1)
    expect(result.deficitKcal).toBe((1 * KCAL_PER_KG) / 7)
    expect(result.kcal).toBe(1500)
    expect(result.warnings).toEqual(['rate-capped', 'floor-applied', 'below-bmr']) // BMR 1800 > 1500
  })

  it('applies the sex floors', () => {
    expect(calorieFloor('female')).toBe(1200)
    expect(calorieFloor('male')).toBe(1500)
    expect(calorieFloor(null)).toBe(1500)
  })

  it('never goes below 1,000 even if the floor table is bypassed by a tiny TDEE', () => {
    expect(dailyTarget({ trendKg: 70, goalKg: 60, weeks: 10, tdee: 900, bmr: 800, sex: 'female' }).kcal).toBe(1200)
  })

  it('uses a 0.5 kg/week pace when there is no deadline', () => {
    const result = dailyTarget({ trendKg: 80, goalKg: 70, weeks: null, tdee: 2600, bmr: 1700, sex: 'male' })
    expect(result.appliedRateKgPerWeek).toBe(0.5)
    expect(result.kcal).toBeCloseTo(2600 - 550, 8)
  })

  it('treats a past or zero deadline like no deadline instead of dividing by zero', () => {
    for (const weeks of [0, -3, Number.NaN]) {
      const result = dailyTarget({ trendKg: 80, goalKg: 70, weeks, tdee: 2600, bmr: 1700, sex: 'male' })
      expect(result.appliedRateKgPerWeek).toBe(0.5)
      expect(Number.isFinite(result.kcal)).toBe(true)
    }
  })

  it('eats at maintenance inside the maintenance band and for a gain goal adds calories', () => {
    const maintain = dailyTarget({ trendKg: 75.5, goalKg: 75, weeks: 8, tdee: 2200, bmr: 1500, sex: 'male', maintenanceBandKg: 1.134 })
    expect(maintain.kcal).toBe(2200)
    expect(maintain.appliedRateKgPerWeek).toBe(0)
    const gain = dailyTarget({ trendKg: 55, goalKg: 59, weeks: 8, tdee: 2000, bmr: 1300, sex: 'female' })
    expect(gain.appliedRateKgPerWeek).toBe(-0.5)
    expect(gain.kcal).toBeCloseTo(2000 + 550, 8)
  })

  it('computes weeks to a deadline and returns null for today, the past or none', () => {
    expect(weeksUntil('2027-01-13', '2026-12-16')).toBe(4)
    expect(weeksUntil('2026-12-16', '2026-12-16')).toBeNull()
    expect(weeksUntil('2026-12-01', '2026-12-16')).toBeNull()
    expect(weeksUntil(null, '2026-12-16')).toBeNull()
  })
})

describe('observedTdee (energy balance, not the REPORT formula)', () => {
  const end = '2026-12-16'
  const loggedDays = (count: number, kcal: number) =>
    dayKeysBetween(addDaysKey(end, -(count - 1)), end).map((date) => ({ date, kcal }))

  // Regression: REPORT §9.3 wrote TDEE_est - slope * 7700, which returns 2900 here, not 2400.
  it('eating 1900 and losing exactly as predicted from a 2400 estimate observes ~2400', () => {
    const slopePerDay = -(2400 - 1900) / KCAL_PER_KG
    const series = linearSeries({ days: 28, endTrend: 80, perWeekKg: slopePerDay * 7 })
    const result = observedTdee(series, loggedDays(21, 1900), 2400)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.rawTdee).toBeCloseTo(2400, 6)
    expect(result.tdee).toBeCloseTo(2400, 6)
    expect(result.clamped).toBe(false)
    expect(result.slopeKgPerDay).toBeCloseTo(slopePerDay, 10)
    expect(result.meanKcal).toBe(1900)
    const reportFormula = 2400 - slopePerDay * KCAL_PER_KG
    expect(reportFormula).toBeCloseTo(2900, 6) // the wrong answer the spec would have produced
  })

  it('a flat trend while eating 2200 observes 2200', () => {
    const result = observedTdee(linearSeries({ days: 28, endTrend: 80, perWeekKg: 0 }), loggedDays(21, 2200), 2400)
    expect(result.ok && result.tdee).toBeCloseTo(2200, 8)
  })

  it('needs a full 21-day window', () => {
    expect(observedTdee(linearSeries({ days: 20, endTrend: 80, perWeekKg: 0 }), loggedDays(20, 2200), 2400)).toEqual({ ok: false, reason: 'too-short' })
    expect(observedTdee([], [], 2400)).toEqual({ ok: false, reason: 'too-short' })
  })

  it('needs enough real weigh-ins and enough logged days', () => {
    const sparseWeighIns = linearSeries({ days: 28, endTrend: 80, perWeekKg: 0, interpolatedEvery: 2 }).map((p, i) => ({ ...p, interpolated: i % 4 !== 0 }))
    expect(observedTdee(sparseWeighIns, loggedDays(21, 2200), 2400)).toEqual({ ok: false, reason: 'too-few-weigh-ins' })
    const series = linearSeries({ days: 28, endTrend: 80, perWeekKg: 0 })
    expect(observedTdee(series, loggedDays(15, 2200), 2400)).toEqual({ ok: false, reason: 'too-few-logged-days' })
    expect(observedTdee(series, loggedDays(16, 2200), 2400).ok).toBe(true)
  })

  it('ignores near-empty days (a forgotten log is not a 100 kcal day) and non-finite entries', () => {
    const series = linearSeries({ days: 28, endTrend: 80, perWeekKg: 0 })
    const intake = [...loggedDays(21, 2200).slice(0, 10), ...loggedDays(21, 300).slice(10), { date: end, kcal: Number.NaN }]
    expect(observedTdee(series, intake, 2400)).toEqual({ ok: false, reason: 'too-few-logged-days' })
  })

  it('clamps an implausible observation to 75-135 % of the estimate', () => {
    const lowIntake = observedTdee(linearSeries({ days: 28, endTrend: 80, perWeekKg: 0 }), loggedDays(21, 900), 2400)
    expect(lowIntake.ok && lowIntake.tdee).toBe(1800)
    expect(lowIntake.ok && lowIntake.clamped).toBe(true)
    const highIntake = observedTdee(linearSeries({ days: 28, endTrend: 80, perWeekKg: 0 }), loggedDays(21, 4500), 2400)
    expect(highIntake.ok && highIntake.tdee).toBeCloseTo(3240, 8)
  })

  it('does not window across a restart gap', () => {
    const series = linearSeries({ days: 28, endTrend: 80, perWeekKg: 0 }).map((p, i) => ({ ...p, restart: i === 15 }))
    expect(observedTdee(series, loggedDays(21, 2200), 2400)).toEqual({ ok: false, reason: 'too-short' })
  })

  it('re-tunes at most every 14 days', () => {
    expect(retuneDue(null, '2026-12-16')).toBe(true)
    expect(retuneDue('2026-12-03', '2026-12-16')).toBe(false)
    expect(retuneDue('2026-12-02', '2026-12-16')).toBe(true)
  })
})
