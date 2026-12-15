/**
 * bean-classic — "Bean Classic": the faithful continuation of Bean Heads below the neck.
 *
 * Rendering language copied from the head (not its paths): 12-unit #592d3d outlines, flat fills,
 * exactly one darker shadow tone per material laid as a lower-left crescent (the same light
 * direction as Bean Heads' face shading), round chunky sticker-like shapes.
 * Outfit: crew-neck short-sleeve tee in the teal-green accent, dark slate trousers, coral sneakers
 * with a warm-light sole. Mitten hands (thumb only). Belly-forward (android) weight template.
 *
 * Every morphing region is ONE closed cubic path (M + n·C + Z) authored as a node table with the
 * BMI 17 / 25 / 40 positions side by side (see nodes.ts), so the three keyframes share one command
 * structure by construction. Posture (slump, mood shrug) is a smooth JS warp applied after the
 * lerp; it never changes the structure and never scales the head.
 */
import React from 'react'
import { BeanHead, DEFAULT_IDENTITY, OUTLINE } from '../../head/BeanHead'
import { healthFilter } from '../../lib/params'
import { clamp, mirrorKeyframesX, parsePath, piecewise, serializePath, smoothstep, type PathKeyframe } from '../../lib/path'
import { defineStyle, KEYFRAME_BMIS, type StyleRenderArgs } from '../types'
import { CX, loopPath, symPath, type Node } from './nodes'

const W = 1000
const H = 2300

// ---------------------------------------------------------------------------------------------
// Palette (REPORT §8.5, oklch converted to sRGB hex and gamut-mapped by hand)
// ---------------------------------------------------------------------------------------------
const TEE_C = { base: '#04b991', shadow: '#02a683' } // oklch(70% 0.14 170) / oklch(64.5% 0.13 171)
const SLATE = { base: '#445469', shadow: '#334256' } // oklch(44% 0.04 255) / oklch(37.5% 0.04 255)
const CORAL = { base: '#f37e61', shadow: '#e06d53' } // oklch(72% 0.15 35) / oklch(66.5% 0.15 34)
const SOLE = '#fcf8f1' // oklch(98% 0.01 80), the warm light base
const RIM = '#ffffff' // die-cut sticker border
const RIM_W = 22 // border width beyond the outline, canvas units (≈ 2.3 pt on the phone)
const LIFT = '#e6dccd' // flat offset "peel" shadow under the sticker, oklch(89.5% 0.02 78)
const LIFT_OFF: [number, number] = [8, 14]
const SKIN = DEFAULT_IDENTITY.skin
const OL = 12

// ---------------------------------------------------------------------------------------------
// Node tables: [BMI 17, BMI 25, BMI 40]. dx = distance left of the centre line.
// ---------------------------------------------------------------------------------------------

/** Neck: tucks under the jaw (y 690), flares into the shoulders, hidden under the tee below. */
const NECK = {
  top: { dx: 0, y: 690 } as Node,
  left: [
    { dx: [56, 64, 94], y: 690, c: true },
    { dx: [57, 66, 96], y: [760, 762, 772] },
    { dx: [88, 100, 134], y: [806, 808, 822] },
    { dx: [126, 140, 180], y: [862, 864, 886] },
  ] as Node[],
  bottom: { dx: 0, y: [872, 874, 898], c: true } as Node,
}

/**
 * The tee as ONE piece (Bean Heads draws its shirts as one block): round crew neckline →
 * trapezius → shoulder → cap sleeve (flaring out over the upper arm) → sleeve opening → rounded
 * armpit → flank → belly → hip → hem. The arms are drawn behind it and come out of the sleeves.
 */
const TEE = {
  top: { dx: 0, y: [824, 828, 852] } as Node, // front of the neckline
  left: [
    { dx: [42, 48, 64], y: [816, 820, 842] }, // round crew curve
    { dx: [72, 84, 112], y: [788, 790, 806], c: true }, // neckline corner
    { dx: [124, 148, 204], y: [804, 808, 824] }, // trapezius slope
    { dx: [162, 198, 266], y: [832, 838, 858] }, // shoulder top
    { dx: [194, 240, 316], y: [878, 886, 916] }, // deltoid / sleeve top
    { dx: [216, 268, 350], y: [962, 972, 1004] }, // sleeve outer
    { dx: [236, 296, 390], y: [1046, 1058, 1094], c: true }, // sleeve opening, outer
    { dx: [164, 212, 296], y: [1066, 1080, 1120], c: true }, // sleeve opening, inner = armpit corner
    { dx: [154, 208, 312], y: [1130, 1140, 1164] }, // flank
    { dx: [150, 214, 340], y: [1226, 1230, 1256] }, // belly (widest at BMI 40)
    { dx: [160, 222, 320], y: [1388, 1394, 1426] }, // hip
    { dx: [160, 220, 306], y: [1462, 1470, 1494], t: 0.55 }, // hem corner
  ] as Node[],
  bottom: { dx: 0, y: [1470, 1482, 1530] } as Node, // the belly drops the hem's middle
}

