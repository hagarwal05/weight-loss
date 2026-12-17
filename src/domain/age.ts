/** Age and the adults-only gate (REPORT §9.2, NIDDK planner disclaimer). */
import type { DayKey } from '@/db/types'
import { parseDayKey } from './dayKey'

export const MIN_ADULT_AGE = 18
/** Used for the energy estimate only when no birth year is on file; callers should say so. */
export const ASSUMED_AGE = 40

const MIN_BIRTH_YEAR = 1900

export const isPlausibleBirthYear = (year: unknown, today: DayKey): year is number => {
  const now = parseDayKey(today)
  return typeof year === 'number' && Number.isInteger(year) && year >= MIN_BIRTH_YEAR && now !== null && year <= now.y
}

/** Whole years by calendar-year difference (only the birth YEAR is stored, so this is +/- 1). */
export function ageFromBirthYear(birthYear: number | null, today: DayKey): number | null {
  const now = parseDayKey(today)
  if (!now || birthYear === null || !isPlausibleBirthYear(birthYear, today)) return null
  return now.y - birthYear
}

export type AdultGate =
  | { allowed: true; reason: 'ok' }
  | { allowed: false; reason: 'unconfirmed' | 'under18' | 'invalid-birth-year' }

/**
 * BMI categories and calorie targets are for adults who confirmed it. A stored birth year that
 * says under 18 blocks even if the box was ticked; a null birth year relies on the confirmation.
 */
export function adultGate(
  profile: { adultConfirmed: boolean; birthYear: number | null },
  today: DayKey,
): AdultGate {
  if (!profile.adultConfirmed) return { allowed: false, reason: 'unconfirmed' }
  if (profile.birthYear !== null) {
    const age = ageFromBirthYear(profile.birthYear, today)
    if (age === null) return { allowed: false, reason: 'invalid-birth-year' }
    if (age < MIN_ADULT_AGE) return { allowed: false, reason: 'under18' }
  }
  return { allowed: true, reason: 'ok' }
}
