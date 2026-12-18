import { describe, expect, it } from 'vitest'
import { ACTIVITY_LEVELS, nearestActivity } from './activity'
import { checkBody, defaultUnitsForLocale, draftFromProfile, heightCmOf, switchBodyUnits, type BodyDraft } from './bodyForm'
import { checkGoal, previewTarget } from './goalForm'

const TODAY = '2026-12-17'
const base: BodyDraft = { units: 'metric', cm: '175', ft: '', inch: '', exactCm: null, sex: 'none', birthYear: '', pal: 1.55, adult: true }

describe('activity ladder', () => {
  it('has the five FAO/WHO rungs in order', () => {
    expect(ACTIVITY_LEVELS.map((level) => level.pal)).toEqual([1.4, 1.55, 1.7, 1.9, 2.1])
  })

  it('maps an off-ladder multiplier to the nearest rung', () => {
    expect(nearestActivity(1.6).pal).toBe(1.55)
    expect(nearestActivity(1.78).pal).toBe(1.7)
    expect(nearestActivity(1.82).pal).toBe(1.9)
    expect(nearestActivity(Number.NaN).pal).toBe(1.55)
  })
})

describe('defaultUnitsForLocale', () => {
  it('imperial for en-US, metric elsewhere', () => {
    expect(defaultUnitsForLocale('en-US')).toBe('imperial')
    expect(defaultUnitsForLocale('en-GB')).toBe('metric')
    expect(defaultUnitsForLocale('fr-FR')).toBe('metric')
    expect(defaultUnitsForLocale(undefined)).toBe('metric')
  })
})

describe('heightCmOf / switchBodyUnits', () => {
  it('reads cm directly, and feet plus inches', () => {
    expect(heightCmOf(base)).toBe(175)
    expect(heightCmOf({ ...base, units: 'imperial', cm: '', ft: '5', inch: '9' })).toBeCloseTo(175.26, 2)
  })

  it('feet alone is allowed (inches blank = 0)', () => {
    expect(heightCmOf({ ...base, units: 'imperial', cm: '', ft: '6', inch: '' })).toBeCloseTo(182.88, 2)
  })

  it('rejects an implausible height', () => {
    expect(heightCmOf({ ...base, cm: '5' })).toBeNull()
    expect(heightCmOf({ ...base, cm: '' })).toBeNull()
    expect(heightCmOf({ ...base, cm: '400' })).toBeNull()
  })

  it('metric -> imperial -> metric keeps the exact centimetres', () => {
    const imperial = switchBodyUnits({ ...base, cm: '170' }, 'imperial')
    expect(imperial.ft).toBe('5')
    expect(heightCmOf(imperial)).toBe(170)
    expect(heightCmOf(switchBodyUnits(imperial, 'metric'))).toBe(170)
  })

  it('typing after a toggle replaces the carried exact height', () => {
    const imperial = switchBodyUnits({ ...base, cm: '170' }, 'imperial')
    expect(heightCmOf({ ...imperial, inch: '11', exactCm: null })).toBeCloseTo(180.34, 2)
  })
})

describe('checkBody', () => {
  it('needs a height, and for onboarding the adult confirmation', () => {
    const noHeight = checkBody({ ...base, cm: '' }, TODAY, { requireAdult: true })
    expect(noHeight.ok).toBe(false)
    if (!noHeight.ok) expect(noHeight.errors.height).toMatch(/height/i)

    const noAdult = checkBody({ ...base, adult: false }, TODAY, { requireAdult: true })
    expect(noAdult.ok).toBe(false)
    if (!noAdult.ok) expect(noAdult.errors.adult).toBeTruthy()
  })

  it('the adult confirmation is not required when editing an existing profile', () => {
    expect(checkBody({ ...base, adult: false }, TODAY, { requireAdult: false }).ok).toBe(true)
  })

  it('returns the patch in storage units', () => {
    const result = checkBody({ ...base, units: 'imperial', cm: '', ft: '5', inch: '9', sex: 'female', birthYear: '1990', pal: 1.7 }, TODAY, { requireAdult: true })
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.patch.heightCm).toBeCloseTo(175.26, 2)
      expect(result.patch).toMatchObject({ unitsPref: 'imperial', sex: 'female', birthYear: 1990, pal: 1.7, adultConfirmed: true })
    }
  })

  it('"prefer not to say" stores sex as null', () => {
    const result = checkBody(base, TODAY, { requireAdult: true })
    expect(result.ok && result.patch.sex).toBeNull()
  })

  it('birth year is optional, but a bad one is flagged and an under-18 one is refused', () => {
    expect(checkBody({ ...base, birthYear: '' }, TODAY, { requireAdult: true }).ok).toBe(true)
    const bad = checkBody({ ...base, birthYear: '19' }, TODAY, { requireAdult: true })
    expect(!bad.ok && bad.errors.birthYear).toMatch(/four-digit/)
    const minor = checkBody({ ...base, birthYear: '2015' }, TODAY, { requireAdult: true })
    expect(!minor.ok && minor.errors.birthYear).toMatch(/18/)
  })
})

