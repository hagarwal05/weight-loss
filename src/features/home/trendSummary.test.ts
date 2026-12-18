import { describe, expect, it } from 'vitest'
import { computeTrend, trendChangePerWeek, type Reading } from '@/domain'
import { deltaDirection, sparkPoints, sparkSummary, weekDelta } from './trendSummary'

const day = (n: number): string => `2026-12-${String(n).padStart(2, '0')}`
const daily = (kgs: number[], startDay = 1): Reading[] => kgs.map((kg, i) => ({ date: day(startDay + i), kg }))

describe('weekDelta', () => {
  it('is null until the domain itself would give a weekly rate (too few readings or too short a span)', () => {
    expect(weekDelta(computeTrend(daily([80, 79.8, 79.9])))).toBeNull()
    expect(weekDelta(computeTrend(daily([80, 79.9])))).toBeNull()
    expect(trendChangePerWeek(computeTrend(daily([80, 80, 79.8, 79.9, 79.7])), 7)).not.toBeNull()
  })

  it('is exactly the domain rate the avatar reads, so card, bubble and face cannot disagree', () => {
    for (const kgs of [[84, 84, 83.5, 83.6, 83, 83.1, 82.5, 82.4], [80, 80.4, 80.2, 80.9, 81, 80.8], Array.from({ length: 20 }, (_, i) => 90 - i * 0.2)]) {
      const series = computeTrend(daily(kgs))
      expect(weekDelta(series)?.deltaKg ?? null).toBe(trendChangePerWeek(series, 7))
    }
  })

  it('reports how long a span it really measured, and the day it is as of', () => {
    const short = weekDelta(computeTrend(daily([80, 80, 79.8, 79.9, 79.7])))
    expect(short).toMatchObject({ spanDays: 4, asOf: day(5) })
    expect(weekDelta(computeTrend(daily(Array.from({ length: 12 }, (_, i) => 84 - i * 0.2))))).toMatchObject({ spanDays: 7, asOf: day(12) })
  })

  it('does not count three readings with a gap as a week (the old, looser card rule)', () => {
    // Daily readings, then 3 in the last week: the domain says 3 real readings is not a trend.
    const kgs = [...Array.from({ length: 20 }, (_, i) => 90 - i * 0.05), 88.2, 88.0, 87.4]
    const series = computeTrend([...daily(kgs.slice(0, 20)), { date: day(24), kg: 88.2 }, { date: day(26), kg: 88.0 }, { date: day(28), kg: 87.4 }])
    expect(trendChangePerWeek(series, 7)).toBeNull()
    expect(weekDelta(series)).toBeNull()
  })

  it('is the trend now minus the trend 7 days earlier (negative = lower)', () => {
    const series = computeTrend(daily([84, 84, 83.5, 83.6, 83, 83.1, 82.5, 82.4, 82, 81.8, 81.5, 81.4]))
    const delta = weekDelta(series)
    const last = series[series.length - 1]!
    const weekAgo = series.find((p) => p.date === day(5))!
    expect(delta?.deltaKg).toBeCloseTo(last.trend - weekAgo.trend, 10)
    expect(delta!.deltaKg).toBeLessThan(0)
  })

  it('is null when the week is mostly interpolated (too few real weigh-ins)', () => {
    const series = computeTrend([{ date: day(1), kg: 80 }, { date: day(12), kg: 79 }])
    expect(weekDelta(series)).toBeNull()
  })

  it('ignores readings from before a long gap (the trend restarts)', () => {
    const before = daily([95, 95, 95, 95, 95], 1)
    const after: Reading[] = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => ({ date: `2027-01-${String(10 + i).padStart(2, '0')}`, kg: 80 }))
    const delta = weekDelta(computeTrend([...before, ...after]))
    expect(delta?.deltaKg).toBeCloseTo(0, 10)
  })
})

describe('deltaDirection', () => {
  it('reports steady when the shown number rounds to zero', () => {
    expect(deltaDirection(0.04, 'metric')).toBe('steady')
    expect(deltaDirection(-0.04, 'metric')).toBe('steady')
    expect(deltaDirection(0.05, 'metric')).toBe('up')
    expect(deltaDirection(-0.3, 'metric')).toBe('down')
  })
  it('judges in the display unit (0.02 kg is 0.04 lb: steady; 0.03 kg is 0.07 lb: up)', () => {
    expect(deltaDirection(0.02, 'imperial')).toBe('steady')
    expect(deltaDirection(0.03, 'imperial')).toBe('up')
  })
})

describe('sparkPoints', () => {
  it('returns the last 14 points and drops raw kg on interpolated days', () => {
    const series = computeTrend([...daily([80, 80.2, 80.1]), ...daily([79.5], 8), ...daily(Array.from({ length: 12 }, (_, i) => 79 - i * 0.1), 10)])
    const points = sparkPoints(series)
    expect(points).toHaveLength(14)
    expect(points.at(-1)?.date).toBe(series.at(-1)?.date)
    const interpolated = series.filter((p) => p.interpolated).map((p) => p.date)
    for (const point of points) {
      if (interpolated.includes(point.date)) expect(point.kg).toBeUndefined()
      else expect(point.kg).toBeTypeOf('number')
    }
  })
  it('returns fewer when there are fewer points', () => {
    expect(sparkPoints(computeTrend(daily([80, 79.9])))).toHaveLength(2)
  })
})

describe('sparkSummary', () => {
  it('describes direction and size over the plotted span, in the display unit', () => {
    const points = [{ date: day(1), trend: 84 }, { date: day(15), trend: 83.2 }]
    expect(sparkSummary(points, 'metric')).toBe('Trend down 0.8 kg over 14 days')
    expect(sparkSummary(points, 'imperial')).toBe('Trend down 1.8 lb over 14 days')
    expect(sparkSummary([{ date: day(1), trend: 80 }, { date: day(8), trend: 80.8 }], 'metric')).toBe('Trend up 0.8 kg over 7 days')
  })
  it('says steady when the shown change is zero, and asks for more data under two points', () => {
    expect(sparkSummary([{ date: day(1), trend: 80 }, { date: day(8), trend: 80.02 }], 'metric')).toBe('Trend steady over 7 days')
    expect(sparkSummary([{ date: day(1), trend: 80 }], 'metric')).toBe('Not enough weigh-ins for a trend line yet')
    expect(sparkSummary([], 'metric')).toBe('Not enough weigh-ins for a trend line yet')
  })
})
