/**
 * Proportions: a pure warp applied to every body shape AFTER the BMI morph, so height, shoulder
 * width and hip width are independent of weight. The head is never warped, scaled or moved: only
 * points below the collar are touched.
 *
 *   vertical    y' = y + height * I(y), the integral of a piecewise-linear stretch profile. Identity
 *               down to y = 900, the torso band stretches up to +/-7 %, the legs up to +/-12 %. The
 *               profile (not the map) is piecewise linear, so the map is C1: no crease at the crotch.
 *   horizontal  x' = 500 +/- d * (1 + s(y) * w(d)) with d = |x - 500|. w is 0 inside D0 (neck, collar
 *               and the gap between the legs never change) and rises smoothly to 1; s(y) is the
 *               shoulder profile (+/-12 %, in below the collar, out by the waist) plus the hip/thigh
 *               profile (+/-14 %, in at the waist, centred on the hips, out towards the knee).
 *
 * The horizontal warp uses the ORIGINAL y, then y is mapped. The body, clothes, shadows, clip paths
 * and decorations go through the same function, and for a fixed y it is strictly increasing in x, so
 * shapes that did not overlap before cannot overlap after. The ARMS (sleeves, arms, hands and their
 * shade bands) are the exception: a radial scale would also fatten or thin them (hips +1 gave mitten
 * hands), so armWarp moves them rigidly instead, by exactly what the body's outer edge moves at that
 * height. Clearance to the hips is kept and limb thickness never changes. Paths are warped by their
 * control points; the amounts are small enough for that.
 */
import { flattenPath, xsAtY } from '../lib/geometry'
import { clamp, smoothstep } from '../lib/path'

export interface Proportions {
  /** [-1, 1]: shorter .. taller. */
  height: number
  /** [-1, 1]: narrower .. broader shoulders. */
  shoulders: number
  /** [-1, 1]: narrower .. wider hips. */
  hips: number
}

export const DEFAULT_PROPORTIONS: Readonly<Proportions> = Object.freeze({ height: 0, shoulders: 0, hips: 0 })

export type Warp = (x: number, y: number) => readonly [x: number, y: number]

/** The default figure's viewBox height (sole at ~2697 plus room under the feet). */
export const BASE_FIGURE_HEIGHT = 2730

// ---------------------------------------------------------------------------------------------
// Tuning (by eye on scripts/avatar-proportions.tsx)
// ---------------------------------------------------------------------------------------------

/** Nothing above this y ever moves vertically (head, neck, collar, the shoulder line). */
export const STRETCH_FROM_Y = 900
/** Stretch fraction at height = 1, as [y, k] stations; k holds after the last station. */
const STRETCH: readonly (readonly [y: number, k: number])[] = [
  [STRETCH_FROM_Y, 0],
  [1000, 0.07], // torso band
  [1560, 0.07],
  [1760, 0.12], // legs (the crotch sits at ~1600-1660)
  [2300, 0.12],
  [2600, 0], // fades out above the sneakers so they keep their shape; the floor still moves
]

/** Points closer to the centre line than this never move sideways (neck, collar, leg gap). */
export const INNER_RADIUS = 115
const INNER_RAMP = 80

const SHOULDER_AMOUNT = 0.12
const HIP_AMOUNT = 0.14
/** Shoulder profile: fades in below the collar, out between the armpit and the waist. */
const SHOULDER_IN: readonly [number, number] = [826, 872]
const SHOULDER_OUT: readonly [number, number] = [1000, 1250]
/** Hip profile: in from the waist to the tee hem, full over the hips and thighs, out by the knee. */
const HIP_IN: readonly [number, number] = [1250, 1520]
const HIP_OUT: readonly [number, number] = [1800, 2150]

// ---------------------------------------------------------------------------------------------

/** Cumulative stretch I(y) at height = 1: the integral of the stretch profile from STRETCH_FROM_Y. */
const stretchBase: number[] = []
{
  let acc = 0
  for (let i = 0; i < STRETCH.length; i++) {
    stretchBase.push(acc)
    const a = STRETCH[i]
    const b = STRETCH[i + 1]
    if (a && b) acc += ((a[1] + b[1]) / 2) * (b[0] - a[0])
  }
}

