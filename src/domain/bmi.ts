/**
 * BMI and WHO/CDC bands (REPORT §9.2). Pure functions; classify on the UNROUNDED value.
 * Invalid input never turns into a body class: bmiOf returns NaN and bmiBand returns null, so a
 * missing height (mid-onboarding, bad import) can't render the heaviest avatar (REPORT §4.4).
 */

export type BmiBand = 'under-severe' | 'under' | 'healthy' | 'over' | 'obese1' | 'obese2' | 'obese3'

/** 'asian' = the WHO 2004 action points 23 / 27.5 / 32.5 / 37.5 (Profile.ethnicityCutoffs). */
export type BmiCutoffs = 'standard' | 'asian'

/** Band order, thinnest first. Index i is the band between BAND_BOUNDS[i-1] and BAND_BOUNDS[i]. */
export const BAND_ORDER: readonly BmiBand[] = Object.freeze([
  'under-severe',
  'under',
  'healthy',
  'over',
  'obese1',
  'obese2',
  'obese3',
] as const)

/** Lower edge of every band but the first. Underweight edges are the same under both cut-off sets. */
export const BAND_BOUNDS: Readonly<Record<BmiCutoffs, readonly number[]>> = Object.freeze({
  standard: Object.freeze([16, 18.5, 25, 30, 35, 40]),
  asian: Object.freeze([16, 18.5, 23, 27.5, 32.5, 37.5]),
})

export const UNDERWEIGHT_BMI = 18.5

/** Plausible adult ranges; anything outside is a typo or unit mix-up, not a body to draw. */
export const HEIGHT_CM_MIN = 50
export const HEIGHT_CM_MAX = 272
export const WEIGHT_KG_MIN = 20
export const WEIGHT_KG_MAX = 650

export const isPlausibleHeightCm = (cm: unknown): cm is number =>
  typeof cm === 'number' && Number.isFinite(cm) && cm >= HEIGHT_CM_MIN && cm <= HEIGHT_CM_MAX
export const isPlausibleKg = (kg: unknown): kg is number =>
  typeof kg === 'number' && Number.isFinite(kg) && kg >= WEIGHT_KG_MIN && kg <= WEIGHT_KG_MAX

export const cutoffsFor = (ethnicityCutoffs: boolean): BmiCutoffs => (ethnicityCutoffs ? 'asian' : 'standard')

/** BMI = kg / m². NaN for a missing, non-finite or implausible weight/height. Use it on the TREND weight. */
export function bmiOf(kg: number, heightCm: number): number {
  if (!isPlausibleKg(kg) || !isPlausibleHeightCm(heightCm)) return Number.NaN
  const m = heightCm / 100
  return kg / (m * m)
}

/** Index into BAND_ORDER (half-open at each lower edge), or -1 for a non-finite BMI. */
export function bandIndex(bmi: number, cutoffs: BmiCutoffs = 'standard'): number {
  if (!Number.isFinite(bmi)) return -1
  let index = 0
  for (const bound of BAND_BOUNDS[cutoffs]) {
    if (bmi >= bound) index++
  }
  return index
}

/** Half-open bands: <16, [16,18.5), [18.5,25), [25,30), [30,35), [35,40), >=40. Null when bmi isn't finite. */
export function bmiBand(bmi: number, cutoffs: BmiCutoffs = 'standard'): BmiBand | null {
  const index = bandIndex(bmi, cutoffs)
  return index < 0 ? null : (BAND_ORDER[index] ?? null)
}
