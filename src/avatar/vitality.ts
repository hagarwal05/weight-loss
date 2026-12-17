/**
 * The D1 "vitality" health look (REPORT §4.4) and its opt-in "literal" sepia alternative.
 *
 * Everything here is a pure function of the REAL (trend) BMI: the body-shape setting never feeds it,
 * so the "Low energy" signal can not be hidden. Colour is never the only cue: the chip text/icon and
 * posture come from the domain layer and the UI; this module exposes the numbers they read.
 *
 * Fatness f and health h live in @/domain/avatarScalars; the band classifier in @/domain/bmi.
 */
import { createElement, type ReactElement } from 'react'
import type { HealthStyle } from './config'
import { bmiBand, type BmiBand } from '@/domain/bmi'
import { clamp, lerp, piecewiseNumber, smoothstep, type ValueKeyframe } from './lib/path'

const kf = (pairs: readonly (readonly [number, number])[]): ValueKeyframe<number>[] => pairs.map(([bmi, v]) => ({ bmi, v }))

/**
 * All cues are 0 in the healthy band (18.5-25) and rise symmetrically in intensity towards both
 * extremes, so thin never reads as "better".
 */
export interface Vitality {
  /** Fraction of saturation removed from skin, 0-0.45 (underweight). */
  desaturate: number
  /** Cool grey-blue shift of skin, 0-1 (underweight; 1 = BMI <= 16). */
  coolShift: number
  /** Warm flush, 0-1 (BMI > 25). Drives cheek blush and a slight red/saturation lift of skin. */
  flush: number
  /** Perspiration highlights, 0-1 (BMI > 30). */
  sweat: number
  /** Posture slump, 0-1 (mostly underweight; a little at BMI >= 40 as a fatigue cue). */
  slump: number
  /** Tired eyes (under-eye shading, heavier lids), 0-1 (both extremes). */
  tired: number
  /** WHO/CDC band of the real BMI; null when the BMI is not a finite number (every cue is then 0). */
  band: BmiBand | null
  /** Idle breathing: amplitude multiplier (1 = the baseline) and cycle length in seconds. */
  breath: { amp: number; period: number }
}

/*
 * REPORT §4.4 table -> keyframes (band minimums are added below).
 *   < 16      saturate -45 %, cool grey-blue shift, slump, tired eyes          (all at full)
 *   16-18.5   ramp -45 % -> -15 % desaturation + cool shift                      (fades to 0 by 18.5)
 *   18.5-25   neutral                                                           (all 0)
 *   25-30     subtle rosier cheeks (+5 % sat, +4 deg toward red)                flush ~ 0.25
 *   30-35     flushed (+10 % sat), faint perspiration, heavier breathing        flush ~ 0.5, sweat ~ 0.35
 *   35-40     stronger flush, darker under-eye                                  flush ~ 0.75, tired ~ 0.5
 *   >= 40     maximum flush + fatigue cues                                      all ~ 1
 * The table's -15 % at the top of the underweight band would jump to 0 at 18.5; the keyframes fade
 * it over 18.25-18.5 and the band minimum below holds it up to the edge.
 */
const DESAT = kf([[16, 0.45], [18.25, 0.15], [18.5, 0]])
const COOL = kf([[16, 1], [18.25, 0.33], [18.5, 0]])
const FLUSH = kf([[25, 0], [27.5, 0.25], [32.5, 0.5], [37.5, 0.75], [40, 1]])
const SWEAT = kf([[30, 0], [32.5, 0.35], [37.5, 0.65], [40, 1]])
const SLUMP = kf([[16, 1], [18.25, 0.33], [18.5, 0], [37.5, 0], [40, 0.2]])
const TIRED = kf([[16, 1], [18.25, 0.33], [18.5, 0], [35, 0], [37.5, 0.5], [40, 1]])
/** Heavier at the top (REPORT §4.4: "slightly heavier breathing"), shallower and slower when under. */
const BREATH_AMP = kf([[16, 0.7], [18.5, 1], [25, 1], [30, 1.3], [35, 1.6], [40, 1.9]])
/** Slow idle at both extremes (REPORT §4.4). */
const BREATH_PERIOD = kf([[16, 5.2], [18.5, 4], [35, 4], [40, 4.7]])

/**
 * Band minimums (REPORT §4.4 table, noted in domain/avatarScalars.ts): every BMI below 18.5 shows at
 * least the table's -15 % desaturation, and 25-30 at least a faint flush, so a band the chip names
 * is never visually identical to the healthy one. They ease in over 0.1 BMI at the band edge so a
 * body animating across it does not pop.
 */