describe('draftFromProfile', () => {
  it('starts empty and unconfirmed with no profile', () => {
    expect(draftFromProfile(null, 'imperial')).toMatchObject({ units: 'imperial', cm: '', adult: false, sex: 'none', pal: 1.55 })
  })
})

describe('checkGoal', () => {
  const goal = (text: string, units: 'metric' | 'imperial' = 'metric') => ({ text, units, exactKg: null })

  it('is quiet while empty', () => {
    expect(checkGoal({ goal: goal(''), heightCm: 175, targetDate: '', today: TODAY })).toEqual({ targetKg: null, error: null, dateError: null })
  })

  it('accepts a healthy goal at full precision', () => {
    expect(checkGoal({ goal: goal('72,5'), heightCm: 175, targetDate: '', today: TODAY }).targetKg).toBe(72.5)
  })

  it('refuses a goal below BMI 18.5 and names the rounded-up minimum', () => {
    // 175 cm: 18.5 * 1.75^2 = 56.66 kg -> must say 56.7, which validateGoal accepts.
    const refused = checkGoal({ goal: goal('50'), heightCm: 175, targetDate: '', today: TODAY })
    expect(refused.targetKg).toBeNull()
    expect(refused.error).toContain('56.7 kg')
    expect(checkGoal({ goal: goal('56.7'), heightCm: 175, targetDate: '', today: TODAY }).targetKg).toBe(56.7)
    expect(checkGoal({ goal: goal('56.6'), heightCm: 175, targetDate: '', today: TODAY }).targetKg).toBeNull()
  })

  it('shows the minimum in pounds for imperial users', () => {
    const refused = checkGoal({ goal: goal('110', 'imperial'), heightCm: 175, targetDate: '', today: TODAY })
    // The true minimum is 124.906 lb. Rounded UP it is 125.0; 124.9 would itself be refused.
    expect(refused.error).toContain('125.0 lb')
    expect(checkGoal({ goal: goal('125.0', 'imperial'), heightCm: 175, targetDate: '', today: TODAY }).targetKg).not.toBeNull()
    expect(checkGoal({ goal: goal('124.9', 'imperial'), heightCm: 175, targetDate: '', today: TODAY }).targetKg).toBeNull()
  })

  it('reports an implausible weight and a past target date separately', () => {
    expect(checkGoal({ goal: goal('5'), heightCm: 175, targetDate: '', today: TODAY }).error).toMatch(/between 20 and 650/)
    const dated = checkGoal({ goal: goal('72'), heightCm: 175, targetDate: '2026-12-01', today: TODAY })
    expect(dated.error).toBeNull()
    expect(dated.dateError).toMatch(/after today/)
  })
})

describe('previewTarget', () => {
  const input = { currentKg: 85, goalKg: 75, targetDate: '' as const, today: TODAY, adult: true, heightCm: 175, sex: 'male' as const, birthYear: 1990, pal: 1.55 }

  it('gives a daily target for a confirmed adult', () => {
    const preview = previewTarget(input)
    expect(preview.target).not.toBeNull()
    expect(preview.target!.kcal).toBeGreaterThanOrEqual(1500)
  })

  it('gives none to a non-adult', () => {
    expect(previewTarget({ ...input, adult: false }).target).toBeNull()
  })

  it('warns when the date needs more than 1 kg a week, even without a target', () => {
    const preview = previewTarget({ ...input, adult: false, targetDate: '2026-12-31' })
    expect(preview.tooFast).toBe(true)
    expect(preview.requiredKgPerWeek).toBeCloseTo(5, 5)
  })

  it('no warning for a gentle date', () => {
    expect(previewTarget({ ...input, targetDate: '2027-06-17' }).tooFast).toBe(false)
  })
})
