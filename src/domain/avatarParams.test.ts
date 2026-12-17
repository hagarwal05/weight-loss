import { describe, expect, it } from 'vitest'
import {
  type AvatarParamsInput,
  MAX_F_STEP_PER_DAY,
  computeAvatarParams,
  finalMood,
  initialBandState,
  moodDetail,
  moodScore,
  stepBand,
  stepBodyState,
} from './avatarParams'
import { fatness } from './avatarScalars'
import { bmiOf } from './bmi'
import { addDaysKey } from './dayKey'
import { linearSeries } from './testing'

const TODAY = '2026-12-16'
const HEIGHT = 170
const kgForBmi = (bmi: number): number => bmi * (HEIGHT / 100) ** 2

function input(overrides: Partial<AvatarParamsInput> & Pick<AvatarParamsInput, 'series'>): AvatarParamsInput {
  return {
    heightCm: HEIGHT,
    today: TODAY,
    goal: { startKg: 80, targetKg: 70 },
    expressionMode: 'honest',
    ethnicityCutoffs: false,
    loggedToday: false,
    ...overrides,
  }
}

describe('mood formula (REPORT §4.2 worked examples)', () => {
  // start 80, goal 70, trend 77.5 today: fracDone = 0.25.
  const early = (perWeekKg: number) => linearSeries({ days: 21, endTrend: 77.5, perWeekKg })

  it('losing 0.6 kg/week early in the journey is about +0.43', () => {
    const detail = moodDetail({ series: early(-0.6), startKg: 80, goalKg: 70 })!
    expect(detail.rateTowardKgPerWeek).toBeCloseTo(0.6, 10)
    expect(detail.fracDone).toBeCloseTo(0.25, 10)
    expect(detail.raw).toBeCloseTo(0.4336, 4)
  })

  it('flat early in the journey is -0.15', () => {
    expect(moodDetail({ series: early(0), startKg: 80, goalKg: 70 })!.raw).toBeCloseTo(-0.15, 10)
  })

  it('gaining 0.5 kg/week is about -0.68', () => {
    expect(moodDetail({ series: early(0.5), startKg: 80, goalKg: 70 })!.raw).toBeCloseTo(-0.6831, 4)
  })

  it('within 1.134 kg of the goal and drifting reads +0.6', () => {
    const drifting = linearSeries({ days: 21, endTrend: 70.9, perWeekKg: 0.4 })
    const detail = moodDetail({ series: drifting, startKg: 80, goalKg: 70 })!
    expect(detail.nearGoal).toBe(true)
    expect(detail.raw).toBe(0.6)
  })

  it('honours the dead-band: |rate| under 0.1 kg/week adds no progress', () => {
    expect(moodScore(0.099, 0.5)).toBe(0)
    expect(moodScore(-0.099, 0.5)).toBe(0)
    expect(moodScore(0.1, 0.5)).toBeCloseTo(0.7 * Math.tanh(0.2), 10)
    expect(moodScore(null, 1)).toBeCloseTo(0.3, 10)
  })

  it('works for a gain goal (direction flips with the goal side)', () => {
    const gaining = linearSeries({ days: 21, endTrend: 62.5, perWeekKg: 0.6 })
    expect(moodDetail({ series: gaining, startKg: 60, goalKg: 70 })!.raw).toBeGreaterThan(0.4)
    const losing = linearSeries({ days: 21, endTrend: 62.5, perWeekKg: -0.6 })
    expect(moodDetail({ series: losing, startKg: 60, goalKg: 70 })!.raw).toBeLessThan(0)
  })

  // Regression: with start == goal and trend == goal, fracDone was 1 - 0/0 = NaN and
  // Math.max(NaN, 0.6) stayed NaN, which broke the mouth path and expression thresholds.
  it('never returns NaN for a maintenance goal (start == goal)', () => {
    const exact = moodDetail({ series: linearSeries({ days: 21, endTrend: 70, perWeekKg: 0 }), startKg: 70, goalKg: 70 })!
    expect(Number.isNaN(exact.raw)).toBe(false)
    expect(Number.isNaN(exact.fracDone)).toBe(false)
    expect(exact.fracDone).toBe(1)
    expect(exact.raw).toBe(0.6)
    const near = moodDetail({ series: linearSeries({ days: 21, endTrend: 70.4, perWeekKg: 0 }), startKg: 70, goalKg: 70 })!
    expect(near.raw).toBe(0.6)
  })

  it('a maintenance user who drifts 2 kg off and keeps drifting reads negative, and returning reads positive', () => {
    const away = moodDetail({ series: linearSeries({ days: 21, endTrend: 72, perWeekKg: 0.3 }), startKg: 70, goalKg: 70 })!
    expect(away.raw).toBeLessThan(-0.3)
    const back = moodDetail({ series: linearSeries({ days: 21, endTrend: 72, perWeekKg: -0.6 }), startKg: 70, goalKg: 70 })!
    expect(back.raw).toBeGreaterThan(away.raw)
    expect(back.rateTowardKgPerWeek).toBeCloseTo(0.6, 10)
  })

  it('overshooting a loss goal then losing more reads as moving away', () => {
    const overshoot = moodDetail({ series: linearSeries({ days: 21, endTrend: 67, perWeekKg: -0.5 }), startKg: 80, goalKg: 70 })!
    expect(overshoot.rateTowardKgPerWeek).toBeCloseTo(-0.5, 10)
  })

  it('stays within [-1, 1] and finite for extreme inputs', () => {
    for (const perWeekKg of [-5, 0, 5]) {
      for (const [start, goal, trend] of [[200, 60, 190], [60, 200, 61], [70, 70, 90], [70, 70, 70]] as const) {
        const detail = moodDetail({ series: linearSeries({ days: 10, endTrend: trend, perWeekKg }), startKg: start, goalKg: goal })!
        expect(Number.isFinite(detail.raw)).toBe(true)
        expect(detail.raw).toBeGreaterThanOrEqual(-1)
        expect(detail.raw).toBeLessThanOrEqual(1)
      }
    }
  })

  it('returns null without data', () => {
    expect(moodDetail({ series: [], startKg: 80, goalKg: 70 })).toBeNull()
    expect(moodDetail({ series: early(0), startKg: Number.NaN, goalKg: 70 })).toBeNull()
  })
})

