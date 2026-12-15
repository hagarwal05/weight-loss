/**
 * Avatar scalars from BMI (REPORT §4.2) and the D1 "vitality" health look (REPORT §4.4).
 *
 * Everything here is a pure function of the (trend) BMI. Mood `m` is computed by the app from the
 * weight trend and is passed straight through to styles, so it is not derived here.
 */
import React from 'react'
import { clamp, piecewiseNumber, type ValueKeyframe } from './path'

const kf = (pairs: [number, number][]): ValueKeyframe<number>[] => pairs.map(([bmi, v]) => ({ bmi, v }))

/** Fatness f ∈ [0, 1]. REPORT §4.2 anchors, piecewise-linear, clamped outside 15–45. */
export const F_ANCHORS: ValueKeyframe<number>[] = kf([
  [15, 0.0],
  [18.5, 0.15],
  [22, 0.35],
  [25, 0.5],
  [30, 0.65],
  [35, 0.8],
  [40, 0.9],
  [45, 1.0],
])

/**
 * Health h ∈ [−1, 1]. REPORT §4.2: "−1 at ≤16, ramp to 0 at 18.5–25, +0.2 at 25–30, +0.5 at
 * 30–35, +0.8 at 35–40, +1 at ≥40". Implemented as the continuous piecewise-linear function
 * that meets every stated value: −1 for BMI ≤ 16, 0 on [18.5, 25], each obese band's value at the
 * band centre (27.5 → 0.2, 32.5 → 0.5, 37.5 → 0.8) and +1 for BMI ≥ 40.
 */
export const H_ANCHORS: ValueKeyframe<number>[] = kf([
  [16, -1],
  [18.5, 0],
  [25, 0],
  [27.5, 0.2],
  [32.5, 0.5],
  [37.5, 0.8],
  [40, 1],
])

export const f = (bmi: number): number => clamp(piecewiseNumber(F_ANCHORS, bmi), 0, 1)
export const h = (bmi: number): number => clamp(piecewiseNumber(H_ANCHORS, bmi), -1, 1)

export type BmiBand = 'under-severe' | 'under' | 'healthy' | 'over' | 'obese1' | 'obese2' | 'obese3'

/** WHO/CDC bands, half-open, on the unrounded value. (`under-severe` = WHO severe thinness.) */
export function bmiBand(bmi: number): BmiBand {
  if (bmi < 16) return 'under-severe'
  if (bmi < 18.5) return 'under'
  if (bmi < 25) return 'healthy'
  if (bmi < 30) return 'over'
  if (bmi < 35) return 'obese1'
  if (bmi < 40) return 'obese2'
  return 'obese3'
}

/**
 * The D1 default "vitality" look. All cues are 0 in the healthy band (18.5–25) and rise
 * symmetrically in intensity towards both extremes, so thin never reads as "better".
 */
export interface Vitality {
  /** Fraction of saturation removed from skin, 0–0.45 (underweight). */
  desaturate: number
  /** Cool grey-blue shift of skin, 0–1 (underweight; 1 = BMI ≤ 16). */
  coolShift: number
  /** Warm flush, 0–1 (BMI > 25). Drives cheek blush and a slight red/saturation lift of skin. */
  flush: number
  /** Perspiration highlights, 0–1 (BMI > 30). */
  sweat: number
  /** Posture slump, 0–1 (mostly underweight; a little at BMI ≥ 40 as a fatigue cue). */
  slump: number
  /** Tired eyes (under-eye shading, heavier lids), 0–1 (both extremes). */
  tired: number
  /** WHO/CDC band. */
  band: BmiBand
  /** State chip text (colour is never the only cue). null = no chip. */
  chip: string | null
}

/*
 * REPORT §4.4 table → keyframes.
 *   < 16      saturate −45 %, cool grey-blue shift, slump, tired eyes          (all at full)
 *   16–18.5   ramp −45 % → −15 % desaturation + cool shift                      (fades to 0 by 18.5)
 *   18.5–25   neutral                                                           (all 0)
 *   25–30     subtle rosier cheeks (+5 % sat, +4° toward red)                   flush ≈ 0.25
 *   30–35     flushed (+10 % sat), faint perspiration, heavier breathing        flush ≈ 0.5, sweat ≈ 0.35
 *   35–40     stronger flush, darker under-eye                                  flush ≈ 0.75, tired ≈ 0.5
 *   ≥ 40      maximum flush + fatigue cues                                      all ≈ 1
 * The table's −15 % at the top of the underweight band would jump to 0 at 18.5; it is faded to 0
 * over 18.25–18.5 instead so the look stays continuous while animating (the app adds 0.2-BMI
 * hysteresis on band changes anyway).
 */
