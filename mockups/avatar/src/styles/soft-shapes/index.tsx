/**
 * Soft Shapes (soft-shapes): an outline-free, rounded "warm wellness" body under the shared
 * Bean Heads-derived head. Shapes are separated by fill contrast plus ONE shadow tone per material
 * (a crescent on the side away from the light, which comes from the upper right like the head's own
 * face shading). Chunky chibi proportions: hair-top to sole ≈ 2.25 head heights, on a 1000 × 1620
 * canvas (short legs, a big soft sweatshirt, rounded sneakers).
 *
 * Every body region is one closed cubic path authored as a node table (see ./nodes.ts). The BMI 25
 * and BMI 40 tables are copies of the BMI 17 table with only numbers moved, so command structure is
 * identical by construction; scripts/check.ts verifies it.
 */
import React from 'react'
import { BeanHead, DEFAULT_IDENTITY, OUTLINE } from '../../head/BeanHead'
import { healthFilter } from '../../lib/params'
import { byBmi, clamp, mirrorKeyframesX, piecewise, smoothstep, type PathKeyframe } from '../../lib/path'
import { defineStyle, type StyleRenderArgs } from '../types'
import { closedPath, symPath, warpPath, type Node } from './nodes'

const W = 1000
const H = 1620
/** Whole-figure vertical offset inside the canvas (head stays unscaled; this is a translation). */
const FIG_Y = -30

// ---------------------------------------------------------------------------------------------
// Palette (REPORT §8.5, oklch converted to hex by hand; one shadow tone per material)
// ---------------------------------------------------------------------------------------------
const CORAL = { base: '#F2876A', shadow: '#D9705A' } // oklch(72% 0.15 35) sweatshirt
const TEAL = { base: '#2FB59A', shadow: '#199C7E' } // oklch(70% 0.14 170) collar, cuffs, hem, shoes
const SLATE = { base: '#7D8BB0', shadow: '#6B799F' } // soft periwinkle joggers (lighter, so coral + teal lead)
const CREAM = '#FEF9F1' // oklch(98% 0.01 80) soles
const INK = '#4A2B36' // facial-feature ink: softer than the Bean Heads outline, still high contrast
const BLUSH = '#EA6A6A' // oklch(68% 0.16 22) cheek flush
const GROUND = '#E2D5C4'
const SKIN = DEFAULT_IDENTITY.skin

// ---------------------------------------------------------------------------------------------
// Keyframes. Node = [x, y, angle°, inLen, outLen] (smooth) or [x, y, inAng, inLen, outAng, outLen].
// Coordinates are head space (x = canvas x); the figure is drawn translated by FIG_Y.
// ---------------------------------------------------------------------------------------------

type KF = { 17: Node[]; 25: Node[]; 40: Node[] }
const sym = (k: KF): PathKeyframe[] => [17, 25, 40].map((bmi) => ({ bmi, d: symPath(k[bmi as 17]) }))
const closed = (k: KF): PathKeyframe[] => [17, 25, 40].map((bmi) => ({ bmi, d: closedPath(k[bmi as 17]) }))

/**
 * Neck (skin). Top tucks under the jaw (y ≈ 690); bottom hides under the collar. A soft trapezoid that
 * flares toward the collar (top half-width 55 / 63 / 92, bottom 66 / 76 / 134), so at high BMI it flows
 * from the jowl into the sweatshirt instead of standing as a parallel-sided pillar.
 */
const NECK: KF = {
  17: [
    [500, 688, 180, 28, 28],
    [445, 722, 93, 26, 60],
    [434, 846, 97, 50, 20],
    [500, 866, 0, 32, 32],
  ],
  25: [
    [500, 688, 180, 32, 32],
    [437, 722, 93, 28, 60],
    [424, 846, 98, 50, 22],
    [500, 866, 0, 36, 36],
  ],
  40: [
    [500, 688, 180, 48, 48],
    [408, 726, 97, 30, 56],
    [366, 876, 120, 70, 26],
    [500, 895, 0, 55, 55],
  ],
}

/**
 * Sweatshirt body: neckline → shoulder → chest → belly → hem (left half; mirrored). Belly-forward:
 * the belly/upper torso widen most (half-width at the belly 190 → 226 → 354, hips 164 → 200 → 286),
 * and the hem dips at the centre as the belly rounds forward.
 */