/** Crew-neck rib band lying on the neckline. */
const COLLAR = {
  top: { dx: 0, y: [824, 828, 852] } as Node,
  left: [
    { dx: [42, 48, 64], y: [816, 820, 842] },
    { dx: [72, 84, 112], y: [788, 790, 806], c: true },
    { dx: [100, 113, 144], y: [794, 797, 814], c: true },
    { dx: [58, 66, 86], y: [846, 851, 876] },
  ] as Node[],
  bottom: { dx: 0, y: [856, 861, 888] } as Node,
}

/**
 * Chest pocket (wearer's left, so it is authored on the viewer-left and mirrored): flat top,
 * rounded bottom. It rides on the chest, moving outward and growing a little with the chest.
 */
const POCKET = (() => {
  const cx: [number, number, number] = [88, 112, 156]
  const w: [number, number, number] = [76, 84, 96]
  const top: [number, number, number] = [928, 938, 970]
  const h: [number, number, number] = [82, 88, 96]
  const at3 = (fn: (k: number) => number): [number, number, number] => [fn(0), fn(1), fn(2)]
  return [
    { dx: at3((k) => cx[k] + w[k] / 2), y: top, c: true }, // top outer corner
    { dx: at3((k) => cx[k] + w[k] / 2), y: at3((k) => top[k] + h[k] * 0.62), a: 90, t: 0.9 }, // outer side
    { dx: at3((k) => cx[k]), y: at3((k) => top[k] + h[k]), a: 0, t: 0.95 }, // bottom
    { dx: at3((k) => cx[k] - w[k] / 2), y: at3((k) => top[k] + h[k] * 0.62), a: -90, t: 0.9 }, // inner side
    { dx: at3((k) => cx[k] - w[k] / 2), y: top, c: true }, // top inner corner
  ] as Node[]
})()

/** Per-keyframe value helper: [BMI 17, BMI 25, BMI 40]. */
type T3 = readonly [number, number, number]
const at = (fn: (k: number) => number): [number, number, number] => [fn(0), fn(1), fn(2)]

/**
 * Mitten hand (thumb only), front view, viewer-left side, hanging from the wrist. Authored in hand
 * coordinates: u = offset TOWARD the body from the hand centre, v = drop below the wrist, both
 * × the per-keyframe hand scale. `a` = direction of travel (down the outside, across the
 * fingertips, up the inside, round the thumb lobe, back to the inner wrist).
 */
function mitten(wo: T3, wi: T3, yw: T3, s: T3): Node[] {
  const c = (k: number) => (wo[k] + wi[k]) / 2 + 2 * s[k] // hand centre dx (a touch outward)
  const N = (u: number, v: number, extra: Partial<Node> = {}): Node => ({
    dx: at((k) => c(k) - u * s[k]),
    y: at((k) => yw[k] + v * s[k]),
    ...extra,
  })
  return [
    N(-38, 60, { a: 95 }), // outer palm
    N(-2, 118, { a: 0, t: 1.05 }), // fingertips
    N(33, 86, { a: -88, t: 0.9 }), // inner fingers
    N(26, 64, { c: true, t: 0.5 }), // thumb crotch (a short notch)
    N(45, 54, { a: -85, t: 0.85 }), // thumb tip
    N(36, 24, { a: -120, t: 0.8 }), // top of the thumb
  ]
}

const WRIST_O: T3 = [248, 322, 422]
const WRIST_I: T3 = [214, 276, 368]
const WRIST_Y: T3 = [1392, 1398, 1404]
const HAND_S: T3 = [0.96, 1.08, 1.2]

/**
 * Viewer-left arm + mitten hand, one closed path. Hangs slightly away from the body at every BMI
 * (the gap narrows but never closes, so no slivers appear mid-morph); its rounded top hides
 * inside the sleeve. Elbow ≈ 44 → 64 → 90 units thick.
 */
