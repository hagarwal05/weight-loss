/**
 * True Proportions (id: true-proportions)
 *
 * A taller, more anatomical Mii / Wii-Fit-style body (~3 heads tall on a 1000 × 2590 canvas)
 * under the shared, unscaled Bean Head. Thinner 8-unit warm-brown outline on head and body.
 * Visible shoulders, waist, hips and knees; rounded hands with a separated thumb; fitted teal tee,
 * blue jeans, white sneakers. Weight follows the belly-forward (android) template: belly and upper
 * torso widen most and the belly sits lower at high BMI, plus love handles, a fuller face, a wider
 * neck, thicker upper arms and thighs, thighs touching at BMI 40 and a wider stance.
 *
 * Every body region is one closed cubic path per keyframe (BMI 17 / 25 / 40), authored as node
 * rows in geometry.ts and lerped in JS with the harness `piecewise`.
 */
import React from 'react'
import { BeanHead, DEFAULT_IDENTITY, type Stroke } from '../../head/BeanHead'
import { healthFilter } from '../../lib/params'
import { byBmi, clamp, piecewise, smoothstep } from '../../lib/path'
import { defineStyle, type StyleRenderArgs } from '../types'
import { keyframes, MARKS } from './geometry'

const W = 1000
/**
 * The figure (head top ≈ 175 → sole ≈ 2697 in body units) is lifted by FIGURE_DY so the canvas has
 * no dead space: a tighter canvas makes the face larger at phone size.
 */
const H = 2590
const FIGURE_DY = -140

/** Warm dark brown outline, oklch(38% 0.05 41). Shared by the head and the body. */
const OUTLINE_COLOR = '#59392d'
const OUTLINE: Stroke = { color: OUTLINE_COLOR, width: 8 }
/**
 * Facial-feature ink (mouth, brows, lids, eye rims). Heavier than the 8-unit silhouette line so the
 * expression keeps its weight at phone size (BeanHead would otherwise reuse the outline width).
 */
const INK: Stroke = { color: OUTLINE_COLOR, width: 11 }

/** REPORT §8.5 palette (converted from oklch; resvg does not parse oklch). */
const PALETTE = {
  /** Fitted tee: teal-green accent oklch(70% 0.12 174) and its one shadow tone oklch(61% 0.11 176). */
  tee: '#32b699',
  teeShadow: '#159881',
  /** Jeans: oklch(56% 0.115 256) / oklch(48% 0.105 258). */
  denim: '#4476b7',
  denimShadow: '#365e98',
  /** Sneakers: warm light base oklch(98% 0.01 80) / oklch(89% 0.016 78). */
  sneaker: '#fcf8f1',
  sneakerShadow: '#e1dacf',
  /** Coral accent oklch(72% 0.15 35): sneaker swoosh + laces stripe (avatar warmth, §8.5). */
  coral: '#f37e61',
}

const n2 = (v: number) => Math.round(v * 100) / 100

