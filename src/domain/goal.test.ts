import { describe, expect, it } from 'vitest'
import {
  MAINTENANCE_BAND_KG,
  isInMaintenanceBand,
  milestoneKgs,
  milestonesReached,
  minGoalKg,
  projectGoal,
  validateGoal,
} from './goal'
import { linearSeries } from './testing'
import { computeTrend } from './trend'
import { lbToKg } from './units'

const TODAY = '2026-12-16'

describe('validateGoal (refuse goals implying BMI < 18.5)', () => {
  it('accepts the edge and refuses just under it, with the lowest allowed weight', () => {
    const minKg = minGoalKg(170)
    expect(minKg).toBeCloseTo(53.465, 3)
    expect(validateGoal({ targetKg: minKg, heightCm: 170 })).toEqual({ ok: true })
    const refused = validateGoal({ targetKg: minKg - 0.1, heightCm: 170 })
    expect(refused).toMatchObject({ ok: false, reason: 'below-healthy-bmi' })
    expect(refused.ok ? 0 : refused.minKg).toBeCloseTo(53.465, 3)
  })

  it('refuses a gain goal that is still underweight, not just loss goals', () => {
    expect(validateGoal({ targetKg: 50, heightCm: 170 })).toMatchObject({ reason: 'below-healthy-bmi' })
  })

  it.each([Number.NaN, 0, -60, Infinity, 5, 9999])('refuses an unusable weight %s', (targetKg) => {
    expect(validateGoal({ targetKg, heightCm: 170 })).toMatchObject({ ok: false, reason: 'invalid-weight' })
  })

  it.each([Number.NaN, 0, -170, 1.7])('refuses an unusable height %s instead of computing a BMI', (heightCm) => {
    expect(validateGoal({ targetKg: 70, heightCm })).toMatchObject({ ok: false, reason: 'invalid-height' })
  })

  it('requires a future target date when one is given', () => {
    expect(validateGoal({ targetKg: 70, heightCm: 170, targetDate: '2027-03-01', today: TODAY })).toEqual({ ok: true })
    expect(validateGoal({ targetKg: 70, heightCm: 170, targetDate: TODAY, today: TODAY })).toMatchObject({ reason: 'date-not-in-future' })
    expect(validateGoal({ targetKg: 70, heightCm: 170, targetDate: '2026-02-30', today: TODAY })).toMatchObject({ reason: 'date-not-in-future' })
    expect(validateGoal({ targetKg: 70, heightCm: 170, targetDate: null, today: TODAY })).toEqual({ ok: true })
  })
})

