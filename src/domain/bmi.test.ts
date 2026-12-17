import { describe, expect, it } from 'vitest'
import { F_ANCHORS, H_ANCHORS, fatness, health } from './avatarScalars'
import { bandIndex, bmiBand, bmiOf, isPlausibleHeightCm, isPlausibleKg } from './bmi'

describe('bmiOf', () => {
  it('is kg / m^2 on unrounded values', () => {
    expect(bmiOf(70, 175)).toBeCloseTo(22.857, 3)
    expect(bmiOf(80, 180)).toBeCloseTo(24.691, 3)
  })

  // Regression: bmiOf(70, 0) was Infinity and NaN fell through bmiBand to 'obese3' (f = 1, h = 1).
  it.each([
    ['NaN weight', Number.NaN, 170],
    ['NaN height', 70, Number.NaN],
    ['zero height', 70, 0],
    ['negative height', 70, -170],
    ['zero weight', 0, 170],
    ['negative weight', -70, 170],
    ['infinite weight', Infinity, 170],
    ['infinite height', 70, Infinity],
    ['sub-metre typo height', 70, 1e-9],
    ['height in metres by mistake', 70, 1.75],
    ['weight in grams by mistake', 70_000, 170],
  ])('returns NaN for %s', (_name, kg, cm) => {
    expect(bmiOf(kg, cm)).toBeNaN()
  })

  it('accepts the plausible range edges', () => {
    expect(Number.isFinite(bmiOf(20, 50))).toBe(true)
    expect(Number.isFinite(bmiOf(650, 272))).toBe(true)
    expect(isPlausibleHeightCm(49.9)).toBe(false)
    expect(isPlausibleKg(650.1)).toBe(false)
    expect(isPlausibleKg('70')).toBe(false)
  })
})

describe('bmiBand', () => {
  it.each([
    [15.99, 'under-severe'],
    [16, 'under'],
    [18.499999, 'under'],
    [18.5, 'healthy'],
    [24.999999, 'healthy'],
    [25, 'over'],
    [29.999999, 'over'],
    [30, 'obese1'],
    [34.999999, 'obese1'],
    [35, 'obese2'],
    [39.999999, 'obese2'],
    [40, 'obese3'],
    [60, 'obese3'],
  ] as const)('half-open WHO/CDC bands: %s -> %s', (bmi, band) => {
    expect(bmiBand(bmi)).toBe(band)
  })

  it('classifies on the unrounded value (24.96 displays as 25.0 but is healthy)', () => {
    expect(bmiBand(24.96)).toBe('healthy')
  })

  it('uses the 23 / 27.5 / 32.5 / 37.5 action points when asked, underweight edges unchanged', () => {
    expect(bmiBand(22.9, 'asian')).toBe('healthy')
    expect(bmiBand(23, 'asian')).toBe('over')
    expect(bmiBand(27.4, 'asian')).toBe('over')
    expect(bmiBand(27.5, 'asian')).toBe('obese1')
    expect(bmiBand(32.5, 'asian')).toBe('obese2')
    expect(bmiBand(37.5, 'asian')).toBe('obese3')
    expect(bmiBand(18.4, 'asian')).toBe('under')
    expect(bmiBand(23, 'standard')).toBe('healthy')
  })

  it.each([Number.NaN, Infinity, -Infinity])('returns null, never a body class, for %s', (bmi) => {
    expect(bmiBand(bmi)).toBeNull()
    expect(bandIndex(bmi)).toBe(-1)
  })

})

describe('avatar scalars', () => {
  it('hits the §4.2 fatness anchors', () => {
    for (const [bmi, f] of F_ANCHORS) expect(fatness(bmi)).toBeCloseTo(f, 10)
    expect(fatness(10)).toBe(0)
    expect(fatness(60)).toBe(1)
    expect(fatness(23.5)).toBeCloseTo(0.425, 10)
  })

  it('hits the health anchors and stays within [-1, 1]', () => {
    for (const [bmi, h] of H_ANCHORS) expect(health(bmi)).toBeCloseTo(h, 10)
    expect(health(10)).toBe(-1)
    expect(health(80)).toBe(1)
    expect(health(21)).toBe(0)
  })

  it('is monotone in f over the whole range', () => {
    let prev = -Infinity
    for (let bmi = 10; bmi <= 55; bmi += 0.25) {
      const f = fatness(bmi)
      expect(f).toBeGreaterThanOrEqual(prev)
      prev = f
    }
  })

  // Regression: piecewise(NaN) returned the LAST anchor, so a missing height drew f = 1, h = 1.
  it.each([Number.NaN, Infinity, -Infinity])('draws the neutral body, not the heaviest, for %s', (bmi) => {
    expect(fatness(bmi)).toBeCloseTo(fatness(22), 10)
    expect(health(bmi)).toBe(0)
  })

  // Regression: the tables were only readonly in TypeScript; a push() moved every body in the app.
  it('freezes the anchor tables and their tuples', () => {
    expect(Object.isFrozen(F_ANCHORS)).toBe(true)
    expect(Object.isFrozen(H_ANCHORS)).toBe(true)
    expect(Object.isFrozen(F_ANCHORS[0])).toBe(true)
    expect(() => (F_ANCHORS as unknown as number[][]).push([50, 2])).toThrow(TypeError)
    expect(() => ((H_ANCHORS[0] as unknown) as number[]).splice(0, 1)).toThrow(TypeError)
    expect(fatness(50)).toBe(1)
  })
})