const TORSO: KF = {
  17: [
    [500, 812, 180, 35, 35],
    [436, 792, 194, 25, 34],
    [358, 824, 160, 38, 34],
    [322, 884, 108, 30, 44],
    [312, 957, 91, 29, 56],
    [307, 1083, 90, 50, 39],
    [330, 1160, 99, 25, 18],
    [340, 1206, 30, 18, 36],
    [500, 1214, 0, 100, 100],
  ],
  25: [
    [500, 815, 180, 40, 40],
    [428, 790, 196, 30, 40],
    [342, 818, 162, 45, 38],
    [293, 876, 112, 34, 46],
    [275, 953, 93, 34, 59],
    [263, 1083, 91, 55, 39],
    [288, 1161, 100, 25, 18],
    [300, 1207, 30, 20, 36],
    [500, 1217, 0, 120, 120],
  ],
  40: [
    [500, 840, 180, 50, 50],
    [400, 806, 192, 40, 50],
    [288, 842, 164, 55, 48],
    [220, 898, 127, 33, 40],
    [180, 964, 104, 40, 57],
    [146, 1090, 90, 63, 46],
    [172, 1174, 55, 32, 23],
    [214, 1223, 19, 27, 61],
    [500, 1236, 0, 160, 160],
  ],
}

/** Ribbed hem band (teal). The sweatshirt blouses slightly over it; at BMI 40 it curves under the belly. */
const HEM: KF = {
  17: [
    [500, 1175, 180, 80, 80],
    [338, 1172, 180, 35, 14],
    [328, 1197, 93, 10, 10],
    [339, 1223, 6, 14, 55],
    [500, 1227, 0, 90, 90],
  ],
  25: [
    [500, 1178, 180, 100, 100],
    [297, 1175, 180, 40, 14],
    [286, 1200, 93, 10, 10],
    [299, 1225, 6, 14, 60],
    [500, 1228, 0, 100, 100],
  ],
  40: [
    [500, 1210, 180, 150, 150],
    [196, 1185, 190, 59, 16],
    [186, 1210, 96, 11, 11],
    [214, 1231, 5, 16, 88],
    [500, 1242, 0, 150, 150],
  ],
}

/**
 * Lower-belly shade (coral shadow tone, clipped to the torso, under the hem band). Hidden behind the
 * band at BMI 17 and 25; from ~BMI 30 a soft lens appears above the curved hem: the belly's underside.
 */
const BELLY: KF = {
  17: [
    [500, 1186, 180, 100, 100],
    [344, 1189, 169, 59, 11, 59],
    [500, 1195, 0, 100, 100],
  ],
  25: [
    [500, 1188, 180, 110, 110],
    [306, 1190, 169, 69, 11, 69],
    [500, 1197, 0, 110, 110],
  ],
  40: [
    [500, 1181, 180, 120, 120],
    [222, 1197, 167, 107, 10, 108],
    [500, 1227, 0, 120, 120],
  ],
}

/**
 * Chest stripe (teal accent): a band across the chest that continues over both sleeves. It is
 * clipped to the torso and to each sleeve, so it always follows the body; it curves further down at
 * the centre as the chest and belly round out.
 */
const STRIPE: KF = {
  17: [
    [500, 971, 180, 70, 70],
    [236, 962, 181, 60, 90, 7],
    [236, 1000, 90, 7, 1, 60],
    [500, 1009, 0, 70, 70],
  ],
  25: [
    [500, 970, 180, 90, 90],
    [204, 960, 183, 70, 90, 7],
    [204, 999, 90, 7, 3, 70],
    [500, 1009, 0, 90, 90],
  ],
  40: [
    [500, 989, 180, 140, 140],
    [84, 964, 186, 100, 90, 7],
    [84, 1007, 90, 7, 6, 100],
    [500, 1034, 0, 140, 140],
  ],
}