const ARM: Node[] = [
  { dx: [208, 258, 332], y: [962, 972, 1004] }, // top outer (inside the sleeve)
  { dx: [228, 288, 384], y: [1044, 1056, 1092] }, // outer, at the sleeve opening
  { dx: [242, 316, 438], y: [1218, 1226, 1246] }, // outer elbow
  { dx: WRIST_O, y: WRIST_Y }, // outer wrist
  ...mitten(WRIST_O, WRIST_I, WRIST_Y, HAND_S),
  { dx: WRIST_I, y: WRIST_Y }, // inner wrist
  { dx: [198, 252, 350], y: [1220, 1228, 1248] }, // inner elbow
  { dx: [182, 226, 300], y: [1060, 1072, 1110] }, // inner, at the sleeve opening
  { dx: [180, 224, 296], y: [972, 982, 1016] }, // inner top (inside the sleeve)
  { dx: [194, 242, 314], y: [930, 938, 968] }, // top (inside the sleeve)
]

/** Trousers: both legs as one path; the crotch is the bottom axis node. */
const TROUSERS = {
  top: { dx: 0, y: [1360, 1366, 1392] } as Node,
  left: [
    { dx: [146, 206, 296], y: [1368, 1374, 1402] }, // waist (hidden under the tee)
    { dx: [152, 212, 300], y: [1500, 1508, 1544] }, // hip (just inside the tee hem)
    { dx: [136, 188, 262], y: [1790, 1796, 1814] }, // outer knee
    { dx: [130, 170, 218], y: [2104, 2106, 2108], c: true }, // outer hem
    { dx: [56, 64, 82], y: [2110, 2112, 2114], c: true }, // inner hem
    { dx: [40, 46, 60], y: [1800, 1806, 1840] }, // inner knee
  ] as Node[],
  bottom: { dx: 0, y: [1590, 1598, 1676], c: true } as Node,
}

/**
 * Viewer-left sneaker, front view: a low, wide, rounded toe box (a bean) turned slightly outward,
 * on a flat cream sole band. The top hides under the trouser hem.
 */
const SHOE_C: T3 = [100, 122, 158] // centre dx (a little outside the leg centre: feet turn out)
const SHOE_HW: T3 = [76, 86, 100] // half-width
const shoeNodes = (): Node[] => [
  { dx: SHOE_C, y: 2088, a: 180 }, // top (hidden under the trousers)
  { dx: at((k) => SHOE_C[k] + SHOE_HW[k] * 0.86), y: 2120 }, // outer shoulder of the toe box
  { dx: at((k) => SHOE_C[k] + SHOE_HW[k] + 4), y: 2172, t: 0.8 }, // outer sole corner
  { dx: at((k) => SHOE_C[k] + 6), y: 2194, a: 0 }, // sole centre
  { dx: at((k) => SHOE_C[k] - SHOE_HW[k] + 10), y: 2174, t: 0.8 }, // inner sole corner
  { dx: at((k) => SHOE_C[k] - SHOE_HW[k] * 0.78), y: 2124 }, // inner shoulder
]

// ---------------------------------------------------------------------------------------------
// Keyframes
// ---------------------------------------------------------------------------------------------
const K = KEYFRAME_BMIS.map((bmi, k) => ({ bmi, k }))
const sym = (s: { top: Node; left: Node[]; bottom: Node }): PathKeyframe[] => K.map(({ bmi, k }) => ({ bmi, d: symPath(s.top, s.left, s.bottom, k) }))
const loop = (nodes: Node[]): PathKeyframe[] => K.map(({ bmi, k }) => ({ bmi, d: loopPath(nodes, k) }))

const leftArm = loop(ARM)
const leftShoe = loop(shoeNodes())
const pocket = mirrorKeyframesX(loop(POCKET))

const keyframes: Record<string, PathKeyframe[]> = {
  neck: sym(NECK),
  tee: sym(TEE),
  collar: sym(COLLAR),
  pocket,
  trousers: sym(TROUSERS),
  leftArm,
  rightArm: mirrorKeyframesX(leftArm),
  leftShoe,
  rightShoe: mirrorKeyframesX(leftShoe),
}

// ---------------------------------------------------------------------------------------------
// Posture: a smooth vertical warp (head drop / shoulder shrug) applied after the lerp.
// ---------------------------------------------------------------------------------------------
interface Posture {
  head: number // head + neck top dy
  shoulder: number // whole shoulder line dy
  droop: number // extra drop at the shoulder tips (sloped, rounded shoulders)
  narrow: number // shoulder narrowing fraction
}

/**
 * Smooth warp of every node and handle; command structure is untouched. `rigid` moves the whole
 * path by the warp at its centre instead (small flat details such as the pocket stay square).
 */
