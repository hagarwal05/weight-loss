import { describe, expect, it } from 'vitest'
import { addDaysKey } from './dayKey'
import { gaussian, linearSeries, mulberry32 } from './testing'
import {
  type Reading,
  computeTrend,
  currentSegment,
  deviatesFromTrend,
  leastSquaresSlope,
  normalizeReadings,
  readingCount,
  trendChangePerWeek,
} from './trend'

const day = (n: number): string => addDaysKey('2026-01-01', n - 1)
const readingsOf = (spec: [number, number][]): Reading[] => spec.map(([d, kg]) => ({ date: day(d), kg }))

describe('computeTrend', () => {
  it('matches the hand-computed EMA with interpolation (alpha 0.1)', () => {
    // d1=80, d2=79.8, d4=79.0, d5=79.4, d9=78.6, d10=78.4; d3 and d6..d8 are interpolated.
    const series = computeTrend(readingsOf([[1, 80], [2, 79.8], [4, 79.0], [5, 79.4], [9, 78.6], [10, 78.4]]))
    expect(series.map((p) => p.interpolated)).toEqual([false, false, true, false, false, true, true, true, false, false])
    expect(series.map((p) => p.kg)).toEqual([80, 79.8, expect.closeTo(79.4, 10), 79.0, 79.4, expect.closeTo(79.2, 10), expect.closeTo(79.0, 10), expect.closeTo(78.8, 10), 78.6, 78.4])
    const expected = [80, 79.98, 79.922, 79.8298, 79.7868, 79.7281, 79.6553, 79.5698, 79.4728, 79.3655]
    series.forEach((point, i) => expect(point.trend).toBeCloseTo(expected[i]!, 4))
    expect(series[0]!.restart).toBe(true)
    expect(series.slice(1).some((p) => p.restart)).toBe(false)
  })

  it('returns [] for no readings and starts at the reading for one', () => {
    expect(computeTrend([])).toEqual([])
    expect(computeTrend(readingsOf([[1, 71.234]]))).toEqual([
      { date: day(1), kg: 71.234, trend: 71.234, interpolated: false, restart: true },
    ])
  })

  it('sorts unsorted input and does not mutate it', () => {
    const input = readingsOf([[3, 79], [1, 80], [2, 79.5]])
    const copy = structuredClone(input)
    const series = computeTrend(input)
    expect(series.map((p) => p.date)).toEqual([day(1), day(2), day(3)])
    expect(input).toEqual(copy)
  })

  it('keeps one reading per day: manual beats import, then earliest, then first in input', () => {
    const rows: Reading[] = [
      { date: day(1), kg: 80, source: 'import', createdAt: 1 },
      { date: day(1), kg: 81, source: 'manual', createdAt: 9 },
      { date: day(1), kg: 82, source: 'manual', createdAt: 5 },
      { date: day(2), kg: 70 },
      { date: day(2), kg: 71 },
    ]
    expect(normalizeReadings(rows).map((r) => r.kg)).toEqual([82, 70])
  })

  it('drops rows with a bad date or an implausible weight instead of poisoning the EMA', () => {
    const series = computeTrend([
      { date: day(1), kg: 80 },
      { date: 'not-a-date', kg: 80 },
      { date: day(2), kg: Number.NaN },
      { date: day(3), kg: 0 },
      { date: day(4), kg: -5 },
      { date: day(5), kg: 8000 },
      { date: day(6), kg: Infinity },
    ])
    expect(series).toHaveLength(1)
    expect(series[0]!.trend).toBe(80)
  })

  it('interpolates across a gap of exactly 14 days and restarts after more than 14', () => {
    const at14 = computeTrend(readingsOf([[1, 80], [15, 76]])) // gap of 14 days
    expect(at14).toHaveLength(15)
    expect(at14.filter((p) => p.restart)).toHaveLength(1)
    expect(at14.filter((p) => p.interpolated)).toHaveLength(13)

    const at15 = computeTrend(readingsOf([[1, 80], [16, 70]])) // gap of 15 days
    expect(at15).toHaveLength(2)
    expect(at15[1]).toMatchObject({ trend: 70, restart: true, interpolated: false })
  })

  it('crosses a DST day and a leap day without a missing or doubled point', () => {
    const series = computeTrend([
      { date: '2028-02-27', kg: 80 },
      { date: '2028-03-02', kg: 79 },
    ])
    expect(series.map((p) => p.date)).toEqual(['2028-02-27', '2028-02-28', '2028-02-29', '2028-03-01', '2028-03-02'])
  })

  it('falls back to the default alpha for a nonsense alpha', () => {
    const base = computeTrend(readingsOf([[1, 80], [2, 79]]))
    for (const alpha of [0, -1, 2, Number.NaN]) {
      expect(computeTrend(readingsOf([[1, 80], [2, 79]]), alpha)[1]!.trend).toBe(base[1]!.trend)
    }
  })

  it('handles five years of daily readings quickly and stays finite', () => {
    const rows = Array.from({ length: 1826 }, (_, i) => ({ date: addDaysKey('2022-01-01', i), kg: 90 - i * 0.01 }))
    const start = performance.now()
    const series = computeTrend(rows)
    expect(performance.now() - start).toBeLessThan(500)
    expect(series).toHaveLength(1826)
    expect(series.every((p) => Number.isFinite(p.trend))).toBe(true)
  })
})

