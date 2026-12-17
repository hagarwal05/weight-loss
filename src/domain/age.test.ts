import { describe, expect, it } from 'vitest'
import { adultGate, ageFromBirthYear, isPlausibleBirthYear } from './age'

describe('age', () => {
  it('uses calendar-year difference and rejects implausible birth years', () => {
    expect(ageFromBirthYear(1990, '2026-12-16')).toBe(36)
    expect(ageFromBirthYear(null, '2026-12-16')).toBeNull()
    expect(ageFromBirthYear(2030, '2026-12-16')).toBeNull()
    expect(ageFromBirthYear(1850, '2026-12-16')).toBeNull()
    expect(ageFromBirthYear(1990.5, '2026-12-16')).toBeNull()
    expect(isPlausibleBirthYear(1990, 'garbage')).toBe(false)
  })

  it('gates BMI categories and calorie targets to confirmed adults', () => {
    expect(adultGate({ adultConfirmed: true, birthYear: 1990 }, '2026-12-16')).toEqual({ allowed: true, reason: 'ok' })
    expect(adultGate({ adultConfirmed: true, birthYear: null }, '2026-12-16')).toEqual({ allowed: true, reason: 'ok' })
    expect(adultGate({ adultConfirmed: false, birthYear: 1990 }, '2026-12-16')).toEqual({ allowed: false, reason: 'unconfirmed' })
    expect(adultGate({ adultConfirmed: true, birthYear: 2010 }, '2026-12-16')).toEqual({ allowed: false, reason: 'under18' })
    expect(adultGate({ adultConfirmed: true, birthYear: 2008 }, '2026-12-16')).toEqual({ allowed: true, reason: 'ok' })
    expect(adultGate({ adultConfirmed: true, birthYear: 3000 }, '2026-12-16')).toEqual({ allowed: false, reason: 'invalid-birth-year' })
  })
})
