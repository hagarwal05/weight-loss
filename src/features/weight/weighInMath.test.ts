import { describe, expect, it } from 'vitest'
import { KG_PER_LB, computeTrend, lbToKg } from '@/domain'
import { draftKg, referenceTrend, switchUnits, weightText, type WeightDraft } from './weighInMath'

const draft = (text: string, units: 'metric' | 'imperial', exactKg: number | null = null): WeightDraft => ({ text, units, exactKg })

describe('weightText', () => {
  it('shows one decimal in the display unit', () => {
    expect(weightText(80.45, 'metric')).toBe('80.5')
    expect(weightText(80, 'imperial')).toBe('176.4')
  })
})

describe('draftKg', () => {
  it('converts lb text to kg at full precision, not via a rounded display value', () => {
    expect(draftKg(draft('176.4', 'imperial'))).toBeCloseTo(176.4 * KG_PER_LB, 10)
  })

  it('accepts a comma decimal', () => {
    expect(draftKg(draft('80,5', 'metric'))).toBe(80.5)
  })

  it('rejects implausible and unreadable values', () => {
    expect(draftKg(draft('', 'metric'))).toBeNull()
    expect(draftKg(draft('8', 'metric'))).toBeNull()
    expect(draftKg(draft('900', 'metric'))).toBeNull()
    expect(draftKg(draft('abc', 'metric'))).toBeNull()
  })

  it('prefers the exact kg carried through a unit toggle over the rounded text', () => {
    expect(draftKg(draft('176.4', 'imperial', 80.012345))).toBe(80.012345)
  })
})

describe('switchUnits', () => {
  it('kg to lb: 80.0 kg reads 176.4 lb, and the exact kg is kept', () => {
    const next = switchUnits(draft('80.0', 'metric'), 'imperial')
    expect(next).toEqual({ text: '176.4', units: 'imperial', exactKg: 80 })
  })

  it('round trip kg -> lb -> kg returns the kilograms that were typed, not a drifted value', () => {
    const toLb = switchUnits(draft('80.3', 'metric'), 'imperial')
    const back = switchUnits(toLb, 'metric')
    expect(draftKg(back)).toBe(80.3)
    expect(back.text).toBe('80.3')
  })

  it('lb -> kg -> lb keeps the pounds that were typed in the saved value', () => {
    const toKg = switchUnits(draft('176.4', 'imperial'), 'metric')
    expect(draftKg(toKg)).toBeCloseTo(lbToKg(176.4), 10)
    const back = switchUnits(toKg, 'imperial')
    expect(back.text).toBe('176.4')
  })

  it('an unreadable field just changes unit and clears', () => {
    expect(switchUnits(draft('', 'metric'), 'imperial')).toEqual({ text: '', units: 'imperial', exactKg: null })
    expect(switchUnits(draft('x', 'metric'), 'imperial')).toEqual({ text: '', units: 'imperial', exactKg: null })
  })

  it('is a no-op for the same unit', () => {
    const d = draft('80.0', 'metric')
    expect(switchUnits(d, 'metric')).toBe(d)
  })
})

describe('referenceTrend', () => {
  const series = computeTrend([
    { date: '2026-12-01', kg: 80 },
    { date: '2026-12-02', kg: 81 },
    { date: '2026-12-03', kg: 79 },
  ])

  it('uses the trend as of the day before, so re-weighing a day is not judged against itself', () => {
    expect(referenceTrend(series, '2026-12-03')).toBe(series[1]!.trend)
    expect(referenceTrend(series, '2026-12-02')).toBe(series[0]!.trend)
  })

  it('for a day after the last reading, the latest trend', () => {
    expect(referenceTrend(series, '2026-12-10')).toBe(series[2]!.trend)
  })

  it('for a day before every reading, the first trend', () => {
    expect(referenceTrend(series, '2026-11-01')).toBe(series[0]!.trend)
  })

  it('is null with no data', () => {
    expect(referenceTrend([], '2026-12-01')).toBeNull()
  })
})
