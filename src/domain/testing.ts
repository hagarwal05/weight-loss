/** Test-only builders (not exported from the barrel). */
import { addDaysKey } from './dayKey'
import type { TrendPoint } from './trend'

export const START_DAY = '2026-01-01'

/**
 * A daily series ending at `endTrend`, changing by `perWeekKg` per week (negative = losing). Every
 * point is a real reading unless `interpolatedEvery` marks some as interpolated.
 */
export function linearSeries(options: {
  days: number
  endTrend: number
  perWeekKg: number
  endDate?: string
  interpolatedEvery?: number
}): TrendPoint[] {
  const { days, endTrend, perWeekKg } = options
  const endDate = options.endDate ?? '2026-12-16'
  return Array.from({ length: days }, (_, i) => {
    const back = days - 1 - i
    const trend = endTrend - (perWeekKg / 7) * back
    const interpolated = options.interpolatedEvery !== undefined && i % options.interpolatedEvery === 1
    return { date: addDaysKey(endDate, -back), kg: trend, trend, interpolated, restart: i === 0 }
  })
}

/** mulberry32: small seeded PRNG, so simulations are deterministic. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function gaussian(random: () => number): number {
  const u = Math.max(random(), 1e-12)
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * random())
}