function warp(d: string, p: Posture, rigid = false): string {
  if (!p.head && !p.shoulder && !p.droop && !p.narrow) return d
  const dyAt = (x: number, y: number) => {
    const a = smoothstep(770, 850, y) // 0 in the head band, 1 in the shoulder band
    const fade = 1 - smoothstep(900, 1200, y) // shoulders only; hands and legs stay put
    const tip = smoothstep(70, 230, Math.abs(x - CX))
    return p.head * (1 - a) + (p.shoulder + p.droop * tip) * a * fade
  }
  const nx = (x: number, y: number) => {
    const w = smoothstep(780, 860, y) * (1 - smoothstep(940, 1220, y))
    return CX + (x - CX) * (1 - p.narrow * w)
  }
  const cmds = parsePath(d)
  let ox = 0
  let oy = 0
  if (rigid) {
    const pts = cmds.flatMap((c) => (c.args.length >= 2 ? [[c.args[c.args.length - 2], c.args[c.args.length - 1]]] : []))
    const cx = pts.reduce((t, q) => t + q[0], 0) / pts.length
    const cy = pts.reduce((t, q) => t + q[1], 0) / pts.length
    ox = nx(cx, cy) - cx
    oy = dyAt(cx, cy)
  }
  return serializePath(
    cmds.map((c) => {
      const a = [...c.args]
      for (let i = 0; i + 1 < a.length; i += 2) {
        const x = a[i]
        const y = a[i + 1]
        a[i] = rigid ? x + ox : nx(x, y)
        a[i + 1] = rigid ? y + oy : y + dyAt(x, y)
      }
      return { cmd: c.cmd, args: a }
    }),
  )
}

/** Rotate a path about (px, py) by `deg` (SVG sense: positive = clockwise on screen). */
function rotatePath(d: string, deg: number, px: number, py: number): string {
  if (!deg) return d
  const r = (deg * Math.PI) / 180
  const cs = Math.cos(r)
  const sn = Math.sin(r)
  return serializePath(
    parsePath(d).map((c) => {
      const a = [...c.args]
      for (let i = 0; i + 1 < a.length; i += 2) {
        const x = a[i] - px
        const y = a[i + 1] - py
        a[i] = px + x * cs - y * sn
        a[i + 1] = py + x * sn + y * cs
      }
      return { cmd: c.cmd, args: a }
    }),
  )
}

// ---------------------------------------------------------------------------------------------
// Rendering helpers
// ---------------------------------------------------------------------------------------------
const n2 = (x: number) => Math.round(x * 100) / 100

/**
 * One material: flat base, ONE darker shadow tone as a lower-left crescent (the piece minus a copy
 * of itself shifted up-right, Bean Heads' face-shading direction), then the outline on top.
 */
function Piece(props: { id: string; d: string; color: { base: string; shadow: string }; shift: [number, number]; extra?: React.ReactNode; filter?: string }) {
  const { id, d, color, shift, extra, filter } = props
  const body = (
    <>
      <clipPath id={id}>
        <path d={d} />
      </clipPath>
      <g clipPath={`url(#${id})`}>
        <path d={d} fill={color.shadow} />
        <path d={d} fill={color.base} transform={`translate(${n2(shift[0])} ${n2(shift[1])})`} />
        {extra}
      </g>
    </>
  )
  return (
    <g>
      {filter ? <g filter={`url(#${filter})`}>{body}</g> : body}
      <path d={d} fill="none" stroke={OUTLINE} strokeWidth={OL} strokeLinejoin="round" strokeLinecap="round" />
    </g>
  )
}

