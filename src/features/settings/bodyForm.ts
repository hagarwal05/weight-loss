/**
 * Draft state and validation for the body fields (units, height, sex, birth year, activity, adult
 * confirmation), shared by onboarding and You > Body & units. Pure so the rules are unit-testable.
 */
import type { ProfileInput } from '@/db'
import type { DayKey, Profile, Sex, UnitsPref } from '@/db/types'
import {
  MIN_ADULT_AGE,
  ageFromBirthYear,
  cmToFtIn,
  ftInToCm,
  isPlausibleBirthYear,
  isPlausibleHeightCm,
  roundTo,
} from '@/domain'
import { parseDecimal } from '@/components/NumberField'
import { DEFAULT_ACTIVITY_PAL, nearestActivity } from './activity'

export type SexChoice = 'female' | 'male' | 'none'

export interface BodyDraft {
  units: UnitsPref
  cm: string
  ft: string
  inch: string
  /**
   * Set after a unit toggle: the cm the user actually meant. 170 cm shown as "5 ft 6.9 in" is really
   * 169.9 cm, so reading the text back would drift the stored height; the exact value is kept until
   * the height text is edited again.
   */
  exactCm: number | null
  sex: SexChoice
  birthYear: string
  pal: number
  adult: boolean
}

/** US-style locales default to imperial; everything else to metric. The user can switch either way. */
export function defaultUnitsForLocale(language: string | undefined): UnitsPref {
  return /^en-(US|LR)$|^my(-|$)/i.test(language ?? '') ? 'imperial' : 'metric'
}

const sexToChoice = (sex: Sex | null): SexChoice => sex ?? 'none'
const choiceToSex = (choice: SexChoice): Sex | null => (choice === 'none' ? null : choice)

export const heightTexts = (cm: number, units: UnitsPref): Pick<BodyDraft, 'cm' | 'ft' | 'inch'> => {
  if (units === 'metric') return { cm: String(roundTo(cm, 1)), ft: '', inch: '' }
  const { ft, inches } = cmToFtIn(cm)
  return { cm: '', ft: String(ft), inch: String(inches) }
}

export function draftFromProfile(profile: Profile | null, units: UnitsPref = 'metric'): BodyDraft {
  if (!profile) {
    return { units, cm: '', ft: '', inch: '', exactCm: null, sex: 'none', birthYear: '', pal: DEFAULT_ACTIVITY_PAL, adult: false }
  }
  return {
    units: profile.unitsPref,
    ...heightTexts(profile.heightCm, profile.unitsPref),
    exactCm: profile.heightCm,
    sex: sexToChoice(profile.sex),
    birthYear: profile.birthYear === null ? '' : String(profile.birthYear),
    pal: nearestActivity(profile.pal).pal,
    adult: profile.adultConfirmed,
  }
}

/** Height in cm from whichever fields the current unit uses; null if unreadable or implausible. */
export function heightCmOf(draft: BodyDraft): number | null {
  if (draft.exactCm !== null) return isPlausibleHeightCm(draft.exactCm) ? draft.exactCm : null
  let cm: number | null
  if (draft.units === 'metric') {
    cm = parseDecimal(draft.cm)
  } else {
    const ft = parseDecimal(draft.ft)
    const inch = draft.inch.trim() === '' ? 0 : parseDecimal(draft.inch)
    cm = ft === null || inch === null ? null : ftInToCm(ft, inch)
  }
  return cm !== null && isPlausibleHeightCm(cm) ? cm : null
}

/** Switch units and convert the typed height; an unreadable height just changes unit. */
export function switchBodyUnits(draft: BodyDraft, to: UnitsPref): BodyDraft {
  if (draft.units === to) return draft
  const cm = heightCmOf(draft)
  if (cm === null) return { ...draft, units: to, cm: '', ft: '', inch: '', exactCm: null }
  return { ...draft, units: to, ...heightTexts(cm, to), exactCm: cm }
}

export interface BodyErrors {
  height?: string
  birthYear?: string
  adult?: string
}

export const UNDER_18_MESSAGE =
  "Mirror is made for adults 18 and over, so it can't set up a weight plan for you. If you're worried about your weight or eating, a parent, carer or doctor is a good person to talk to."

export type BodyCheck = { ok: true; patch: Required<Pick<ProfileInput, 'heightCm' | 'unitsPref' | 'sex' | 'birthYear' | 'pal' | 'adultConfirmed'>> } | { ok: false; errors: BodyErrors }

/** Height is always required; the adult confirmation only when `requireAdult` (onboarding). Birth year is optional. */
export function checkBody(draft: BodyDraft, today: DayKey, options: { requireAdult: boolean }): BodyCheck {
  const errors: BodyErrors = {}
  const heightCm = heightCmOf(draft)
  if (heightCm === null) {
    errors.height = draft.units === 'metric' ? 'Enter your height in cm, for example 170.' : 'Enter your height in feet and inches, for example 5 ft 7 in.'
  }
  let birthYear: number | null = null
  if (draft.birthYear.trim() !== '') {
    const year = Number(draft.birthYear.trim())
    if (!Number.isInteger(year) || !isPlausibleBirthYear(year, today)) {
      errors.birthYear = 'Enter a four-digit year like 1990, or leave it blank.'
    } else if ((ageFromBirthYear(year, today) ?? MIN_ADULT_AGE) < MIN_ADULT_AGE) {
      errors.birthYear = UNDER_18_MESSAGE
    } else {
      birthYear = year
    }
  }
  if (options.requireAdult && !draft.adult) errors.adult = 'Please confirm this to continue.'
  if (Object.keys(errors).length > 0 || heightCm === null) return { ok: false, errors }
  return {
    ok: true,
    patch: { heightCm, unitsPref: draft.units, sex: choiceToSex(draft.sex), birthYear, pal: draft.pal, adultConfirmed: draft.adult },
  }
}