describe('finalMood (D2 safety and expression mode)', () => {
  it('honest mode leaves a full frown; gentle floors at neutral', () => {
    expect(finalMood(-0.68, { underweight: false, expressionMode: 'honest' })).toBeCloseTo(-0.68, 10)
    expect(finalMood(-0.68, { underweight: false, expressionMode: 'gentle' })).toBe(0)
    expect(finalMood(0.5, { underweight: false, expressionMode: 'gentle' })).toBe(0.5)
  })

  it('below BMI 18.5 never rewards: m <= 0 in both modes', () => {
    expect(finalMood(0.9, { underweight: true, expressionMode: 'honest' })).toBe(0)
    expect(finalMood(0.9, { underweight: true, expressionMode: 'gentle' })).toBe(0)
    expect(finalMood(-0.4, { underweight: true, expressionMode: 'honest' })).toBe(-0.4)
  })

  it('maps NaN/Infinity to neutral and clamps to [-1, 1], never -0', () => {
    expect(finalMood(Number.NaN, { underweight: false, expressionMode: 'honest' })).toBe(0)
    expect(finalMood(7, { underweight: false, expressionMode: 'honest' })).toBe(1)
    expect(finalMood(-7, { underweight: false, expressionMode: 'honest' })).toBe(-1)
    expect(Object.is(finalMood(-0, { underweight: false, expressionMode: 'honest' }), 0)).toBe(true)
  })
})

