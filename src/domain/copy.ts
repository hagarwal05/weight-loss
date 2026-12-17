/**
 * User-facing wording for the domain rules (REPORT §4.4, §8.8, §9.7). General-wellness claims only
 * (FDA Jan 2026): never "diagnose", "treat obesity" or "treat an eating disorder". People-first,
 * and never "overweight" / "obese" next to the avatar: chips say how the body might feel; the
 * BMI-range wording belongs in the BMI detail sheet only.
 */
import { type BmiBand, WEIGHT_KG_MAX, WEIGHT_KG_MIN } from './bmi'
import type { GoalProjection, GoalRefusal } from './goal'
import type { TargetWarning } from './energy'
import { kgToLb } from './units'

const MIN_LB = Math.ceil(kgToLb(WEIGHT_KG_MIN))
const MAX_LB = Math.floor(kgToLb(WEIGHT_KG_MAX))

export interface HelpLink {
  label: string
  url: string
}

/** Both returned HTTP 200 when checked 2026-12-16; recheck before shipping, pages move. */
export const EATING_DISORDER_LINKS: readonly HelpLink[] = Object.freeze([
  Object.freeze({
    label: 'NHS: eating disorders',
    url: 'https://www.nhs.uk/mental-health/feelings-symptoms-behaviours/behaviours/eating-disorders/',
  }),
  Object.freeze({ label: 'Beat (UK eating disorder charity)', url: 'https://www.beateatingdisorders.org.uk/' }),
])

export const BODY_BMI_LIMITS_NOTE =
  'BMI is a screening number, not a diagnosis. It does not measure body fat directly and can misclassify muscular, older, or some ethnic groups. Lower cut-offs (23 and 27.5) may apply to some backgrounds.'

export const DISCLAIMERS = Object.freeze({
  wellness:
    'This app is for general wellness and is not medical advice. It is intended for adults 18+ who are not pregnant or breastfeeding. Talk to a healthcare provider before starting a weight-loss plan, especially if you have a medical condition, take medication, or have a history of disordered eating.',
  bmi: BODY_BMI_LIMITS_NOTE,
  calorieTarget:
    'Estimated from the Mifflin-St Jeor equation, about plus or minus 10 %. Targets below 1,200 (women) or 1,500 (men) kcal a day, or faster than 1 kg (2 lb) a week, are not recommended without medical supervision.',
  projection: 'Projection assumes your recent trend continues; real weight loss slows over time.',
  aiEstimate: 'Calorie estimates from photos or text are rough, often off by 20 to 50 %. Treat them as a guide.',
  avatar: 'Your avatar reflects BMI range and trend direction only; it is not a medical assessment.',
})

export const UNDERWEIGHT_PROMPT = Object.freeze({
  title: 'Your trend is in the low range',
  body:
    "Your weight trend is below the usual healthy range, so the app won't cheer on further loss. If you've lost weight suddenly or without changing your diet or exercise, or you use control of food to cope, please speak to a GP or another healthcare professional. You deserve support.",
  links: EATING_DISORDER_LINKS,
})

export const CALIBRATING_LABEL = 'Calibrating'
export const CALIBRATING_HINT = (readings: number): string =>
  `Log ${Math.max(0, 7 - readings)} more weigh-in${7 - readings === 1 ? '' : 's'} and your avatar will start reacting to your trend.`

export const LOGGED_REACTION_LINE = 'Logged. Nice work showing up.'

export type ChipTone = 'low-energy' | 'good' | 'extra' | null

export interface HealthChip {
  /** Text shown with the icon; colour is never the only cue. Null = no chip. */
  label: string | null
  tone: ChipTone
}

/** Avatar chip (REPORT §4.4). No BMI-category words here. */
export function healthChip(band: BmiBand | null): HealthChip {
  switch (band) {
    case 'under-severe':
    case 'under':
      return { label: 'Low energy', tone: 'low-energy' }
    case 'healthy':
      return { label: 'Feeling good', tone: 'good' }
    case 'over':
      return { label: null, tone: null }
    case 'obese1':
    case 'obese2':
    case 'obese3':
      return { label: 'Carrying extra', tone: 'extra' }
    default:
      return { label: null, tone: null }
  }
}

/** People-first range wording for the BMI detail sheet only (never next to the avatar). */
export function bmiRangeLabel(band: BmiBand | null): string {
  switch (band) {
    case 'under-severe':
      return 'BMI in the severely low range'
    case 'under':
      return 'BMI in the low range'
    case 'healthy':
      return 'BMI in the healthy range'
    case 'over':
      return 'BMI in the higher range'
    case 'obese1':
      return 'BMI in the obesity range (class 1)'
    case 'obese2':
      return 'BMI in the obesity range (class 2)'
    case 'obese3':
      return 'BMI in the obesity range (class 3)'
    default:
      return 'BMI not available'
  }
}

export function goalRefusalMessage(reason: GoalRefusal, minKgDisplay?: string): string {
  switch (reason) {
    case 'below-healthy-bmi':
      return minKgDisplay
        ? `That goal would put your BMI below the healthy range, so the app can't set it. The lowest goal it will set for your height is ${minKgDisplay}.`
        : "That goal would put your BMI below the healthy range, so the app can't set it."
    case 'invalid-weight':
      return `Enter a goal weight between ${WEIGHT_KG_MIN} and ${WEIGHT_KG_MAX} kg (${MIN_LB} and ${MAX_LB.toLocaleString('en-US')} lb).`
    case 'invalid-height':
      return 'Add your height in your profile first.'
    case 'date-not-in-future':
      return 'Pick a target date after today, or leave it open.'
  }
}

export function targetWarningMessage(warning: TargetWarning): string {
  switch (warning) {
    case 'rate-capped':
      return 'That date needs more than 1 kg (2 lb) a week, so the plan is capped at 1 kg a week. A later date is safer.'
    case 'floor-applied':
      return 'Your target was raised to a minimum daily amount. Eating less than that is not recommended without medical supervision.'
    case 'below-bmr':
      return 'This target is below your estimated resting energy use. Check with a healthcare provider before eating this little.'
    case 'no-estimate':
      return 'Add your height, weight and activity level to get a daily target. Until then this is a minimum, not a plan.'
  }
}

export function projectionCaption(projection: GoalProjection): string | null {
  switch (projection.status) {
    case 'ok':
      return 'At your current pace'
    case 'reached':
      return "You're within your maintenance range"
    case 'not-enough-data':
      return 'A goal date appears after 14 weigh-ins'
    case 'stale':
      return 'Log a new weigh-in to refresh your goal date'
    case 'wrong-direction':
      return 'Your trend is heading away from your goal right now'
    case 'too-slow':
      return 'Your trend is too flat to project a date'
    case 'too-far':
      return 'More than 5 years away at this pace'
  }
}