function stretchIntegral(y: number): number {
  if (y <= STRETCH_FROM_Y) return 0
  for (let i = STRETCH.length - 1; i >= 0; i--) {
    const a = STRETCH[i]
    if (!a || y < a[0]) continue
    const b = STRETCH[i + 1]
    const u = y - a[0]
    const slope = b ? (b[1] - a[1]) / (b[0] - a[0]) : 0
    return (stretchBase[i] ?? 0) + a[1] * u + (slope * u * u) / 2
  }
  return 0
}

const finite = (v: number): number => (Number.isNaN(v) ? 0 : clamp(v, -1, 1))

/** The proportions with every slider clamped into [-1, 1] (NaN counts as 0), same as the stored config. */
export const sanitizeProportions = (p: Partial<Proportions>): Proportions => ({
  height: finite(p.height ?? 0),
  shoulders: finite(p.shoulders ?? 0),
  hips: finite(p.hips ?? 0),
})

export const isDefaultProportions = (p: Partial<Proportions>): boolean => {
  const s = sanitizeProportions(p)
  return s.height === 0 && s.shoulders === 0 && s.hips === 0
}

/** The warp for all-zero proportions. warpPath returns its input untouched when it sees this. */
export const IDENTITY_WARP: Warp = (x, y) => [x, y]

/** Horizontal scale of the body at height y for the two sliders: 1 + s(y) (before the radial ramp w). */
function sideScale(shoulders: number, hips: number, y: number): number {
  const sh = smoothstep(SHOULDER_IN[0], SHOULDER_IN[1], y) * (1 - smoothstep(SHOULDER_OUT[0], SHOULDER_OUT[1], y))
  const hp = smoothstep(HIP_IN[0], HIP_IN[1], y) * (1 - smoothstep(HIP_OUT[0], HIP_OUT[1], y))
  return shoulders * SHOULDER_AMOUNT * sh + hips * HIP_AMOUNT * hp
}

export function makeWarp(input: Partial<Proportions>): Warp {
  const { height, shoulders, hips } = sanitizeProportions(input)
  if (height === 0 && shoulders === 0 && hips === 0) return IDENTITY_WARP
  return (x, y) => {
    const dx = x - 500
    const d = Math.abs(dx)
    const s = shoulders === 0 && hips === 0 ? 0 : sideScale(shoulders, hips, y)
    const nx = s === 0 || d <= INNER_RADIUS ? x : 500 + Math.sign(dx) * d * (1 + s * smoothstep(INNER_RADIUS, INNER_RADIUS + INNER_RAMP, d))
    return [nx, height === 0 ? y : y + height * stretchIntegral(y)]
  }
}

/** viewBox height for these proportions: the default 2730 for all zeros, the warped floor otherwise. */
export function figureHeight(input: Partial<Proportions>): number {
  const { height } = sanitizeProportions(input)
  return height === 0 ? BASE_FIGURE_HEIGHT : Math.round(BASE_FIGURE_HEIGHT + height * stretchIntegral(BASE_FIGURE_HEIGHT))
}

// ---------------------------------------------------------------------------------------------
// Arms: rigid, following the body's outer edge
// ---------------------------------------------------------------------------------------------

/** Half-width of the body's outer silhouette (tee and jeans) at height y, before any warp. */
export type EdgeProfile = (y: number) => number

const EDGE_FROM = 800
const EDGE_TO = 2200
const EDGE_STEP = 20