const UNDER_FLOOR = { desaturate: 0.15, coolShift: 0.33, slump: 0.2, tired: 0.2 }
const OVER_FLUSH_FLOOR = 0.15
const EDGE = 0.1
const underWeight = (bmi: number): number => 1 - smoothstep(18.5, 18.5 + EDGE, bmi)
const overWeight = (bmi: number): number => smoothstep(25, 25 + EDGE, bmi) * (1 - smoothstep(30, 30 + EDGE, bmi))

export function vitality(bmiIn: number): Vitality {
  const band = bmiBand(bmiIn)
  // Piecewise clamps NaN to the LAST keyframe (the heaviest look); bad input must read as neutral.
  const bmi = Number.isFinite(bmiIn) ? bmiIn : 22
  const under = underWeight(bmi)
  return {
    desaturate: Math.max(piecewiseNumber(DESAT, bmi), UNDER_FLOOR.desaturate * under),
    coolShift: Math.max(piecewiseNumber(COOL, bmi), UNDER_FLOOR.coolShift * under),
    flush: Math.max(piecewiseNumber(FLUSH, bmi), OVER_FLUSH_FLOOR * overWeight(bmi)),
    sweat: piecewiseNumber(SWEAT, bmi),
    slump: Math.max(piecewiseNumber(SLUMP, bmi), UNDER_FLOOR.slump * under),
    tired: Math.max(piecewiseNumber(TIRED, bmi), UNDER_FLOOR.tired * under),
    band,
    breath: { amp: piecewiseNumber(BREATH_AMP, bmi), period: piecewiseNumber(BREATH_PERIOD, bmi) },
  }
}

// ---------------------------------------------------------------------------------------------
// Face cues
// ---------------------------------------------------------------------------------------------

export interface FaceCues {
  blush: number
  sweat: number
  tired: number
}

/**
 * Head props derived from vitality. The strengths are matched so a glance at BMI 17 and BMI 40
 * reads as comparable "something is off" (CRITIQUE-true-proportions items 2 and 3): the BMI 40
 * flush is warm rather than mortified, ONE clearly visible sweat drop (the head fades it in over
 * sweat 0 - 0.25), and tired eyes at about two thirds of the underweight strength. Underweight tired
 * eyes are capped at 0.75 on neutral/smile so a neutral face does not read as a scowl.
 *
 * 'literal' replaces the warm flush with the sepia tint (applied by the filter), keeping the
 * non-colour cues (sweat, tired eyes, posture).
 */
export function faceCues(v: Vitality, m: number, style: HealthStyle = 'vitality'): FaceCues {
  // Underweight tired is told apart by the cool shift (only underweight has one), not the band, so
  // it stays continuous while the BMI animates across a band edge.
  const underShare = clamp(v.coolShift * 3, 0, 1)
  const tiredCap = 1 - 0.25 * smoothstep(-0.5, 0, m)
  const tiredUnder = Math.min(v.tired, tiredCap)
  return {
    blush: style === 'literal' ? 0 : 0.75 * v.flush,
    sweat: 0.22 * v.sweat,
    tired: lerp(0.65 * v.tired, tiredUnder, underShare),
  }
}

/**
 * Face fullness from FATNESS (of the shape being shown). The shared jowl turns boxy near 1, so it
 * is capped at 0.58 and the rest of the double-chin mass is carried by the wider neck and collar.
 */
export const faceFullnessFor = (f: number): number => 0.58 * clamp((f - 0.42) / 0.48, 0, 1)

// ---------------------------------------------------------------------------------------------
// Health filter (SVG primitives only: resvg and iOS Safari both support feColorMatrix; resvg
// ignores CSS filter functions such as `filter: saturate()`)
// ---------------------------------------------------------------------------------------------

export interface HealthFilterValues {
  /** Informational: the saturate() factor folded into `matrix`. */
  saturate: number
  /** Informational: the hue rotation (degrees) folded into `matrix`. */
  hueRotate: number
  /** The whole filter as ONE 4x5 colour matrix, row-major (20 numbers). */
  matrix: number[]
}

const SEPIA = kf([[25, 0], [26, 0.3], [30, 0.4], [35, 0.5], [40, 0.6]])
const LITERAL_HUE = kf([[30, 0], [35, 10], [40, 20]])
const LITERAL_SAT = kf([[30, 1], [35, 1.2], [40, 1.2]])

/** 4x5 colour matrices, row-major. `compose(a, b, c)` applies a first, then b, then c. */
type Mat = readonly number[]
const IDENTITY_MATRIX: Mat = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0]

function mul(second: Mat, first: Mat): number[] {
  const out: number[] = []
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 5; c++) {
      let sum = c === 4 ? (second[r * 5 + 4] ?? 0) : 0
      for (let k = 0; k < 4; k++) sum += (second[r * 5 + k] ?? 0) * (first[k * 5 + c] ?? 0)
      out.push(sum)
    }
  }
  return out
}
const compose = (...steps: Mat[]): number[] => steps.reduce<number[]>((acc, m) => mul(m, acc), [...IDENTITY_MATRIX])

