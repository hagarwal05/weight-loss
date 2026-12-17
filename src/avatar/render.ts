/**
 * Pure helpers shared by AvatarView, the lab and the PNG sheets: BMI -> shape BMI, the full set of
 * Figure args for one (bmi, m, look, settings), and the screen-reader description.
 */
import { fatness, NEUTRAL_BMI } from '@/domain/avatarScalars'
import type { BodyChanges, HealthStyle } from './config'
import type { FigureArgs } from './Figure'
import { clamp } from './lib/path'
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

export interface FigureInput {
  /** Real (trend) BMI: drives the health look. */
  bmi: number
  /** BMI the shape is drawn at; default = shapeBmiFor(bmi, 'on'). */
  shapeBmi?: number
  /** Final mood in [-1, 1]. */
  m: number
  look: ResolvedLook
  healthStyle: HealthStyle
  idPrefix: string
}

/** Everything the Figure needs, derived from plain numbers. Same input, same output. */
export function figureArgs(i: FigureInput): FigureArgs {
  const bmi = sanitizeBmi(i.bmi)
  const shape = sanitizeBmi(i.shapeBmi ?? bmi)
  return {
    bmi: shape,
    m: sanitizeMood(i.m),
    f: fatness(shape),
    vitality: vitality(bmi),
    filter: healthFilterValues(bmi, i.healthStyle),
    look: i.look,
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
