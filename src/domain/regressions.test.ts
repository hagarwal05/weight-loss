// Regression tests for defects found by independent verification (wave 1).
import { describe, expect, it } from 'vitest'
import { computeAvatarParams } from './avatarParams'
import { addDaysKey } from './dayKey'
import { dailyTarget, estimateTdee, observedTdee } from './energy'
import { milestoneKgs, minGoalDisplayValue, minGoalKg, projectGoal, validateGoal } from './goal'
import { computeTrend, trendChangePerWeek } from './trend'
import { lbToKg } from './units'

const START = '2026-01-01'
const day = (n: number) => addDaysKey(START, n)
const series = (kgs: readonly (number | null)[], offset = 0) =>
  kgs.flatMap((kg, i) => (kg === null ? [] : [{ date: day(offset + i), kg }]))

describe('underweight safety flag is debounced on the safe side', () => {
  it('does not flicker when the trend hovers around BMI 18.5', () => {
    const height = 170
    const edge = 18.5 * 1.7 * 1.7
    const readings = Array.from({ length: 60 }, (_, i) => ({ date: day(i), kg: edge + (i % 2 ? 0.05 : -0.05) }))
    const flags: boolean[] = []
    const moods: number[] = []
    for (let n = 20; n <= readings.length; n++) {
      const trend = computeTrend(readings.slice(0, n))
      const out = computeAvatarParams({
        series: trend, heightCm: height, today: readings[n - 1]!.date,
        goal: { startKg: edge + 10, targetKg: Math.ceil(minGoalKg(height) * 10) / 10 },
        expressionMode: 'honest', ethnicityCutoffs: false, loggedToday: false,
      })
      flags.push(out.underweight)
      moods.push(out.m)
    }
    const flips = flags.slice(1).filter((f, i) => f !== flags[i]).length
    expect(flips).toBeLessThanOrEqual(1)
    // While the prompt shows, loss is never rewarded.
    flags.forEach((f, i) => { if (f) expect(moods[i]).toBeLessThanOrEqual(0) })
  })
})

describe('goal minimum', () => {
  it('the displayed minimum is always accepted, in kg and lb', () => {
    for (let h = 140; h <= 210; h += 0.1) {
      const kg = minGoalDisplayValue(h, 'metric')
      expect(validateGoal({ targetKg: kg, heightCm: h }).ok).toBe(true)
      const lb = minGoalDisplayValue(h, 'imperial')
      expect(validateGoal({ targetKg: lbToKg(lb), heightCm: h }).ok).toBe(true)
    }
  })

  it('the exact BMI 18.5 weight is accepted despite floating point', () => {
    for (const h of [186.5, 192.5, 160, 175.3]) expect(validateGoal({ targetKg: minGoalKg(h), heightCm: h }).ok).toBe(true)
    expect(validateGoal({ targetKg: minGoalKg(180) - 0.05, heightCm: 180 }).ok).toBe(false)
  })
})

describe('projection and mood need real readings in the current segment', () => {
  const beforeGap = Array.from({ length: 30 }, (_, i) => 100 - i * 0.05)

  it('projectGoal refuses a date from two readings after a restart', () => {
    const readings = [...series(beforeGap), { date: day(50), kg: 97 }, { date: day(63), kg: 94 }]
    expect(projectGoal(computeTrend(readings), 80, day(63)).status).toBe('not-enough-data')
  })

  it('projectGoal refuses a fortnightly weigher (1 real reading per 14-point window)', () => {
    const readings = Array.from({ length: 12 }, (_, i) => ({ date: day(i * 14), kg: 100 - i }))
    expect(projectGoal(computeTrend(readings), 80, day(11 * 14)).status).toBe('not-enough-data')
  })

  it('the 7-day rate needs at least 4 real readings', () => {
    const weekly = Array.from({ length: 8 }, (_, i) => ({ date: day(i * 7), kg: 90 - i * 0.5 }))
    expect(trendChangePerWeek(computeTrend(weekly), 7)).toBeNull()
  })

  it('after a vacation restart the avatar is calibrating again', () => {
    const readings = [...series(Array.from({ length: 40 }, () => 82)), { date: day(60), kg: 82 }, { date: day(63), kg: 83.4 }]
    const out = computeAvatarParams({
      series: computeTrend(readings), heightCm: 175, today: day(63),
      goal: { startKg: 90, targetKg: 75 }, expressionMode: 'honest', ethnicityCutoffs: false, loggedToday: false,
    })
    expect(out.calibrating).toBe(true)
    expect(out.m).toBe(0)
  })

  it('a typo after a long gap moves f by at most 3 days of steps', () => {
    const steady = series(Array.from({ length: 30 }, () => 80))
    const before = computeAvatarParams({
      series: computeTrend(steady), heightCm: 175, today: day(29), goal: null,
      expressionMode: 'honest', ethnicityCutoffs: false, loggedToday: false,
    })
    const after = computeAvatarParams({
      series: computeTrend([...steady, { date: day(59), kg: 180 }]), heightCm: 175, today: day(59), goal: null,
      expressionMode: 'honest', ethnicityCutoffs: false, loggedToday: false,
    })
    expect(after.f - before.f).toBeLessThanOrEqual(0.06 + 1e-9)
  })
})

describe('energy guards', () => {
  it('estimateTdee rejects implausible inputs', () => {
    expect(estimateTdee({ kg: Number.NaN, heightCm: 170, age: 30, sex: 'female', pal: 1.55 })).toBeNull()
    expect(estimateTdee({ kg: 80, heightCm: 0, age: 30, sex: 'female', pal: 1.55 })).toBeNull()
    expect(estimateTdee({ kg: 80, heightCm: 170, age: 30, sex: 'female', pal: Number.NaN })).toBeNull()
  })

  it('dailyTarget never returns NaN and keeps the floor', () => {
    const t = dailyTarget({ trendKg: 90, goalKg: 75, weeks: 10, tdee: Number.NaN, bmr: Number.NaN, sex: null })
    expect(t.kcal).toBe(1500)
    expect(t.warnings).toContain('no-estimate')
  })

  it('a maintainer wobbling across the goal keeps a steady target by default', () => {
    const base = { goalKg: 75, weeks: null, tdee: 2500, bmr: 1600, sex: 'male' as const }
    expect(dailyTarget({ ...base, trendKg: 75.3 }).kcal).toBe(2500)
    expect(dailyTarget({ ...base, trendKg: 74.7 }).kcal).toBe(2500)
  })

  it('observedTdee refuses a non-finite estimate', () => {
    const readings = series(Array.from({ length: 30 }, (_, i) => 90 - i * 0.05))
    const intake = readings.map((r) => ({ date: r.date, kcal: 2000 }))
    const out = observedTdee(computeTrend(readings), intake, Number.NaN)
    expect(out.ok).toBe(false)
  })
})

describe('milestones exclude the goal itself', () => {
  it.each([
    [lbToKg(151), lbToKg(141), 'imperial', 1],
    [64.4, 54.4, 'metric', 4],
    [60.2, 30.2, 'metric', 14],
  ] as const)('%f -> %f (%s) has %i milestones', (start, goal, units, count) => {
    const ms = milestoneKgs(start, goal, units)
    expect(ms).toHaveLength(count)
    for (const kg of ms) expect(Math.abs(kg - goal)).toBeGreaterThan(1e-6)
  })
})