const DESAT = kf([[16, 0.45], [18.25, 0.15], [18.5, 0]])
const COOL = kf([[16, 1], [18.25, 0.33], [18.5, 0]])
const FLUSH = kf([[25, 0], [27.5, 0.25], [32.5, 0.5], [37.5, 0.75], [40, 1]])
const SWEAT = kf([[30, 0], [32.5, 0.35], [37.5, 0.65], [40, 1]])
const SLUMP = kf([[16, 1], [18.25, 0.33], [18.5, 0], [37.5, 0], [40, 0.2]])
const TIRED = kf([[16, 1], [18.25, 0.33], [18.5, 0], [35, 0], [37.5, 0.5], [40, 1]])

export function vitality(bmi: number): Vitality {
  const band = bmiBand(bmi)
  const chip =
    band === 'under-severe' || band === 'under'
      ? 'Low energy'
      : band === 'healthy'
        ? 'Feeling good'
        : band === 'over'
          ? null
          : 'Carrying extra'
  return {
    desaturate: piecewiseNumber(DESAT, bmi),
    coolShift: piecewiseNumber(COOL, bmi),
    flush: piecewiseNumber(FLUSH, bmi),
    sweat: piecewiseNumber(SWEAT, bmi),
    slump: piecewiseNumber(SLUMP, bmi),
    tired: piecewiseNumber(TIRED, bmi),
    band,
    chip,
  }
}

// ---------------------------------------------------------------------------------------------
// Health filter (SVG primitives only: resvg and iOS Safari both support feColorMatrix; resvg
// ignores CSS filter functions such as `filter: saturate()`)
// ---------------------------------------------------------------------------------------------

export interface HealthFilterOptions {
  /** 'vitality' (D1 default) or 'literal' (the opt-in sepia "jaundiced" toggle, REPORT §4.4). */
  mode?: 'vitality' | 'literal'
}

const r4 = (x: number) => Math.round(x * 10000) / 10000

/** Numbers that make up the filter, exposed for tests / debugging. */
export function healthFilterValues(bmi: number, opts: HealthFilterOptions = {}) {
  const v = vitality(bmi)
  if (opts.mode === 'literal' && bmi >= 25) {
    // §4.4 literal column: sepia 0.3 → 0.6 with saturate/hue-rotate.
    const sepia = piecewiseNumber(kf([[25, 0.3], [30, 0.4], [35, 0.5], [40, 0.6]]), bmi)
    const hue = piecewiseNumber(kf([[30, 0], [35, 10], [40, 20]]), bmi)
    const saturate = piecewiseNumber(kf([[30, 1], [35, 1.2], [40, 1.2]]), bmi)
    return { saturate, hueRotate: hue, matrix: sepiaMatrix(sepia), vitality: v }
  }
  // Underweight: lose saturation, then a cool grey-blue gain matrix with slight dimming.
  // Overweight: up to +12 % saturation and up to 6° hue rotation toward red, plus a small red gain.
  const c = v.coolShift
  const fl = v.flush
  const saturate = 1 - v.desaturate + 0.12 * fl
  const hueRotate = -6 * fl
  // prettier-ignore
  const matrix = [
    1 - 0.08 * c + 0.03 * fl, 0, 0, 0, 0,
    0, 1 - 0.03 * c - 0.01 * fl, 0, 0, 0,
    0, 0, 1 + 0.06 * c - 0.03 * fl, 0, 0.035 * c,
    0, 0, 0, 1, 0,
  ]
  return { saturate, hueRotate, matrix, vitality: v }
}

function sepiaMatrix(a: number): number[] {
  // W3C Filter Effects sepia(a) matrix.
  // prettier-ignore
  return [
    0.393 + 0.607 * (1 - a), 0.769 - 0.769 * (1 - a), 0.189 - 0.189 * (1 - a), 0, 0,
    0.349 - 0.349 * (1 - a), 0.686 + 0.314 * (1 - a), 0.168 - 0.168 * (1 - a), 0, 0,
    0.272 - 0.272 * (1 - a), 0.534 - 0.534 * (1 - a), 0.131 + 0.869 * (1 - a), 0, 0,
    0, 0, 0, 1, 0,
  ]
}

/**
 * Returns an SVG <filter id={id}> to put in a <defs>. Apply it to skin only, e.g. by passing
 * `skinFilterId={id}` to <BeanHead> and wrapping body skin in <g filter={`url(#${id})`}>.
 * In the healthy band it is an identity filter, so the reference always resolves.
 */
export function healthFilter(id: string, bmi: number, opts: HealthFilterOptions = {}): React.ReactElement {
  const { saturate, hueRotate, matrix } = healthFilterValues(bmi, opts)
  return React.createElement(
    'filter',
    {
      id,
      x: '-20%',
      y: '-20%',
      width: '140%',
      height: '140%',
      colorInterpolationFilters: 'sRGB',
    },
    React.createElement('feColorMatrix', { type: 'saturate', values: String(r4(saturate)) }),
    React.createElement('feColorMatrix', { type: 'hueRotate', values: String(r4(hueRotate)) }),
    React.createElement('feColorMatrix', { type: 'matrix', values: matrix.map(r4).join(' ') }),
  )
}