function render(a: StyleRenderArgs): React.ReactElement {
  const { bmi, m, f, vitality: v, idPrefix } = a
  const id = (s: string) => `${idPrefix}${s}`
  const skinF = id('skin')
  const sad = Math.max(-m, 0)
  const happy = Math.max(m, 0)

  // Posture: slump (underweight, a little at BMI 40) + mood shrug (smile lifts, frown drops).
  const posture: Posture = {
    head: 44 * v.slump + 8 * sad - 6 * happy,
    shoulder: 12 * v.slump + 6 * sad - 12 * happy,
    droop: 46 * v.slump + 14 * sad - 4 * happy,
    narrow: 0.045 * v.slump,
  }
  const d = (region: string) => warp(piecewise(keyframes[region], bmi), posture)
  // Mood body language: on a smile the arms swing a few degrees outward (open, buoyant); on a
  // frown they hang straight. Pivot sits inside the sleeve, so the arm top stays hidden.
  const swing = happy * lerpBmi(bmi, 3.4, 3.2, 1.6) // less room to swing at BMI 40
  const pivotDx = lerpBmi(bmi, 196, 238, 318)
  const pivotY = lerpBmi(bmi, 990, 1000, 1034) + posture.shoulder
  const arm = (side: 'left' | 'right') =>
    side === 'left'
      ? rotatePath(d('leftArm'), swing, CX - pivotDx, pivotY)
      : rotatePath(d('rightArm'), -swing, CX + pivotDx, pivotY)

  const head = {
    m,
    idPrefix,
    skinFilterId: skinF,
    blush: v.flush,
    tired: v.tired * (1 - 0.3 * happy), // a real smile lifts tired lids a little (still visibly tired)
    sweat: v.sweat,
    faceFullness: 0.6 * smoothstep(0.5, 0.92, f), // fuller face from BMI 25 up; capped below the boxy max
  }
  const headT = `translate(0 ${n2(posture.head)})`
  const sole = <rect x={0} y={2166} width={W} height={60} fill={SOLE} />
  const regions = ['neck', 'leftShoe', 'rightShoe', 'trousers', 'leftArm', 'rightArm', 'tee'] as const
  const rd = Object.fromEntries(
    regions.map((r) => [r, r === 'leftArm' ? arm('left') : r === 'rightArm' ? arm('right') : d(r)]),
  ) as Record<(typeof regions)[number], string>
  const rimStroke = OL + 2 * RIM_W
  /** The whole silhouette (body regions + a head drawn in one flat colour), fattened by RIM_W. */
  const rim = (key: string, color: string, transform?: string) => (
    <g key={key} data-part={`sticker-${key}`} transform={transform}>
      {regions.map((r) => (
        <path key={r} d={rd[r]} fill={color} stroke={color} strokeWidth={rimStroke} strokeLinejoin="round" />
      ))}
      <g transform={headT}>
        <BeanHead
          idPrefix={id(`${key}-`)}
          m={m}
          faceFullness={head.faceFullness}
          skin={{ base: color, shadow: color }}
          hairColor={{ base: color, shadow: color }}
          outline={{ color, width: rimStroke }}
          ink={{ color, width: 1 }}
        />
      </g>
    </g>
  )

  return (
    <g>
      <defs>{healthFilter(skinF, bmi)}</defs>
      {/* die-cut sticker: a flat offset "peel" shadow, then the white border, behind everything */}
      {rim('lift', LIFT, `translate(${LIFT_OFF[0]} ${LIFT_OFF[1]})`)}
      {rim('rim', RIM)}
      <g transform={headT}>
        <BeanHead {...head} layer="back" />
      </g>
      <Piece id={id('neck')} d={rd.neck} color={SKIN} shift={[14, 30]} filter={skinF} />
      <Piece id={id('shoe-l')} d={rd.leftShoe} color={CORAL} shift={[18, -14]} extra={sole} />
      <Piece id={id('shoe-r')} d={rd.rightShoe} color={CORAL} shift={[18, -14]} extra={sole} />
      <Piece id={id('trousers')} d={rd.trousers} color={SLATE} shift={[34, -6]} />
      <Piece id={id('arm-l')} d={rd.leftArm} color={SKIN} shift={[20, -8]} filter={skinF} />
      <Piece id={id('arm-r')} d={rd.rightArm} color={SKIN} shift={[20, -8]} filter={skinF} />
      <Piece id={id('tee')} d={rd.tee} color={TEE_C} shift={[42, -lerpBmi(bmi, 20, 22, 38)]} />
      <path d={d('collar')} fill={TEE_C.shadow} stroke={OUTLINE} strokeWidth={OL} strokeLinejoin="round" />
      <path d={warp(piecewise(keyframes.pocket, bmi), posture, true)} fill={TEE_C.base} stroke={OUTLINE} strokeWidth={OL} strokeLinejoin="round" />
      <g transform={headT}>
        <BeanHead {...head} layer="front" />
      </g>
    </g>
  )
}

function lerpBmi(bmi: number, a17: number, a25: number, a40: number): number {
  if (bmi <= 25) return a17 + (a25 - a17) * clamp((bmi - 17) / 8, 0, 1)
  return a25 + (a40 - a25) * clamp((bmi - 25) / 15, 0, 1)
}

export default defineStyle({
  id: 'bean-classic',
  name: 'Bean Classic',
  tagline: 'Bean Heads, continued: chunky die-cut sticker shapes',
  width: W,
  height: H,
  render,
  keyframes,
})