describe('computeAvatarParams', () => {
  it('reads mood from the trend, not the raw scale: a 3 kg raw spike barely moves it', () => {
    const steady = linearSeries({ days: 28, endTrend: 77.5, perWeekKg: -0.6 })
    const spiked = steady.map((p, i, all) => (i === all.length - 1 ? { ...p, kg: p.kg + 3 } : p))
    const a = computeAvatarParams(input({ series: steady }))
    const b = computeAvatarParams(input({ series: spiked }))
    expect(b.m).toBeCloseTo(a.m, 10) // trend is what feeds m; the raw `kg` field is ignored
    expect(a.m).toBeCloseTo(0.4336, 3)
  })

  it('is calibrating with fewer than 7 readings: neutral mood, label flag, no frown', () => {
    const result = computeAvatarParams(input({ series: linearSeries({ days: 6, endTrend: 82, perWeekKg: 2 }) }))
    expect(result.calibrating).toBe(true)
    expect(result.m).toBe(0)
    expect(result.mood).toBeNull()
    expect(result.hasData).toBe(true)
    const seventh = computeAvatarParams(input({ series: linearSeries({ days: 7, endTrend: 77.5, perWeekKg: -0.6 }) }))
    expect(seventh.calibrating).toBe(false)
    expect(seventh.m).toBeGreaterThan(0.4)
  })

  it('counts only real readings toward calibration', () => {
    const interpolated = linearSeries({ days: 14, endTrend: 77.5, perWeekKg: -0.6, interpolatedEvery: 2 })
    expect(interpolated.filter((p) => !p.interpolated).length).toBe(7)
    expect(computeAvatarParams(input({ series: interpolated })).calibrating).toBe(false)
    expect(computeAvatarParams(input({ series: interpolated.slice(0, 11) })).calibrating).toBe(true)
  })

  it('has no mood without a goal', () => {
    const result = computeAvatarParams(input({ series: linearSeries({ days: 21, endTrend: 77.5, perWeekKg: -0.6 }), goal: null }))
    expect(result.m).toBe(0)
    expect(result.mood).toBeNull()
    expect(result.goalRefused).toBe(false)
  })

  describe('underweight safety (D2)', () => {
    // Regression: the near-goal floor max(m, 0.6) must come BEFORE the underweight clamp.
    it('goal at BMI 18.5, trend BMI 18.34, still losing 0.3/wk: floor lifts m to 0.6, the clamp returns it to 0', () => {
      const goalKg = kgForBmi(18.5)
      const trend = kgForBmi(18.34)
      const series = linearSeries({ days: 28, endTrend: trend, perWeekKg: -0.3 })
      const result = computeAvatarParams(input({ series, goal: { startKg: 70, targetKg: goalKg } }))
      expect(result.mood!.nearGoal).toBe(true)
      expect(result.mood!.raw).toBe(0.6)
      expect(result.underweight).toBe(true)
      expect(result.m).toBe(0)
    })

    it('honest mode does not floor an underweight, still-losing user at 0', () => {
      const trend = kgForBmi(17.5)
      const series = linearSeries({ days: 28, endTrend: trend, perWeekKg: -0.6 })
      const result = computeAvatarParams(input({ series, goal: { startKg: 70, targetKg: kgForBmi(20) } }))
      expect(result.underweight).toBe(true)
      expect(result.m).toBeLessThan(-0.3)
    })

    it('an underweight user gaining toward a healthy goal is not cheered either (m <= 0), but is not frowned at', () => {
      const series = linearSeries({ days: 28, endTrend: kgForBmi(17.5), perWeekKg: 0.4 })
      const result = computeAvatarParams(input({ series, goal: { startKg: kgForBmi(17), targetKg: kgForBmi(21) } }))
      expect(result.mood!.raw).toBeGreaterThan(0)
      expect(result.m).toBe(0)
    })

    it('raises the flag at the exact boundary: BMI 18.5 is healthy, just under is not', () => {
      const atEdge = computeAvatarParams(input({ series: linearSeries({ days: 10, endTrend: kgForBmi(18.5), perWeekKg: 0 }) }))
      expect(bmiOf(kgForBmi(18.5), HEIGHT)).toBeCloseTo(18.5, 10)
      expect(atEdge.underweight).toBe(false)
      const under = computeAvatarParams(input({ series: linearSeries({ days: 10, endTrend: kgForBmi(18.49), perWeekKg: 0 }) }))
      expect(under.underweight).toBe(true)
    })

    it('flags underweight even while calibrating, since the GP prompt depends only on BMI', () => {
      expect(computeAvatarParams(input({ series: linearSeries({ days: 3, endTrend: kgForBmi(17), perWeekKg: 0 }) })).underweight).toBe(true)
    })

    it('ignores a stored goal that implies BMI < 18.5 and says so, instead of rewarding it', () => {
      const series = linearSeries({ days: 28, endTrend: 62, perWeekKg: -0.6 })
      const result = computeAvatarParams(input({ series, goal: { startKg: 70, targetKg: kgForBmi(17.5) } }))
      expect(result.goalRefused).toBe(true)
      expect(result.mood).toBeNull()
      expect(result.m).toBe(0)
    })
  })

  describe('logging reaction', () => {
    it('is independent of mood: happy on a day with a full frown, and also when underweight', () => {
      const gaining = linearSeries({ days: 28, endTrend: 77.5, perWeekKg: 0.5 })
      const logged = computeAvatarParams(input({ series: gaining, loggedToday: true }))
      expect(logged.m).toBeLessThan(-0.6) // D2 honest: m is NOT forced non-negative
      expect(logged.reaction).toBe('happy')
      expect(computeAvatarParams(input({ series: gaining })).reaction).toBeNull()
      const under = computeAvatarParams(input({ series: linearSeries({ days: 10, endTrend: kgForBmi(17), perWeekKg: -0.5 }), loggedToday: true }))
      expect(under.reaction).toBe('happy')
    })

    it('fires even with no usable data', () => {
      expect(computeAvatarParams(input({ series: [], loggedToday: true })).reaction).toBe('happy')
    })
  })

  describe('invalid data never becomes the heaviest avatar', () => {
    it.each([0, Number.NaN, -170, 1.7])('height %s gives the neutral, no-data avatar', (heightCm) => {
      const result = computeAvatarParams(input({ series: linearSeries({ days: 20, endTrend: 90, perWeekKg: 0 }), heightCm }))
      expect(result.hasData).toBe(false)
      expect(result.bmi).toBeNull()
      expect(result.band).toBeNull()
      expect(result.f).toBeCloseTo(fatness(22), 10)
      expect(result.h).toBe(0)
      expect(result.m).toBe(0)
      expect(result.underweight).toBe(false)
    })

    it('an empty series is neutral and calibrating', () => {
      const result = computeAvatarParams(input({ series: [] }))
      expect(result).toMatchObject({ hasData: false, calibrating: true, readings: 0, trendKg: null, m: 0 })
    })
  })

  it('uses the 23 / 27.5 cut-offs for the band when the profile asks', () => {
    const series = linearSeries({ days: 10, endTrend: kgForBmi(24), perWeekKg: 0 })
    expect(computeAvatarParams(input({ series })).band).toBe('healthy')
    expect(computeAvatarParams(input({ series, ethnicityCutoffs: true })).band).toBe('over')
  })

  it('exposes the unrounded BMI, f, h for the trend weight', () => {
    const result = computeAvatarParams(input({ series: linearSeries({ days: 10, endTrend: kgForBmi(30), perWeekKg: 0 }) }))
    expect(result.bmi).toBeCloseTo(30, 10)
    expect(result.fTarget).toBeCloseTo(0.65, 10)
    expect(result.h).toBeCloseTo(0.35, 10)
    expect(result.band).toBe('obese1')
  })

  it('caps the drawn body change at 0.02 per day over a long ramp, and the target is the uncapped f', () => {
    // BMI 22 -> 30 over 10 days is f 0.35 -> 0.65; the drawn f can move at most 0.02 per day.
    const ramp = Array.from({ length: 10 }, (_, i) => {
      const trend = kgForBmi(22 + (8 * i) / 9)
      return { date: addDaysKey('2026-12-07', i), kg: trend, trend, interpolated: false, restart: i === 0 }
    })
    const result = computeAvatarParams(input({ series: ramp }))
    expect(result.fTarget).toBeCloseTo(0.65, 8)
    expect(result.f).toBeLessThanOrEqual(fatness(22) + 9 * MAX_F_STEP_PER_DAY + 1e-9)
    expect(result.f).toBeLessThan(result.fTarget)
    expect(result.f).toBeGreaterThan(fatness(22))
  })

  it('five years of daily data computes quickly', () => {
    const series = linearSeries({ days: 1826, endTrend: 80, perWeekKg: -0.05 })
    const start = performance.now()
    const result = computeAvatarParams(input({ series }))
    expect(performance.now() - start).toBeLessThan(500)
    expect(Number.isFinite(result.f)).toBe(true)
    expect(result.readings).toBe(1826)
  })
})