/** Sample the outer edge of the given closed paths (the tee and one leg) every EDGE_STEP units. */
export function edgeProfile(...paths: string[]): EdgeProfile {
  const polys = paths.map((d) => flattenPath(d, 8))
  const count = Math.floor((EDGE_TO - EDGE_FROM) / EDGE_STEP) + 1
  const sampled = Array.from({ length: count }, (_, i) => {
    const y = EDGE_FROM + i * EDGE_STEP
    const edges = polys.flatMap((poly) => xsAtY(poly, y).slice(0, 1).map((x) => 500 - x))
    return edges.length ? Math.max(...edges) : null
  })
  // Heights above the tee or below the legs have no edge: hold the nearest one.
  let held = sampled.find((v) => v !== null) ?? 200
  const half = sampled.map((v) => (held = v ?? held))
  return (y) => {
    const u = clamp((y - EDGE_FROM) / EDGE_STEP, 0, count - 1)
    const i = Math.min(Math.floor(u), count - 2)
    const a = half[i] ?? held
    const b = half[i + 1] ?? a
    return a + (b - a) * (u - i)
  }
}

/**
 * The warp for the arm group (sleeves, arms, hands, their shade bands): the same vertical map as `base`,
 * and sideways every point at height y moves by what the body edge moves there, outward on its own side.
 */
export function rigidWarp(base: Warp, edge: EdgeProfile): Warp {
  return (x, y) => {
    const side = x < 500 ? -1 : 1
    const e = edge(y)
    const shift = Math.abs(base(500 + side * e, y)[0] - 500) - e
    return [x + side * shift, base(x, y)[1]]
  }
}

/**
 * The warp the arm group draws with, for the body whose tee and one leg are `teeD` and `legD` (unwarped,
 * at the BMI being drawn). With no shoulder or hip change it is the base warp itself, so nothing is built.
 */
export function armWarp(teeD: string, legD: string, height: number, shoulders: number, hips: number): Warp {
  const base = warpFor(height, shoulders, hips)
  if (base === IDENTITY_WARP || (shoulders === 0 && hips === 0)) return base
  return rigidWarp(base, edgeProfile(teeD, legD))
}

// ---------------------------------------------------------------------------------------------
// Cache: the memoised body layers rebuild the warp only when a proportion changes
// ---------------------------------------------------------------------------------------------

const warps = new Map<string, Warp>()
const MAX_CACHED_WARPS = 24

export function warpFor(height: number, shoulders: number, hips: number): Warp {
  const p = sanitizeProportions({ height, shoulders, hips })
  if (p.height === 0 && p.shoulders === 0 && p.hips === 0) return IDENTITY_WARP
  const key = `${p.height}|${p.shoulders}|${p.hips}`
  let w = warps.get(key)
  if (!w) {
    if (warps.size >= MAX_CACHED_WARPS) warps.delete(warps.keys().next().value as string)
    w = makeWarp(p)
    warps.set(key, w)
  }
  return w
}

// ---------------------------------------------------------------------------------------------
// Paths
// ---------------------------------------------------------------------------------------------

const TOKEN = /[MLCZ]|-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g
const r2 = (v: number): number => Math.round(v * 100) / 100

/**
 * Warp an absolute path made of M / L / C / Z (what regionPath and the decorations produce): every
 * coordinate pair goes through `warp`. With the identity warp the SAME string comes back, so default
 * renders are byte-identical to the unwarped body.
 */
export function warpPath(d: string, warp: Warp): string {
  if (warp === IDENTITY_WARP) return d
  let out = ''
  let pending: number | null = null
  let fresh = true
  for (const m of d.matchAll(TOKEN)) {
    const t = m[0]
    const c = t.charCodeAt(0)
    if (c >= 65 && c <= 90) {
      out += (out ? ' ' : '') + t
      fresh = true
      pending = null
    } else if (pending === null) {
      pending = Number(t)
    } else {
      const [nx, ny] = warp(pending, Number(t))
      out += `${fresh ? '' : ','}${r2(nx)},${r2(ny)}`
      fresh = false
      pending = null
    }
  }
  return out
}

/** A closed rectangle as an M/L path (so decorations that were <rect>s can be warped). */
export const rectPath = (x: number, y: number, w: number, h: number): string => `M${x},${y} L${x + w},${y} L${x + w},${y + h} L${x},${y + h} Z`
