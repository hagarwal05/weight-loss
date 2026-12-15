/**
 * _harness-demo: a deliberately plain placeholder body that exists ONLY to prove the pipeline end
 * to end (keyframes → check → piecewise lerp → head mount → skin-only health filter → PNG).
 * It is excluded from compare.png because its folder name starts with "_". Not a design proposal.
 *
 * Reading guide for style authors:
 *  - every morphing region is one closed cubic path with the same commands at BMI 17 / 25 / 40;
 *  - the head is mounted unscaled with its neck-seam anchor at (500, 758.7) in a 1000 × 2300 canvas;
 *  - skin (neck, arms, head) shares one health filter; clothing is never filtered.
 * Here the three keyframes are produced by one small parametric function so the demo stays short;
 * real styles should author the BMI 17 path by hand and duplicate-and-drag it for 25 and 40.
 */
import React from 'react'
import { BeanHead, DEFAULT_IDENTITY, OUTLINE } from '../../head/BeanHead'
import { healthFilter } from '../../lib/params'
import { byBmi, clamp, mirrorKeyframesX, piecewise, type PathKeyframe } from '../../lib/path'
import { defineStyle, KEYFRAME_BMIS, type StyleRenderArgs } from '../types'

const W = 1000
const H = 2300
const CX = 500

interface BodyDims {
  nw: number // neck half-width
  sw: number // shoulder half-width
  cw: number // chest half-width
  ww: number // waist/belly half-width
  hw: number // hip half-width
  aw: number // arm half-thickness
  lx: number // leg centre offset from CX
  tw: number // thigh half-width
  an: number // ankle half-width
}

// Values at the three keyframes. Shoulders ≈ 0.70 head-dia at BMI 17 → ≈ 1.05 at BMI 40 (§17.3 §2).
const DIMS: Record<(typeof KEYFRAME_BMIS)[number], BodyDims> = {
  17: { nw: 56, sw: 186, cw: 168, ww: 138, hw: 152, aw: 33, lx: 74, tw: 62, an: 40 },
  25: { nw: 64, sw: 214, cw: 206, ww: 196, hw: 198, aw: 42, lx: 92, tw: 80, an: 46 },
  40: { nw: 90, sw: 282, cw: 300, ww: 338, hw: 302, aw: 68, lx: 140, tw: 126, an: 60 },
}

const n = (x: number) => Math.round(x * 100) / 100
const P = (x: number, y: number) => `${n(x)},${n(y)}`

/** Neck: skin, sits behind the jaw (its top is hidden by the head). M + 3C + Z. */
function neck(d: BodyDims): string {
  const { nw } = d
  return (
    `M${P(CX - nw, 700)} ` +
    `C${P(CX - nw, 770)} ${P(CX - nw - 4, 830)} ${P(CX - nw - 12, 880)} ` +
    `C${P(CX - nw / 2, 905)} ${P(CX + nw / 2, 905)} ${P(CX + nw + 12, 880)} ` +
    `C${P(CX + nw + 4, 830)} ${P(CX + nw, 770)} ${P(CX + nw, 700)} Z`
  )
}

/** Shirt: shoulders → chest → belly → hips → hem, with a scoop neckline. M + 11C + Z. */
function torso(d: BodyDims): string {
  const { nw, sw, cw, ww, hw } = d
  const bulge = Math.max(0, ww - cw) * 0.6
  const L = (x: number) => CX - x
  const R = (x: number) => CX + x
  return (
    `M${P(L(nw + 16), 842)} ` +
    `C${P(L(nw + 60), 846)} ${P(L(sw - 40), 850)} ${P(L(sw - 6), 888)} ` + // collar → shoulder
    `C${P(L(sw + 8), 905)} ${P(L(sw + 4), 960)} ${P(L(cw), 1010)} ` + // shoulder → chest
    `C${P(L(cw), 1080)} ${P(L(ww + bulge * 0.3), 1110)} ${P(L(ww + bulge), 1210)} ` + // chest → belly
    `C${P(L(ww + bulge), 1300)} ${P(L(hw), 1340)} ${P(L(hw), 1420)} ` + // belly → hip
    `C${P(L(hw), 1460)} ${P(L(hw * 0.5), 1478)} ${P(CX, 1478)} ` + // hem left half
    `C${P(R(hw * 0.5), 1478)} ${P(R(hw), 1460)} ${P(R(hw), 1420)} ` + // hem right half
    `C${P(R(hw), 1340)} ${P(R(ww + bulge), 1300)} ${P(R(ww + bulge), 1210)} ` +
    `C${P(R(ww + bulge * 0.3), 1110)} ${P(R(cw), 1080)} ${P(R(cw), 1010)} ` +
    `C${P(R(sw + 4), 960)} ${P(R(sw + 8), 905)} ${P(R(sw - 6), 888)} ` +
    `C${P(R(sw - 40), 850)} ${P(R(nw + 60), 846)} ${P(R(nw + 16), 842)} ` +
    `C${P(R(nw * 0.7), 900)} ${P(L(nw * 0.7), 900)} ${P(L(nw + 16), 842)} Z` // scoop neckline
  )
}