/** Crew collar (teal): a U-band around the neck base. */
const COLLAR: KF = {
  17: [
    [500, 813, 180, 30, 30],
    [443, 776, 245, 22, 200, 10],
    [405, 789, 162, 10, 100, 18],
    [500, 851, 0, 55, 55],
  ],
  25: [
    [500, 818, 180, 35, 35],
    [435, 777, 245, 25, 200, 10],
    [393, 791, 162, 10, 100, 20],
    [500, 858, 0, 60, 60],
  ],
  40: [
    [500, 848, 180, 50, 50],
    [403, 797, 240, 30, 200, 12],
    [350, 813, 164, 12, 100, 25],
    [500, 888, 0, 80, 80],
  ],
}

/**
 * Viewer-left sleeve (dropped-shoulder sweatshirt): node 0 sits on the torso's shoulder line just
 * inside the neckline, so the shoulder flows into the sleeve with no step; the inner edge rises to a
 * soft raglan point that fades out into the shoulder. The bean bows out at the elbow and hangs a few
 * degrees out from the body, leaving a sliver of background between the hand and the hem. Mirrored for
 * the right arm.
 */
const ARM: KF = {
  17: [
    [386, 818, 338, 24, 106, 30],
    [370, 930, 100, 50, 80],
    [304, 1129, 114, 82, 13],
    [270, 1144, 180, 18, 18],
    [236, 1128, 271, 13, 84],
    [294, 900, 294, 70, 24],
    [326, 846, 314, 24, 26],
  ],
  25: [
    [376, 812, 338, 26, 108, 32],
    [356, 930, 100, 50, 84],
    [280, 1132, 115, 85, 16],
    [242, 1150, 180, 22, 22],
    [202, 1130, 271, 15, 87],
    [262, 892, 296, 70, 26],
    [306, 836, 312, 26, 28],
  ],
  40: [
    [326, 836, 334, 28, 108, 36],
    [304, 956, 106, 56, 84],
    [206, 1139, 120, 81, 18],
    [150, 1161, 180, 30, 30],
    [96, 1140, 277, 18, 83],
    [170, 918, 306, 80, 34],
    [242, 866, 322, 30, 30],
  ],
}

/** Viewer-left jogger leg: hip (under the hem band) → ankle, short chibi legs with a soft crotch
 * arch (the inner tip tucks under the hem band). Mirrored for the right leg. */
const LEG: KF = {
  17: [
    [338, 1197, 92, 20, 60],
    [354, 1360, 88, 60, 22],
    [401, 1394, 0, 22, 22],
    [446, 1360, 272, 22, 56],
    [478, 1252, 298, 44, 12],
    [502, 1222, 312, 12, 200, 20],
    [412, 1186, 180, 45, 45],
  ],
  25: [
    [300, 1199, 95, 20, 60],
    [335, 1360, 86, 60, 24],
    [394, 1396, 0, 26, 26],
    [451, 1360, 272, 24, 56],
    [484, 1254, 298, 44, 12],
    [502, 1224, 312, 12, 200, 22],
    [400, 1186, 180, 50, 50],
  ],
  40: [
    [226, 1213, 98, 24, 70],
    [290, 1360, 82, 52, 28],
    [364, 1400, 0, 32, 32],
    [434, 1360, 274, 28, 50],
    [482, 1268, 296, 42, 12],
    [503, 1236, 316, 12, 200, 24],
    [380, 1202, 180, 60, 60],
  ],
}

/**
 * Small rounded pieces (cuffs, hands, ankle cuffs, soles, lace panels) are squircles from a few
 * numbers per keyframe: 4 smooth nodes, so their command structure is fixed. Hands barely change
 * with weight (half-width 34 → 43), as real hands do.
 */
function squircle(cx: number, cy: number, hw: number, hh: number, rot = 0, k = 0.78, kTop = k): string {
  const nodes: Node[] = [
    [cx, cy - hh, 0, hw * kTop, hw * kTop],
    [cx + hw, cy, 90, hh * k, hh * k],
    [cx, cy + hh, 180, hw * k, hw * k],
    [cx - hw, cy, 270, hh * k, hh * k],
  ]
  const d = closedPath(nodes)
  if (!rot) return d
  const a = (rot * Math.PI) / 180
  const c = Math.cos(a)
  const s = Math.sin(a)
  return warpPath(d, (x, y) => [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c])
}
type Sq = [cx: number, cy: number, hw: number, hh: number, rot: number]
const sq = (t: Record<17 | 25 | 40, Sq>, k?: number): PathKeyframe[] =>
  ([17, 25, 40] as const).map((bmi) => ({ bmi, d: squircle(...t[bmi], k) }))