describe('projectGoal', () => {
  const line = (perDay: number, endTrend = 80, days = 14) => linearSeries({ days, endTrend, perWeekKg: perDay * 7 })

  it('projects a positive number of days for a loss (REPORT formula had the wrong sign)', () => {
    // trend 80, slope -0.05 kg/day, goal 75 -> 100 days -> 2027-03-26.
    expect(projectGoal(line(-0.05), 75, TODAY)).toMatchObject({ status: 'ok', days: 100, date: '2027-03-26' })
  })

  it('projects a gain goal the same way', () => {
    expect(projectGoal(line(0.05, 60), 65, TODAY)).toMatchObject({ status: 'ok', days: 100, date: '2027-03-26' })
  })

  it('reports the weekly rate with its sign', () => {
    const result = projectGoal(line(-0.05), 75, TODAY)
    expect(result.status === 'ok' ? result.ratePerWeekKg : 0).toBeCloseTo(-0.35, 8)
  })

  it('rounds partial days up and never says "0 days" outside the maintenance band', () => {
    expect(projectGoal(line(-0.05), 78.5, TODAY)).toMatchObject({ status: 'ok', days: 30 })
    expect(projectGoal(line(-0.7), 78, TODAY)).toMatchObject({ status: 'ok', days: 3 }) // 2.857 days
    expect(projectGoal(line(-0.5), 79, TODAY)).toEqual({ status: 'reached' }) // 1 kg away is inside the band
  })

  it('refuses a date when the trend points away from the goal', () => {
    expect(projectGoal(line(0.05), 75, TODAY)).toEqual({ status: 'wrong-direction' })
    expect(projectGoal(line(-0.05, 60), 65, TODAY)).toEqual({ status: 'wrong-direction' })
  })

  it('refuses a date for a near-flat trend (|rate| under 0.05 kg/week)', () => {
    expect(projectGoal(line(-0.007), 75, TODAY)).toEqual({ status: 'too-slow' })
    expect(projectGoal(line(-0.0072), 75, TODAY).status).toBe('ok') // 0.0504 kg/week
  })

  it('needs 14 real readings and a 14-point window', () => {
    expect(projectGoal(line(-0.05, 80, 13), 75, TODAY)).toEqual({ status: 'not-enough-data' })
    // Every other day interpolated leaves only 7 real readings in the 14-point window (< 9, REPORT §9.5).
    expect(projectGoal(linearSeries({ days: 30, endTrend: 80, perWeekKg: -0.35, interpolatedEvery: 2 }), 75, TODAY).status).toBe('not-enough-data')
    // One day in three interpolated leaves 9+ real readings in the window, which is enough.
    expect(projectGoal(linearSeries({ days: 30, endTrend: 80, perWeekKg: -0.35, interpolatedEvery: 3 }), 75, TODAY).status).toBe('ok')
    // 20 real readings overall, but only 5 since the restart: the slope window is too short.
    const restarted = computeTrend([
      ...Array.from({ length: 15 }, (_, i) => ({ date: `2026-10-${String(i + 1).padStart(2, '0')}`, kg: 90 })),
      ...Array.from({ length: 5 }, (_, i) => ({ date: `2026-12-${String(i + 8).padStart(2, '0')}`, kg: 85 - i })),
    ])
    expect(restarted.filter((p) => !p.interpolated)).toHaveLength(20)
    expect(projectGoal(restarted, 75, TODAY)).toEqual({ status: 'not-enough-data' })
    expect(projectGoal([], 75, TODAY)).toEqual({ status: 'not-enough-data' })
  })

  it('does not project from stale data or across a restart gap', () => {
    expect(projectGoal(linearSeries({ days: 14, endTrend: 80, perWeekKg: -0.35, endDate: '2026-11-01' }), 75, TODAY)).toEqual({ status: 'stale' })
    const gap = computeTrend([
      ...Array.from({ length: 14 }, (_, i) => ({ date: `2026-10-${String(i + 1).padStart(2, '0')}`, kg: 90 })),
      { date: '2026-12-10', kg: 80 },
      { date: '2026-12-11', kg: 80 },
    ])
    expect(projectGoal(gap, 75, TODAY)).toEqual({ status: 'not-enough-data' })
  })

  it('says "reached" inside the maintenance band, flat or not', () => {
    expect(projectGoal(line(-0.05, 75.9), 75, TODAY)).toEqual({ status: 'reached' })
    expect(projectGoal(line(0, 74.2), 75, TODAY)).toEqual({ status: 'reached' })
    expect(isInMaintenanceBand(76.134, 75)).toBe(true)
    expect(isInMaintenanceBand(76.135, 75)).toBe(false)
    expect(MAINTENANCE_BAND_KG).toBe(1.134)
  })

  it('refuses a date more than 5 years away', () => {
    expect(projectGoal(line(-0.0073, 130), 70, TODAY)).toEqual({ status: 'too-far' })
  })

  it('handles a goal equal to start without dividing by zero (inside the band)', () => {
    expect(projectGoal(line(-0.05, 80), 80, TODAY)).toEqual({ status: 'reached' })
  })
})

describe('milestones', () => {
  it('steps every 2 kg toward the goal, excluding the goal itself', () => {
    expect(milestoneKgs(80, 73, 'metric')).toEqual([78, 76, 74])
    expect(milestoneKgs(60, 65, 'metric')).toEqual([62, 64])
    expect(milestoneKgs(80, 80, 'metric')).toEqual([])
    expect(milestoneKgs(80, Number.NaN, 'metric')).toEqual([])
  })

  it('steps every 5 lb for imperial users', () => {
    const steps = milestoneKgs(lbToKg(200), lbToKg(180), 'imperial')
    expect(steps.map((kg) => Math.round((kg / lbToKg(1)) * 10) / 10)).toEqual([195, 190, 185])
  })

  it('counts passed milestones', () => {
    expect(milestonesReached(80, 70, 80, 'metric')).toBe(0)
    expect(milestonesReached(80, 70, 77.9, 'metric')).toBe(1)
    expect(milestonesReached(80, 70, 72, 'metric')).toBe(4)
    expect(milestonesReached(60, 70, 64.5, 'metric')).toBe(2)
  })
})