describe('band hysteresis (0.2 BMI or 3 consecutive days)', () => {
  const start = '2026-03-01'
  const run = (values: number[]) => {
    let state = initialBandState(values[0]!)!
    const bands: number[] = [state.index]
    values.slice(1).forEach((bmi, i) => {
      state = stepBand(state, bmi, addDaysKey(start, i + 1))
      bands.push(state.index)
    })
    return bands
  }

  it('does not flicker when the trend oscillates around a boundary', () => {
    const wobble = [24.9, 25.1, 24.9, 25.1, 24.9, 25.1, 24.9, 25.1]
    expect(new Set(run(wobble)).size).toBe(1)
  })

  it('switches after 3 consecutive days across the edge', () => {
    // healthy (2) -> over (3): day 1 and 2 pending, day 3 switches.
    expect(run([24.9, 25.05, 25.05, 25.05])).toEqual([2, 2, 2, 3])
  })

  it('resets the count when the trend steps back, even for one day', () => {
    expect(run([24.9, 25.05, 25.05, 24.9, 25.05, 25.05, 24.9])).toEqual([2, 2, 2, 2, 2, 2, 2])
  })

  it('switches at once when 0.2 BMI past the boundary', () => {
    expect(run([24.9, 25.2])).toEqual([2, 3])
    expect(run([24.9, 25.19])).toEqual([2, 2])
  })

  it('applies the same margin going down (0.2 below the lower edge)', () => {
    const bands = run([25.5, 24.8])
    expect(bands).toEqual([3, 2]) // 25 - 0.2 = 24.8 exactly
    expect(run([25.5, 24.81])).toEqual([3, 3])
  })

  it('lets a jump across two bands go straight through once clear of the margin', () => {
    expect(run([24, 31])).toEqual([2, 4])
  })

  it('ignores non-finite BMI without losing state', () => {
    const state = initialBandState(24)!
    expect(stepBand(state, Number.NaN, '2026-03-02')).toBe(state)
    expect(initialBandState(Number.NaN)).toBeNull()
  })

  it('does not count the same date twice, and a skipped day restarts the count', () => {
    let state = initialBandState(24.9)!
    state = stepBand(state, 25.05, '2026-03-02')
    state = stepBand(state, 25.05, '2026-03-02')
    state = stepBand(state, 25.05, '2026-03-02')
    expect(state.index).toBe(2)
    state = stepBand(state, 25.05, '2026-03-04') // gap of two days
    expect(state.pending?.days).toBe(1)
  })

  it('uses the shifted edges with the 23 / 27.5 cut-offs', () => {
    const state = initialBandState(22.9, 'asian')!
    expect(stepBand(state, 23.2, '2026-03-02', 'asian').index).toBe(3)
    expect(stepBand(state, 23.1, '2026-03-02', 'asian').index).toBe(2)
  })
})