const CUFF = sq({ 17: [271, 1134, 42, 23, 6], 25: [243, 1139, 48, 25, 6], 40: [152, 1153, 60, 29, 11] }, 0.86)
const HAND = sq({ 17: [274, 1174, 34, 40, 6], 25: [247, 1176, 37, 42, 6], 40: [158, 1195, 43, 46, 11] }, 0.72)
const ANKLE = sq({ 17: [401, 1375, 49, 22, 0], 25: [394, 1377, 59, 24, 0], 40: [364, 1381, 73, 26, 0] }, 0.86)
const SOLE = ([17, 25, 40] as const).map((bmi) => {
  const [cx, cy, hw, hh] = { 17: [395, 1468, 68, 13], 25: [387, 1470, 77, 14], 40: [358, 1476, 90, 15] }[bmi]
  // flat bottom, arched top: the sole's front wraps up over the toe a little
  return { bmi, d: squircle(cx, cy, hw, hh, 0, 0.9, 0.5) }
})
/** Lace panel (teal shadow, same material as the upper). */
const LACE = sq({ 17: [399, 1409, 22, 13, 0], 25: [391, 1411, 25, 14, 0], 40: [362, 1415, 29, 15, 0] }, 0.8)

/** Sneaker upper (front view): a rounded dome, toe bulk slightly to the outside. The cream sole is
 * narrower than the upper with an arched top (a toe bumper), and a teal-shadow lace panel sits on top. */
function shoe(cx: number, top: number, bottom: number, w: number): Node[] {
  const mid = (top + bottom) / 2 + 6
  return [
    [cx + 6, top, 0, w * 0.45, w * 0.5],
    [cx + w * 0.9, mid, 90, (mid - top) * 0.7, (bottom - mid) * 0.5],
    [cx + w * 0.55, bottom, 180, w * 0.25, w * 0.55],
    [cx - w * 0.55, bottom, 180, w * 0.55, w * 0.25],
    [cx - w, mid - 4, 270, (bottom - mid) * 0.55, (mid - top) * 0.75],
  ]
}
const SHOE: KF = { 17: shoe(394, 1375, 1469, 76), 25: shoe(386, 1377, 1471, 84), 40: shoe(356, 1381, 1477, 97) }

const armL = closed(ARM)
const legL = closed(LEG)
const cuffL = CUFF
const handL = HAND
const ankleL = ANKLE
const shoeL = closed(SHOE)
const soleL = SOLE

const keyframes: Record<string, PathKeyframe[]> = {
  neck: sym(NECK),
  torso: sym(TORSO),
  hemBand: sym(HEM),
  belly: sym(BELLY),
  stripe: sym(STRIPE),
  collar: sym(COLLAR),
  armL,
  armR: mirrorKeyframesX(armL),
  cuffL,
  cuffR: mirrorKeyframesX(cuffL),
  handL,
  handR: mirrorKeyframesX(handL),
  legL,
  legR: mirrorKeyframesX(legL),
  ankleL,
  ankleR: mirrorKeyframesX(ankleL),
  shoeL,
  shoeR: mirrorKeyframesX(shoeL),
  soleL,
  soleR: mirrorKeyframesX(soleL),
  laceL: LACE,
  laceR: mirrorKeyframesX(LACE),
}

// ---------------------------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------------------------

const n2 = (x: number) => Math.round(x * 100) / 100

interface Paint {
  d: string
  base: string
  shadow: string
}

/**
 * Flat fill + one shadow tone per material.
 *  1. Everything in its shadow tone (the shape, then any `paint` such as the stripe).
 *  2. The lit layer: the same path nudged toward the light at the upper right, clipped to the
 *     original, in base tones. This leaves a soft crescent on the side away from the light.
 *  3. `occlude` regions (sleeve contact, belly underside) repeat step 1 inside them, so whatever
 *     material lies under an occlusion drops to ITS shadow tone (coral → coral shadow, teal stripe
 *     → teal shadow). No third tone is ever introduced.
 */
