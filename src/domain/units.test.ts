import { describe, expect, it } from 'vitest'
import {
  cmToFtIn,
  cmToIn,
  formatHeight,
  formatWeight,
  formatWeightDelta,
  ftInToCm,
  fromDisplayWeight,
  inToCm,
  kcalToKj,
  kgToLb,
  kgToStLb,
  kjToKcal,
  lbToKg,
  roundTo,
  toDisplayWeight,
} from './units'

describe('units', () => {
  it('uses the exact NIST factors', () => {
    expect(lbToKg(1)).toBe(0.45359237)
    expect(inToCm(1)).toBe(2.54)
    expect(kgToLb(0.45359237)).toBe(1)
    expect(lbToKg(220)).toBeCloseTo(99.7903, 4)
    expect(kcalToKj(1)).toBe(4.184)
    expect(kjToKcal(4.184)).toBe(1)
  })

  it('does not drift when converting display -> kg -> display', () => {
    for (const lb of [100, 154.3, 187.5, 301.9]) {
      expect(roundTo(kgToLb(lbToKg(lb)), 1)).toBe(lb)
    }
    expect(fromDisplayWeight(toDisplayWeight(83.37, 'imperial'), 'imperial')).toBeCloseTo(83.37, 10)
    expect(toDisplayWeight(83.37, 'metric')).toBe(83.37)
  })

  it('rounds half away from zero and never returns -0', () => {
    expect(roundTo(0.25, 1)).toBe(0.3)
    expect(roundTo(-0.25, 1)).toBe(-0.3)
    expect(Object.is(roundTo(-0.04, 1), 0)).toBe(true)
  })

  it('formats weights and deltas in the preferred unit', () => {
    expect(formatWeight(80, 'metric')).toBe('80.0 kg')
    expect(formatWeight(80, 'imperial')).toBe('176.4 lb')
    expect(formatWeight(Number.NaN, 'metric')).toBe('-')
    expect(formatWeightDelta(-0.5, 'metric')).toBe('-0.5 kg')
    expect(formatWeightDelta(0.5, 'metric')).toBe('+0.5 kg')
    expect(formatWeightDelta(0.04, 'metric')).toBe('0.0 kg')
    expect(formatWeightDelta(-0.04, 'metric')).toBe('0.0 kg')
  })

  it('splits feet/inches and stones/pounds without a carry bug', () => {
    expect(cmToFtIn(180)).toEqual({ ft: 5, inches: 10.9 })
    expect(cmToFtIn(182.88)).toEqual({ ft: 6, inches: 0 })
    // 71.97 in rounds to 72.0: must be 6 ft 0 in, not 5 ft 12 in.
    expect(cmToFtIn(inToCm(71.97))).toEqual({ ft: 6, inches: 0 })
    expect(ftInToCm(5, 10)).toBeCloseTo(177.8, 10)
    expect(cmToIn(2.54)).toBe(1)
    expect(kgToStLb(lbToKg(154))).toEqual({ st: 11, lb: 0 })
    expect(kgToStLb(lbToKg(153.97))).toEqual({ st: 11, lb: 0 })
    expect(kgToStLb(lbToKg(165.5))).toEqual({ st: 11, lb: 11.5 })
  })

  it('formats heights', () => {
    expect(formatHeight(175.4, 'metric')).toBe('175 cm')
    expect(formatHeight(177.8, 'imperial')).toBe('5 ft 10 in')
    expect(formatHeight(Number.NaN, 'imperial')).toBe('-')
  })
})