describe('stepBodyState (|df| <= 0.02 per day)', () => {
  it('moves 0.5 toward 0.65 by 0.02 per day over 5 days', () => {
    let state = { f: 0.5, date: '2026-12-01' }
    const seen: number[] = []
    for (let day = 2; day <= 6; day++) {
      state = stepBodyState(state, 0.65, addDaysKey('2026-12-01', day - 1))
      seen.push(state.f)
    }
    seen.forEach((f, i) => expect(f).toBeCloseTo([0.52, 0.54, 0.56, 0.58, 0.6][i]!, 10))
  })

  it('moves down at the same rate and never overshoots the target', () => {
    expect(stepBodyState({ f: 0.5, date: '2026-12-01' }, 0.49, '2026-12-02').f).toBeCloseTo(0.49, 10)
    expect(stepBodyState({ f: 0.5, date: '2026-12-01' }, 0.3, '2026-12-02').f).toBeCloseTo(0.48, 10)
  })

  it('allows 0.02 per elapsed day after a gap and nothing on the same day (once-a-day re-render)', () => {
    expect(stepBodyState({ f: 0.5, date: '2026-12-01' }, 0.9, '2026-12-04').f).toBeCloseTo(0.56, 10)
    const prev = { f: 0.5, date: '2026-12-01' }
    expect(stepBodyState(prev, 0.9, '2026-12-01')).toBe(prev)
    expect(stepBodyState(prev, 0.9, '2026-11-30')).toBe(prev)
  })

  it('starts at the target when there is no previous state and ignores a NaN target', () => {
    expect(stepBodyState(null, 0.7, '2026-12-01')).toEqual({ f: 0.7, date: '2026-12-01' })
    const prev = { f: 0.5, date: '2026-12-01' }
    expect(stepBodyState(prev, Number.NaN, '2026-12-02')).toBe(prev)
    expect(stepBodyState({ f: Number.NaN, date: '2026-12-01' }, 0.6, '2026-12-02').f).toBe(0.6)
  })
})