function Shaded(props: {
  id: string
  d: string
  base: string
  shadow: string
  dx: number
  dy: number
  paint?: Paint[]
  occlude?: string[]
}) {
  const { id, d, base, shadow, dx, dy, paint = [], occlude = [] } = props
  const t = `translate(${n2(dx)} ${n2(dy)})`
  const shadowLayer = (k: string) => (
    <g key={k}>
      <path d={d} fill={shadow} />
      {paint.length > 0 && (
        <g clipPath={`url(#${id})`}>
          {paint.map((x, i) => (
            <path key={i} d={x.d} fill={x.shadow} />
          ))}
        </g>
      )}
    </g>
  )
  return (
    <g>
      <clipPath id={id}>
        <path d={d} />
      </clipPath>
      {paint.length > 0 && (
        <clipPath id={`${id}-lit`}>
          <path d={d} transform={t} />
        </clipPath>
      )}
      {occlude.map((o, i) => (
        <clipPath key={i} id={`${id}-oc${i}`}>
          <path d={o} />
        </clipPath>
      ))}
      {shadowLayer('sh')}
      <g clipPath={`url(#${id})`}>
        <path d={d} fill={base} transform={t} />
        {paint.length > 0 && (
          <g clipPath={`url(#${id}-lit)`}>
            {paint.map((x, i) => (
              <path key={i} d={x.d} fill={x.base} />
            ))}
          </g>
        )}
        {occlude.map((_, i) => (
          <g key={i} clipPath={`url(#${id}-oc${i})`}>
            {shadowLayer(`oc${i}`)}
          </g>
        ))}
      </g>
    </g>
  )
}

