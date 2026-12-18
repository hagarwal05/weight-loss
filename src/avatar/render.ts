/**
 * Pure helpers shared by AvatarView, the lab and the PNG sheets: BMI -> shape BMI, the full set of
 * Figure args for one (bmi, m, look, settings), and the screen-reader description.
 */
import { fatness, NEUTRAL_BMI } from '@/domain/avatarScalars'
import { UNDERWEIGHT_BMI } from '@/domain/bmi'
import type { BodyChanges, HealthStyle } from './config'
import type { FigureArgs } from './Figure'
import { clamp, smoothstep } from './lib/path'
import type { ResolvedLook } from './palettes'
import { healthFilterValues, vitality } from './vitality'

/** A finite BMI inside a range the art can express; anything else (NaN, missing height) is neutral. */
export const sanitizeBmi = (bmi: number): number => (Number.isFinite(bmi) ? clamp(bmi, 10, 70) : NEUTRAL_BMI)

/** Mood is final upstream, but a NaN here would poison every path and transform, so it is made safe. */
export const sanitizeMood = (m: number): number => (Number.isFinite(m) ? clamp(m, -1, 1) : 0)

/**
 * The BMI the BODY SHAPE is drawn at (settings.bodyChanges). Only the shape follows it: vitality cues
 * (tint, blush, sweat, slump, tired) and all safety behaviour read the REAL BMI so "Low energy" is
 * never hidden.
 */
export function shapeBmiFor(bmiIn: number, bodyChanges: BodyChanges): number {
  const bmi = sanitizeBmi(bmiIn)
  if (bodyChanges === 'off') return 25
  if (bodyChanges === 'subtle') return 25 + (bmi - 25) * 0.4
  return bmi
}

/** Real BMI at which the user's own body tweaks (Build, Shoulders, Hips) are fully applied. */
export const TWEAK_FULL_BMI = 21

/**
 * How much of the user's body tweaks (Build, Shoulders, Hips) is applied, in [0, 1]. ONE gate, read
 * from ONE signal, so the editor, the Home figure and the safety prompt always agree:
 *  - 0 in the low range: `lowRange` is the app's debounced underweight flag (params.underweight, which
 *    holds a few days past the line) OR the real BMI itself is under 18.5. The figure is then never
 *    exaggerated and never hidden (REPORT §4.4).
 *  - rising smoothly from 0 at 18.5 to 1 at TWEAK_FULL_BMI, so crossing the line is not a step: the
 *    domain moves the drawn weight by at most 0.02 f a day, and a tweak must not outrun that.
 */
export function tweakGate(bmiIn: number, lowRange = false): number {
  const bmi = sanitizeBmi(bmiIn)
  if (lowRange || bmi < UNDERWEIGHT_BMI) return 0
  return smoothstep(UNDERWEIGHT_BMI, TWEAK_FULL_BMI, bmi)
}

/**
 * The BMI the shape is drawn at once the user's "Build" nudge is added (SHAPE ONLY; every health cue
 * keeps reading the real BMI). Binding safety rules:
 *  (a) the nudge is gated by tweakGate: ignored in the low range, faded in above it;
 *  (b) it never takes the shape below 18.5, so a healthy-weight user is never drawn underweight,
 *      however slim they ask the avatar to look.
 */
export function calibratedShapeBmi(bmiIn: number, bodyChanges: BodyChanges, build: number, lowRange = false): number {
  const base = shapeBmiFor(bmiIn, bodyChanges)
  const nudge = (Number.isFinite(build) ? build : 0) * tweakGate(bmiIn, lowRange)
  if (nudge === 0) return base
  return sanitizeBmi(Math.max(UNDERWEIGHT_BMI, base + nudge))
}

/**
 * Narrowing (a negative Shoulders / Hips) is limited until the SHAPE is well clear of the line: the
 * figure may never be narrower than the default 18.5 figure. Measured on all three bases with both
 * sliders at -1: shape 20 allows a quarter of the slider, 22 about 0.6, 24 about 0.8, 26 all of it;
 * this curve stays under every one of those (render.test.ts sweeps it).
 */
export const NARROW_FULL_BMI = 27

/**
 * A Shoulders / Hips slider value as it is actually drawn: the same gate as Build (tweakGate: off in
 * the low range, faded in above it) and, when narrowing, the cap above. Widening is only gated.
 */
export function appliedFrame(value: number, bmiIn: number, shapeBmi: number, lowRange = false): number {
  const gate = tweakGate(bmiIn, lowRange)
  const room = value < 0 ? smoothstep(UNDERWEIGHT_BMI, NARROW_FULL_BMI, sanitizeBmi(shapeBmi)) : 1
  // Rounded so the warp cache and the memoised body layers see few distinct values while the BMI morphs; `|| 0` drops -0.
  return Math.round(value * gate * room * 1000) / 1000 || 0
}

export interface FigureInput {
  /** Real (trend) BMI: drives the health look. */
  bmi: number
  /** BMI the shape is drawn at; default = calibratedShapeBmi(bmi, 'on', look.build, lowRange). */
  shapeBmi?: number
  /** The app's debounced underweight flag (params.underweight); a real BMI under 18.5 counts either way. */
  lowRange?: boolean
  /** Final mood in [-1, 1]. */
  m: number
  look: ResolvedLook
  healthStyle: HealthStyle
  idPrefix: string
}

/** Everything the Figure needs, derived from plain numbers. Same input, same output. */
export function figureArgs(i: FigureInput): FigureArgs {
  const bmi = sanitizeBmi(i.bmi)
  const shape = sanitizeBmi(i.shapeBmi ?? calibratedShapeBmi(bmi, 'on', i.look.build, i.lowRange))
  return {
    bmi: shape,
    m: sanitizeMood(i.m),
    f: fatness(shape),
    vitality: vitality(bmi),
    filter: healthFilterValues(bmi, i.healthStyle),
    // The body layers only ever see the proportions that are actually drawn (see appliedFrame).
    look: { ...i.look, shoulders: appliedFrame(i.look.shoulders, bmi, shape, i.lowRange), hips: appliedFrame(i.look.hips, bmi, shape, i.lowRange) },
    healthStyle: i.healthStyle,
    bodyBase: i.look.bodyBase,
    idPrefix: i.idPrefix,
  }
}

/**
 * The accessible name, e.g. "Your avatar, looking tired and a little glum". People-first wording
 * only: it never says overweight/obese and never names a BMI (REPORT §4.4, §8.8).
 */
export function describeAvatar(bmiIn: number, mIn: number): string {
  const m = sanitizeMood(mIn)
  const v = vitality(sanitizeBmi(bmiIn))
  const energy =
    v.band === 'under' || v.band === 'under-severe'
      ? ['tired']
      : v.band === 'obese1' || v.band === 'obese2' || v.band === 'obese3'
        ? ['warm', 'a little tired']
        : ['well']
  const mood = m <= -0.6 ? 'glum' : m <= -0.2 ? 'a little glum' : m < 0.2 ? 'calm' : m < 0.6 ? 'a little happy' : 'happy'
  const parts = [...energy, mood]
  const last = parts.pop()
  return `Your avatar, looking ${parts.length ? `${parts.join(', ')} and ` : ''}${last}`
}
