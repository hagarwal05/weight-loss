import { describe, expect, it } from 'vitest'
import { formatProjectionDate, goalSegments } from './goalBar'

describe('goalSegments', () => {
  it('has one segment per 2 kg step plus the final stretch, partly filled in the current one', () => {
    // 90 -> 80: milestones at 88, 86, 84, 82, goal 80: 5 segments. Trend 86.5 passed 88, is a quarter into 86..88? no:
    // segment 0 = 90..88 (full), segment 1 = 88..86 (0.75 filled), the rest empty.
    expect(goalSegments(90, 80, 86.5, 'metric')).toEqual([1, 0.75, 0, 0, 0])
  })

  it('works for a gain goal (direction flipped)', () => {
    expect(goalSegments(60, 66, 63, 'metric')).toEqual([1, 0.5, 0])
  })

  it('uses 5 lb steps for imperial users', () => {
    const lb = (n: number) => n * 0.45359237
    const segments = goalSegments(lb(200), lb(180), lb(190), 'imperial')
    expect(segments).toHaveLength(4)
    expect(segments[0]).toBeCloseTo(1, 6)
    expect(segments[1]).toBeCloseTo(1, 6)
    expect(segments[2]).toBeCloseTo(0, 6)
  })

  it('clamps: all empty before progress starts, all full past the goal, and survives bad numbers', () => {
    expect(goalSegments(90, 80, 91, 'metric').every((fill) => fill === 0)).toBe(true)
    expect(goalSegments(90, 80, 79, 'metric').every((fill) => fill === 1)).toBe(true)
    expect(goalSegments(90, 80, Number.NaN, 'metric')).toEqual([0])
  })

  it('draws a very long journey as 16 slices of overall progress', () => {
    const segments = goalSegments(150, 70, 110, 'metric')
    expect(segments).toHaveLength(16)
    expect(segments.slice(0, 8).every((fill) => fill === 1)).toBe(true)
    expect(segments.slice(8).every((fill) => fill === 0)).toBe(true)
  })

  it('turns a maintenance goal into one segment that fills near the goal', () => {
    expect(goalSegments(75, 75, 75, 'metric')).toEqual([1])
    expect(goalSegments(75, 75, 76.25, 'metric')[0]).toBeCloseTo(0.5, 6)
    expect(goalSegments(75, 75, 80, 'metric')).toEqual([0])
  })
})

describe('formatProjectionDate', () => {
  it('omits the year inside the current year and adds it otherwise', () => {
    expect(formatProjectionDate('2027-03-14', '2027-01-02', 'en-US')).toBe('Mar 14')
    expect(formatProjectionDate('2028-03-14', '2026-12-17', 'en-US')).toBe('Mar 14, 2028')
  })
})
