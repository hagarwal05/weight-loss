/**
 * BMI and WHO/CDC bands (REPORT §9.2). Pure functions; classify on the UNROUNDED value.
 * The domain builder extends this file (hysteresis, ethnicity cut-offs, copy helpers) and adds
 * tests; keep these two exports and their signatures stable.
 */

export type BmiBand = 'under-severe' | 'under' | 'healthy' | 'over' | 'obese1' | 'obese2' | 'obese3'

/** BMI = kg / m². Computed by callers on the TREND weight, not the raw reading. */
export function bmiOf(kg: number, heightCm: number): number {
  const m = heightCm / 100
  return kg / (m * m)
}

/** Half-open WHO/CDC adult bands: <16, [16,18.5), [18.5,25), [25,30), [30,35), [35,40), >=40. */
export function bmiBand(bmi: number): BmiBand {
  if (bmi < 16) return 'under-severe'
  if (bmi < 18.5) return 'under'
  if (bmi < 25) return 'healthy'
  if (bmi < 30) return 'over'
  if (bmi < 35) return 'obese1'
  if (bmi < 40) return 'obese2'
  return 'obese3'
}