describe('segments, slope and rate', () => {
  it('currentSegment starts at the last restart', () => {
    const series = computeTrend(readingsOf([[1, 80], [2, 80], [30, 70], [31, 70]]))
    expect(currentSegment(series).map((p) => p.date)).toEqual([day(30), day(31)])
    expect(readingCount(series)).toBe(4)
  })

  it('least-squares slope is exact on a line and null for fewer than two points', () => {
    const line = linearSeries({ days: 14, endTrend: 75, perWeekKg: -0.7 })
    expect(leastSquaresSlope(line)).toBeCloseTo(-0.1, 10)
    expect(leastSquaresSlope(line.slice(0, 1))).toBeNull()
    expect(leastSquaresSlope([])).toBeNull()
  })

  it('trendChangePerWeek is the 7-day change, scaled when only 3-6 days exist, null under 3', () => {
    expect(trendChangePerWeek(linearSeries({ days: 20, endTrend: 75, perWeekKg: -0.6 }))).toBeCloseTo(-0.6, 10)
    expect(trendChangePerWeek(linearSeries({ days: 7, endTrend: 75, perWeekKg: -0.6 }))).toBeCloseTo(-0.6, 10)
    expect(trendChangePerWeek(linearSeries({ days: 4, endTrend: 75, perWeekKg: -0.6 }))).toBeCloseTo(-0.6, 10)
    expect(trendChangePerWeek(linearSeries({ days: 3, endTrend: 75, perWeekKg: -0.6 }))).toBeNull()
    expect(trendChangePerWeek([])).toBeNull()
  })

  it('does not read a rate across a restart gap', () => {
    const series = computeTrend(readingsOf([[1, 90], [2, 90], [3, 90], [40, 70], [41, 70]]))
    expect(trendChangePerWeek(series)).toBeNull() // only 2 days since the restart
  })

  it('flags a raw reading more than 3 % off the trend', () => {
    expect(deviatesFromTrend(80, 80)).toBe(false)
    expect(deviatesFromTrend(82.3, 80)).toBe(false)
    expect(deviatesFromTrend(82.5, 80)).toBe(true)
    expect(deviatesFromTrend(77, 80)).toBe(true)
    expect(deviatesFromTrend(Number.NaN, 80)).toBe(false)
    expect(deviatesFromTrend(80, 0)).toBe(false)
  })
})

describe('debounce simulation (REPORT §9.4)', () => {
  // The REPORT says "<10 % of days flip sign"; that is not reproducible with its own parameters
  // (60 days, 0.5 kg/week true loss, noise sd 0.7 kg, alpha 0.1): the trend's daily delta changes
  // sign on ~31 % of days and rises on ~12 of 59. What the avatar relies on is that the trend
  // rises on far fewer days than the raw scale and almost never reads as "gaining" over 7 days.
  function simulate(seed: number) {
    const random = mulberry32(seed)
    const rows: Reading[] = Array.from({ length: 60 }, (_, i) => ({
      date: addDaysKey('2026-01-01', i),
      kg: 80 - (0.5 / 7) * i + 0.7 * gaussian(random),
    }))
    const series = computeTrend(rows)
    let rawUp = 0
    let trendUp = 0
    for (let i = 1; i < series.length; i++) {
      if (series[i]!.kg > series[i - 1]!.kg) rawUp++
      if (series[i]!.trend > series[i - 1]!.trend) trendUp++
    }
    let gaining = 0
    let rated = 0
    for (let end = 7; end < series.length; end++) {
      const change = trendChangePerWeek(series.slice(0, end + 1), 7)
      if (change === null) continue
      rated++
      if (change > 0.1) gaining++ // moving away from a loss goal, past the mood dead-band
    }
    return { rawUp, trendUp, gaining, rated, net: series[series.length - 1]!.trend - series[0]!.trend }
  }

  const runs = Array.from({ length: 200 }, (_, i) => simulate(i + 1))
  const mean = (pick: (r: (typeof runs)[number]) => number): number => runs.reduce((s, r) => s + pick(r), 0) / runs.length

  it('the trend rises on far fewer days than the raw scale', () => {
    expect(mean((r) => r.rawUp)).toBeGreaterThan(25)
    expect(mean((r) => r.trendUp)).toBeLessThan(0.55 * mean((r) => r.rawUp))
  })

  it('a noisy loss reads as "gaining" over 7 days on under 5 % of days', () => {
    expect(mean((r) => r.gaining / r.rated)).toBeLessThan(0.05)
  })

  it('the net trend change tracks the true loss minus the EMA lag', () => {
    // True loss 4.2 kg over 60 days; the EMA lags ~9 days (~0.64 kg) and starts at the first noisy reading.
    expect(mean((r) => r.net)).toBeLessThan(-2.8)
    expect(mean((r) => r.net)).toBeGreaterThan(-4.4)
  })
})