function render(a: StyleRenderArgs): React.ReactElement {
  const { bmi, m, f, vitality: v, idPrefix } = a
  const id = (s: string) => `${idPrefix}${s}`
  const skinF = id('skin')
  const sad = Math.max(-clamp(m, -1, 1), 0)
  const happy = Math.max(clamp(m, -1, 1), 0)

  // Posture. Slump (thin end, a little at BMI 40) and a frown drop the head and shoulders and draw
  // the shoulders in a touch; a smile lifts them. The head is translated, never scaled, and the body
  // above the chest is warped by the same amount (fading out by the waist) so the neck seam stays
  // glued to the jaw. Hands and hem stay put, so the change reads as posture, not as a shift.
  const post = 40 * v.slump + 10 * sad - 10 * happy
  const hunch = 0.08 * v.slump + 0.015 * sad
  // Shoulder droop (outer shoulders only): sags when slumped or frowning, squares up on a smile.
  const droop = 28 * v.slump + 14 * sad - 12 * happy
  const posture = (d: string) =>
    post === 0 && hunch === 0 && droop === 0
      ? d
      : warpPath(d, (x, y) => {
          const w = 1 - smoothstep(870, 1150, y)
          const ws = (1 - smoothstep(880, 1040, y)) * smoothstep(40, 200, Math.abs(x - 500))
          return [x + (500 - x) * hunch * w, y + post * w + droop * ws]
        })

  const at = (r: string) => piecewise(keyframes[r], bmi)
  const neck = posture(at('neck'))
  const torso = posture(at('torso'))
  const collar = posture(at('collar'))
  const arms = { L: posture(at('armL')), R: posture(at('armR')) }
  const stripe: Paint = { d: posture(at('stripe')), base: TEAL.base, shadow: TEAL.shadow }

  const head = {
    m,
    idPrefix,
    skinFilterId: skinF,
    // Outline-free head to match the body; features keep a soft aubergine ink.
    outline: { color: OUTLINE, width: 0 },
    ink: { color: INK, width: 11 },
    blush: v.flush,
    blushColor: BLUSH,
    // A real smile lifts tired lids about a third of the way (the eye bags stay), and the neutral face
    // stops just short of full lids, so BMI 40 reads weary rather than drowsy or tipsy.
    tired: Math.min(v.tired * (1 - 0.35 * happy), 0.85 + 0.15 * sad),
    sweat: v.sweat,
    // Late, gentle ramp: the jowls flatten the jaw into a bucket shape when pushed. The rest of the
    // fullness lives in the body (the neck flares into the collar at high BMI).
    faceFullness: 0.55 * smoothstep(0.55, 0.95, f),
  }
  const headT = `translate(0 ${n2(post)})`
  const stance = byBmi(bmi, { 17: 196, 25: 226, 40: 304 })

  return (
    <g>
      <defs>{healthFilter(skinF, bmi)}</defs>
      <g transform={`translate(0 ${FIG_Y})`}>
        {/* soft contact shadow on the floor (not a background tint) */}
        <ellipse cx={500} cy={n2(byBmi(bmi, { 17: 1479, 25: 1481, 40: 1487 }))} rx={n2(stance)} ry={24} fill={GROUND} />

        <g transform={headT}>
          <BeanHead {...head} layer="back" />
        </g>

        {/* joggers, gathered ankle cuffs, sneakers */}
        {(['L', 'R'] as const).map((s) => (
          <g key={`leg${s}`}>
            <Shaded id={id(`leg${s}`)} d={at(`leg${s}`)} base={SLATE.base} shadow={SLATE.shadow} dx={24} dy={-8} />
            <path d={at(`ankle${s}`)} fill={SLATE.shadow} />
            <Shaded id={id(`shoe${s}`)} d={at(`shoe${s}`)} base={TEAL.base} shadow={TEAL.shadow} dx={16} dy={-14} />
            <path d={at(`lace${s}`)} fill={TEAL.shadow} />
            <path d={at(`sole${s}`)} fill={CREAM} />
          </g>
        ))}

        {/* neck: in the jaw's shadow, with a thin lit strip on the light (right) side; health-filtered.
            The lit copy is shifted by about the neck width less the strip, so only a sliver stays lit. */}
        <g filter={`url(#${skinF})`}>
          <Shaded id={id('neck')} d={neck} base={SKIN.base} shadow={SKIN.shadow} dx={n2(byBmi(bmi, { 17: 86, 25: 98, 40: 150 }))} dy={0} />
        </g>

        {/* sweatshirt body; arm occlusion + belly underside in the same single shadow tone */}
        <Shaded
          id={id('torso')}
          d={torso}
          base={CORAL.base}
          shadow={CORAL.shadow}
          dx={22}
          dy={-22}
          paint={[stripe]}
          occlude={[
            at('belly'),
            // Sleeve contact shadow: the sleeve nudged inward by an offset that is 0 at the armpit and
            // grows to 10 by mid-torso, so it reads as an armpit/side shadow, not a full-length seam.
            warpPath(arms.L, (x, y) => [x + 10 * smoothstep(920, 1010, y), y + 2]),
            warpPath(arms.R, (x, y) => [x - 10 * smoothstep(920, 1010, y), y + 2]),
          ]}
        />
        <Shaded id={id('hem')} d={at('hemBand')} base={TEAL.base} shadow={TEAL.shadow} dx={22} dy={-12} />
        <Shaded id={id('collar')} d={collar} base={TEAL.base} shadow={TEAL.shadow} dx={10} dy={-10} />

        {/* sleeves, hands (skin), cuffs */}
        {(['L', 'R'] as const).map((s) => (
          <g key={`arm${s}`}>
            <Shaded id={id(`arm${s}`)} d={arms[s]} base={CORAL.base} shadow={CORAL.shadow} dx={12} dy={-12} paint={[stripe]} />
            <g filter={`url(#${skinF})`}>
              <Shaded id={id(`hand${s}`)} d={at(`hand${s}`)} base={SKIN.base} shadow={SKIN.shadow} dx={12} dy={-12} />
            </g>
            <Shaded id={id(`cuff${s}`)} d={at(`cuff${s}`)} base={TEAL.base} shadow={TEAL.shadow} dx={10} dy={-8} />
          </g>
        ))}

        <g transform={headT}>
          <BeanHead {...head} layer="front" />
        </g>
      </g>
    </g>
  )
}

export default defineStyle({
  id: 'soft-shapes',
  name: 'Soft Shapes',
  tagline: 'Outline-free rounded pastels, one soft shadow each',
  width: W,
  height: H,
  render,
  keyframes,
})