/** Viewer-left arm (skin), hanging slightly away from the body. M + 4C + Z. The right arm mirrors it. */
function leftArm(d: BodyDims): string {
  const { sw, hw, aw } = d
  const sx = CX - sw + 26
  const sy = 892
  const hx = CX - hw - 40 - aw
  const hy = 1440
  return (
    `M${P(sx - aw, sy + 12)} ` +
    `C${P(sx - aw - 12, sy + 210)} ${P(hx - aw, hy - 260)} ${P(hx - aw, hy)} ` +
    `C${P(hx - aw, hy + aw * 1.5)} ${P(hx + aw, hy + aw * 1.5)} ${P(hx + aw, hy)} ` +
    `C${P(hx + aw, hy - 250)} ${P(sx + aw, sy + 230)} ${P(sx + aw, sy + 60)} ` +
    `C${P(sx + aw, sy - 22)} ${P(sx - aw, sy - 34)} ${P(sx - aw, sy + 12)} Z`
  )
}

/** Viewer-left leg (trousers). M + 4C + Z. The right leg mirrors it. */
function leftLeg(d: BodyDims): string {
  const { lx, tw, an } = d
  const ax = CX - lx * 0.82
  return (
    `M${P(CX - lx - tw, 1380)} ` +
    `C${P(CX - lx - tw - 8, 1700)} ${P(ax - an, 1950)} ${P(ax - an, 2170)} ` +
    `C${P(ax - an * 0.3, 2186)} ${P(ax + an * 0.3, 2186)} ${P(ax + an, 2170)} ` +
    `C${P(ax + an, 1950)} ${P(CX - 8, 1720)} ${P(CX - 4, 1480)} ` +
    `C${P(CX - 4, 1400)} ${P(CX - lx, 1368)} ${P(CX - lx - tw, 1380)} Z`
  )
}

const kf = (fn: (d: BodyDims) => string): PathKeyframe[] => KEYFRAME_BMIS.map((bmi) => ({ bmi, d: fn(DIMS[bmi]) }))

const leftArmK = kf(leftArm)
const leftLegK = kf(leftLeg)
const keyframes: Record<string, PathKeyframe[]> = {
  neck: kf(neck),
  torso: kf(torso),
  leftArm: leftArmK,
  rightArm: mirrorKeyframesX(leftArmK),
  leftLeg: leftLegK,
  rightLeg: mirrorKeyframesX(leftLegK),
}

const SHIRT = '#6FB3A8'
const TROUSERS = '#55617F'
const SHOE = '#3B2F33'

function render(a: StyleRenderArgs): React.ReactElement {
  const { bmi, m, f, vitality: v, idPrefix } = a
  const skin = DEFAULT_IDENTITY.skin
  const healthId = `${idPrefix}health`
  const ol = { stroke: OUTLINE, strokeWidth: 12, strokeLinejoin: 'round' as const }
  const d = (region: string) => piecewise(keyframes[region], bmi)
  const ankleX = byBmi(bmi, { 17: DIMS[17].lx * 0.82, 25: DIMS[25].lx * 0.82, 40: DIMS[40].lx * 0.82 })
  const shoeRx = byBmi(bmi, { 17: 62, 25: 68, 40: 82 })
  const slumpY = 14 * v.slump // the head drops a little when slumped; the neck top hides under the jaw
  // Same props for both head layers. layer="back" (back hair/hat) goes BEHIND the body so long
  // hair falls behind the shoulders; layer="front" (face, features, front hair) goes on top.
  const head = {
    m,
    idPrefix,
    skinFilterId: healthId,
    blush: v.flush,
    tired: v.tired,
    sweat: v.sweat,
    faceFullness: clamp((f - 0.4) / 0.5, 0, 1),
  }
  const headShift = `translate(0 ${n(slumpY)})`
  return (
    <g>
      <defs>{healthFilter(healthId, bmi)}</defs>
      <g transform={headShift}>
        <BeanHead {...head} layer="back" />
      </g>
      {/* legs + shoes (behind the shirt) */}
      <path d={d('leftLeg')} fill={TROUSERS} {...ol} />
      <path d={d('rightLeg')} fill={TROUSERS} {...ol} />
      {[-1, 1].map((s) => (
        <ellipse key={s} cx={n(CX + s * (ankleX + 14))} cy={2196} rx={n(shoeRx)} ry={38} fill={SHOE} {...ol} />
      ))}
      {/* arms + neck (skin, health-filtered) behind the shirt */}
      <g filter={`url(#${healthId})`}>
        <path d={d('leftArm')} fill={skin.base} {...ol} />
        <path d={d('rightArm')} fill={skin.base} {...ol} />
        <path d={d('neck')} fill={skin.shadow} {...ol} />
      </g>
      <path d={d('torso')} fill={SHIRT} {...ol} />
      <g transform={headShift}>
        <BeanHead {...head} layer="front" />
      </g>
    </g>
  )
}

export default defineStyle({
  id: '_harness-demo',
  name: 'Harness demo (placeholder)',
  tagline: 'Pipeline proof only: plain closed-cubic torso + limbs under the shared head',
  width: W,
  height: H,
  render,
  keyframes,
})