/** W3C Filter Effects saturate(s) / hueRotate(deg) / sepia(a). */
const saturateMatrix = (s: number): Mat => [
  0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s, 0, 0,
  0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s, 0, 0,
  0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s, 0, 0,
  0, 0, 0, 1, 0,
]
function hueMatrix(deg: number): Mat {
  const a = (deg * Math.PI) / 180
  const c = Math.cos(a)
  const s = Math.sin(a)
  return [
    0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928, 0, 0,
    0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283, 0, 0,
    0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072, 0, 0,
    0, 0, 0, 1, 0,
  ]
}
function sepiaMatrix(a: number): Mat {
  const k = 1 - a
  return [
    0.393 + 0.607 * k, 0.769 - 0.769 * k, 0.189 - 0.189 * k, 0, 0,
    0.349 - 0.349 * k, 0.686 + 0.314 * k, 0.168 - 0.168 * k, 0, 0,
    0.272 - 0.272 * k, 0.534 - 0.534 * k, 0.131 + 0.869 * k, 0, 0,
    0, 0, 0, 1, 0,
  ]
}

/**
 * The numbers behind the skin filter, exposed for tests and the lab.
 *  - 'vitality' (D1 default): underweight loses saturation and gains a cool grey-blue gain;
 *    overweight gains up to +12 % saturation and 6 deg of hue towards red.
 *  - 'literal' (opt-in): identical up to BMI 25 (the underweight "Low energy" cue is never hidden and
 *    18.5 - 25 is the identity), then a sepia ramp from BMI 25 (sepia 0.3 at 26 rising to 0.6 at 40)
 *    with hue and saturation per REPORT §4.4, composed in the table's CSS order: sepia, saturate, hue.
 *
 * Everything is folded into ONE feColorMatrix: three chained primitives per skin group are what
 * costs time on iOS, and there are a dozen skin groups per figure.
 */
export function healthFilterValues(bmi: number, mode: HealthStyle = 'vitality'): HealthFilterValues {
  if (mode === 'literal' && bmi > 25) {
    const saturate = piecewiseNumber(LITERAL_SAT, bmi)
    const hueRotate = piecewiseNumber(LITERAL_HUE, bmi)
    return {
      saturate,
      hueRotate,
      matrix: compose(sepiaMatrix(piecewiseNumber(SEPIA, bmi)), saturateMatrix(saturate), hueMatrix(hueRotate)),
    }
  }
  const v = vitality(bmi)
  const c = v.coolShift
  // Literal never warms the skin; only vitality carries the flush.
  const fl = mode === 'literal' ? 0 : v.flush
  const saturate = 1 - v.desaturate + 0.12 * fl
  const hueRotate = -6 * fl
  // prettier-ignore
  const gain: Mat = [
    1 - 0.08 * c + 0.03 * fl, 0, 0, 0, 0,
    0, 1 - 0.03 * c - 0.01 * fl, 0, 0, 0,
    0, 0, 1 + 0.06 * c - 0.03 * fl, 0, 0.035 * c,
    0, 0, 0, 1, 0,
  ]
  return { saturate, hueRotate, matrix: compose(saturateMatrix(saturate), hueMatrix(hueRotate), gain) }
}

const r4 = (x: number): number => Math.round(x * 10000) / 10000

/** True when the filter would change nothing (skip it entirely: filters are the costly part on iOS). */
export function isIdentityFilter(values: HealthFilterValues): boolean {
  return values.matrix.every((x, i) => Math.abs(x - (IDENTITY_MATRIX[i] ?? 0)) < 1e-3)
}

/**
 * An SVG <filter id={id}> to put in a <defs>. Apply it to skin only, by passing `skinFilterId={id}`
 * to <BeanHead> and wrapping body skin fills in <g filter={`url(#${id})`}>. Clothing is never filtered.
 */
export function healthFilter(id: string, values: HealthFilterValues): ReactElement {
  return createElement(
    'filter',
    { id, x: '-20%', y: '-20%', width: '140%', height: '140%', colorInterpolationFilters: 'sRGB' },
    createElement('feColorMatrix', { type: 'matrix', values: values.matrix.map(r4).join(' ') }),
  )
}

/** Linear blend of two filter value sets (used when cross-fading healthStyle). */
export function lerpFilterValues(a: HealthFilterValues, b: HealthFilterValues, t: number): HealthFilterValues {
  return {
    saturate: lerp(a.saturate, b.saturate, t),
    hueRotate: lerp(a.hueRotate, b.hueRotate, t),
    matrix: a.matrix.map((x, i) => lerp(x, b.matrix[i] ?? x, t)),
  }
}
