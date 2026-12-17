import { describe, expect, it } from 'vitest'
import {
  CALIBRATING_HINT,
  DISCLAIMERS,
  EATING_DISORDER_LINKS,
  UNDERWEIGHT_PROMPT,
  bmiRangeLabel,
  goalRefusalMessage,
  healthChip,
  projectionCaption,
  targetWarningMessage,
} from './copy'
import { BAND_ORDER } from './bmi'
import type { GoalRefusal } from './goal'

const everyString = (): string[] => [
  ...Object.values(DISCLAIMERS),
  UNDERWEIGHT_PROMPT.title,
  UNDERWEIGHT_PROMPT.body,
  ...BAND_ORDER.map((band) => healthChip(band).label ?? ''),
  ...(['below-healthy-bmi', 'invalid-weight', 'invalid-height', 'date-not-in-future'] as GoalRefusal[]).map((r) => goalRefusalMessage(r, '54 kg')),
  ...(['rate-capped', 'floor-applied', 'below-bmr'] as const).map(targetWarningMessage),
  CALIBRATING_HINT(3),
]

describe('copy', () => {
  it('never puts overweight/obese next to the avatar: chips use how the body feels', () => {
    const labels = BAND_ORDER.map((band) => healthChip(band).label)
    expect(labels).toEqual(['Low energy', 'Low energy', 'Feeling good', null, 'Carrying extra', 'Carrying extra', 'Carrying extra'])
    for (const label of labels) expect(label ?? '').not.toMatch(/overweight|obese|obesity|fat|underweight/i)
    expect(healthChip(null)).toEqual({ label: null, tone: null })
  })

  it('keeps range wording people-first and confined to the BMI sheet', () => {
    expect(bmiRangeLabel('obese2')).toBe('BMI in the obesity range (class 2)')
    expect(bmiRangeLabel(null)).toBe('BMI not available')
    for (const band of BAND_ORDER) expect(bmiRangeLabel(band)).not.toMatch(/\bobese person|\bthe obese\b|overweight person/i)
  })

  it('makes no diagnose / treat / cure claims anywhere (FDA general wellness)', () => {
    for (const text of everyString()) {
      expect(text).not.toMatch(/\b(diagnos(e|es|is) you|treat(s|ment)? (of )?(obesity|an eating disorder)|cure|detects? malnutrition)/i)
    }
    expect(DISCLAIMERS.bmi).toContain('screening number, not a diagnosis')
    expect(DISCLAIMERS.wellness).toContain('not medical advice')
    expect(DISCLAIMERS.avatar).toContain('not a medical assessment')
    expect(DISCLAIMERS.calorieTarget).toMatch(/1,200.*1,500/)
  })

  it('contains no emoji and no shaming words', () => {
    for (const text of everyString()) {
      expect(text).not.toMatch(/\p{Extended_Pictographic}/u)
      expect(text).not.toMatch(/\b(lazy|failure|cheat|guilty|bad day)\b/i)
      expect(text.replace(/body fat/gi, '')).not.toMatch(/\bfat\b/i) // "body fat" is the CDC's own wording
    }
  })

  it('the underweight prompt points to a GP and https help links only', () => {
    expect(UNDERWEIGHT_PROMPT.body).toMatch(/GP/)
    expect(UNDERWEIGHT_PROMPT.body).toMatch(/healthcare professional/)
    expect(EATING_DISORDER_LINKS.length).toBeGreaterThanOrEqual(2)
    for (const link of EATING_DISORDER_LINKS) {
      expect(new URL(link.url).protocol).toBe('https:')
      expect(link.label.length).toBeGreaterThan(3)
    }
    expect(Object.isFrozen(EATING_DISORDER_LINKS)).toBe(true)
  })

  it('refusal copy names the lowest allowed goal only when it is known', () => {
    expect(goalRefusalMessage('below-healthy-bmi', '54 kg')).toContain('54 kg')
    expect(goalRefusalMessage('below-healthy-bmi')).not.toContain('undefined')
  })

  it('has a caption for every projection status, and "at your current pace" for a date', () => {
    expect(projectionCaption({ status: 'ok', days: 10, date: '2027-01-01', ratePerWeekKg: -0.5 })).toBe('At your current pace')
    for (const status of ['reached', 'not-enough-data', 'stale', 'wrong-direction', 'too-slow', 'too-far'] as const) {
      expect(projectionCaption({ status })).toMatch(/\S/)
    }
  })

  it('counts down the calibration readings with correct plurals', () => {
    expect(CALIBRATING_HINT(6)).toContain('1 more weigh-in ')
    expect(CALIBRATING_HINT(3)).toContain('4 more weigh-ins')
    expect(CALIBRATING_HINT(9)).toContain('0 more')
  })
})