function render(a: StyleRenderArgs): React.ReactElement {
  const { bmi, m, f, vitality: v, idPrefix } = a
  const skin = DEFAULT_IDENTITY.skin
  const id = (s: string) => `${idPrefix}${s}`
  const skinF = id('skin')
  const d = (region: string) => piecewise(keyframes[region], bmi)
  const ol = { stroke: OUTLINE_COLOR, strokeWidth: OUTLINE.width, strokeLinejoin: 'round' as const }

  // Posture. Slump (underweight / extreme fatigue) and mood both move head + shoulders a little:
  // the head and shoulders drop and the head pushes forward (shown as a small drop) when slumped
  // or frowning; shoulders lift slightly on a smile. Never scales the head.
  const sad = Math.max(-m, 0)
  const happy = Math.max(m, 0)
  // The head sinks further than the shoulders when slumped, so the neck shortens into the collar
  // (a hunched, low-energy posture) without rotating or scaling the head.
  const headDy = n2(80 * v.slump + 10 * sad - 6 * happy)
  const shoulderDy = n2(16 * v.slump + 10 * sad - 8 * happy)

  // Fuller face from BMI ≈ 26 up. The shared jowl turns boxy near 1, so it is capped at 0.68 and
  // the rest of the double-chin mass is carried by the wider neck + collar on the body side.
  const faceFullness = 0.68 * clamp((f - 0.42) / 0.48, 0, 1)
  // Brief: tired eyes at BMI 17, only *slightly* tired at BMI 40 (heavy lids there read as smug
  // under a smile). Underweight: full value on a frown, eased to ≤ 0.75 for neutral / smile so a
  // neutral face does not read as a scowl.
  const tiredCap = 1 - 0.25 * smoothstep(-0.5, 0, m)
  const tired = bmi > 25 ? 0.55 * v.tired : Math.min(v.tired, tiredCap)
  const headProps = {
    m,
    idPrefix,
    skin,
    hairStyle: DEFAULT_IDENTITY.hairStyle,
    hairColor: DEFAULT_IDENTITY.hairColor,
    outline: OUTLINE,
    ink: INK,
    skinFilterId: skinF,
    // Warm, tired, not mortified: a softer flush and ONE small, slightly faded drop (the head fades
    // its first drop in over sweat 0–0.25 and only adds the second above 0.45).
    blush: 0.75 * v.flush,
    tired,
    sweat: 0.17 * v.sweat,
    faceFullness,
  }

  // Leg decorations keyed by BMI.
  const kneeX = byBmi(bmi, MARKS.knee.x)
  const kneeY = byBmi(bmi, MARKS.knee.y)
  const kneeHalf = byBmi(bmi, MARKS.knee.w)
  const shoeCx = byBmi(bmi, MARKS.shoe.cx)
  const shoeW = byBmi(bmi, MARKS.shoe.w)

  // Clip ids.
  const cpTee = id('cp-tee')
  const cpLegs = id('cp-legs')
  const cpLegL = id('cp-legL')
  const cpLegR = id('cp-legR')
  const cpArmL = id('cp-armL')
  const cpArmR = id('cp-armR')
  const cpShoeL = id('cp-shoeL')
  const cpShoeR = id('cp-shoeR')
  const cpHandL = id('cp-handL')
  const cpHandR = id('cp-handR')

  const shoulders = `translate(0 ${shoulderDy})`
  const headT = `translate(0 ${headDy})`

  // Knee hint: a short, soft crease on each knee (outline colour, low alpha) so the knee reads.
  const knee = (s: -1 | 1) => {
    const cx = s < 0 ? kneeX : 1000 - kneeX
    const hw = kneeHalf * 0.42
    return (
      <path
        key={`knee${s}`}
        d={`M${n2(cx - hw)},${n2(kneeY + 6)} C${n2(cx - hw * 0.4)},${n2(kneeY - 10)} ${n2(cx + hw * 0.4)},${n2(kneeY - 10)} ${n2(cx + hw)},${n2(kneeY + 6)}`}
        fill="none"
        stroke={OUTLINE_COLOR}
        strokeWidth={6}
        strokeLinecap="round"
        opacity={0.35}
      />
    )
  }

  // Sneaker details (clipped to the shoe): one shadow tone for the sole, a coral midsole stripe.
  const shoeDetail = (s: -1 | 1) => {
    const cx = s < 0 ? shoeCx : 1000 - shoeCx
    const w = shoeW
    const x = n2(cx - w * 1.8)
    const wd = n2(w * 3.6)
    return (
      <g key={`shoe${s}`} clipPath={`url(#${s < 0 ? cpShoeL : cpShoeR})`}>
        <rect x={x} y={2662} width={wd} height={40} fill={PALETTE.sneakerShadow} />
        <rect x={x} y={2650} width={wd} height={13} fill={PALETTE.coral} />
      </g>
    )
  }

  // Jeans front-pocket openings: a soft curve from under the tee hem to the side seam.
  const pocket = (s: -1 | 1) => {
    const x0 = byBmi(bmi, MARKS.pocket.x0)
    const x1 = byBmi(bmi, MARKS.pocket.x1)
    const y0 = byBmi(bmi, MARKS.pocket.y0)
    const y1 = byBmi(bmi, MARKS.pocket.y1)
    const X = (x: number) => n2(s < 0 ? x : 1000 - x)
    return (
      <path
        key={`pocket${s}`}
        d={`M${X(x0)},${n2(y0 - 30)} C${X(x0 - 6)},${n2(y1 - 10)} ${X(x1 + 30)},${n2(y1)} ${X(x1 - 10)},${n2(y1 + 4)}`}
        fill="none"
        stroke={OUTLINE_COLOR}
        strokeWidth={6}
        strokeLinecap="round"
        opacity={0.5}
      />
    )
  }

  return (
    <g transform={`translate(0 ${FIGURE_DY})`}>
      <defs>
        {healthFilter(skinF, bmi)}
        <clipPath id={cpTee}>
          <path d={d('tee')} />
        </clipPath>
        <clipPath id={cpLegs}>
          <path d={d('legL')} />
          <path d={d('legR')} />
        </clipPath>
        <clipPath id={cpLegL}>
          <path d={d('legL')} />
        </clipPath>
        <clipPath id={cpLegR}>
          <path d={d('legR')} />
        </clipPath>
        <clipPath id={cpArmL}>
          <path d={d('armL')} />
        </clipPath>
        <clipPath id={cpArmR}>
          <path d={d('armR')} />
        </clipPath>
        <clipPath id={cpShoeL}>
          <path d={d('shoeL')} />
        </clipPath>
        <clipPath id={cpShoeR}>
          <path d={d('shoeR')} />
        </clipPath>
        <clipPath id={cpHandL}>
          <path d={d('handL')} />
        </clipPath>
        <clipPath id={cpHandR}>
          <path d={d('handR')} />
        </clipPath>
      </defs>

      {/* Back hair / hat layer behind everything (long hair falls behind the shoulders). */}
      <g transform={headT}>
        <BeanHead {...headProps} layer="back" />
      </g>

      {/* Shoes, then legs over the shoe tops. */}
      <path d={d('shoeL')} fill={PALETTE.sneaker} />
      <path d={d('shoeR')} fill={PALETTE.sneaker} />
      {shoeDetail(-1)}
      {shoeDetail(1)}
      <path d={d('shoeL')} fill="none" {...ol} />
      <path d={d('shoeR')} fill="none" {...ol} />

      <path d={d('legL')} fill={PALETTE.denim} {...ol} />
      <path d={d('legR')} fill={PALETTE.denim} {...ol} />
      {/* One denim shadow tone: the tee's cast shadow under the hem. */}
      <g clipPath={`url(#${cpLegs})`}>
        <path d={d('hemShadow')} fill={PALETTE.denimShadow} />
        <path d={d('cuffL')} fill={PALETTE.denimShadow} />
        <path d={d('cuffR')} fill={PALETTE.denimShadow} />
      </g>
      <g clipPath={`url(#${cpLegL})`}>
        <path d={d('legShadeL')} fill={PALETTE.denimShadow} />
        {knee(-1)}
        {pocket(-1)}
      </g>
      <g clipPath={`url(#${cpLegR})`}>
        <path d={d('legShadeR')} fill={PALETTE.denimShadow} />
        {knee(1)}
        {pocket(1)}
      </g>
      {/* Re-stroke the legs so the inner seam stays crisp over the shade bands. */}
      <path d={d('legL')} fill="none" {...ol} />
      <path d={d('legR')} fill="none" {...ol} />

      <g transform={shoulders}>
        {/* Skin FILLS go through the health filter; every skin OUTLINE is drawn outside it, so the
            body line stays exactly OUTLINE_COLOR like the head's. */}
        <g filter={`url(#${skinF})`}>
          {/* Neck (skin, shadow tone like the Bean Heads jaw shadow) sits under the tee and the jaw. */}
          <path d={d('neck')} fill={skin.shadow} />
        </g>
        <path d={d('neck')} fill="none" {...ol} />
        {/* Arm + hand outline as ONE union line: a double-width stroke behind both fills leaves an
            8-unit line outside the arm ∪ hand silhouette, so the wrist has no seam or cuff line. */}
        {(['armL', 'armR', 'handL', 'handR'] as const).map((r) => (
          <path key={`ol-${r}`} d={d(r)} fill="none" {...ol} strokeWidth={OUTLINE.width * 2} />
        ))}
        {/* Arms + hands (skin). Drawn before the tee so the sleeves cover the shoulder caps. */}
        <g filter={`url(#${skinF})`}>
          <path d={d('armL')} fill={skin.base} />
          <path d={d('armR')} fill={skin.base} />
          <path d={d('handL')} fill={skin.base} />
          <path d={d('handR')} fill={skin.base} />
          {/* One skin shadow tone down each limb's viewer-left edge, through forearm and hand. */}
          <g clipPath={`url(#${cpArmL})`}>
            <path d={d('armShadeL')} fill={skin.shadow} />
          </g>
          <g clipPath={`url(#${cpArmR})`}>
            <path d={d('armShadeR')} fill={skin.shadow} />
          </g>
          <g clipPath={`url(#${cpHandL})`}>
            <path d={d('armShadeL')} fill={skin.shadow} />
          </g>
          <g clipPath={`url(#${cpHandR})`}>
            <path d={d('armShadeR')} fill={skin.shadow} />
          </g>
        </g>

        {/* Tee body + its one shadow tone (left flank + under-belly), clipped to the tee. */}
        <path d={d('tee')} fill={PALETTE.tee} />
        <g clipPath={`url(#${cpTee})`}>
          <path d={d('teeShade')} fill={PALETTE.teeShadow} />
        </g>
        <path d={d('tee')} fill="none" {...ol} />
        <path d={d('collar')} fill={PALETTE.teeShadow} {...ol} />
        <path d={d('sleeveL')} fill={PALETTE.tee} {...ol} />
        <path d={d('sleeveR')} fill={PALETTE.tee} {...ol} />
      </g>

      <g transform={headT}>
        <BeanHead {...headProps} layer="front" />
      </g>
    </g>
  )
}

export default defineStyle({
  id: 'true-proportions',
  name: 'True Proportions',
  tagline: 'Taller, Wii-Fit-style anatomy: shoulders, waist, knees, a realistic weight range',
  width: W,
  height: H,
  render,
  keyframes,
})
