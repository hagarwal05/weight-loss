// Forked from Bean Heads (MIT) (c) Robert Broersma — modified for Mirror
// Upstream: https://github.com/RobertBroersma/beanheads/blob/599d162baf0df31b2736ca2e7b9e2ff7baf5c37d/core/src/components/Base.tsx
// Licence: see ./LICENSE-beanheads.txt (MIT).
//
// Modifications for Mirror (REPORT §17.3 §2):
//  - head-only <g> (no <svg>, BgCircle, Mask, body Front/Back, clothing, or neck/shoulder skin wedges);
//  - no ThemeContext: every colour arrives as a prop; outline width is scalable and 0 removes it;
//  - the discrete mouth enum is replaced by ONE continuous parametric mouth driven by mood m;
//  - eyebrow angle and eye openness are driven by m; new blush / tired / faceFullness / sweat layers;
//  - optional skin-only filter (skinFilterId) for the health tint;
//  - `layer` prop so styles can put the body between the back hair and the face.
// Layer order follows upstream Base.tsx: BackHat → BackHair → face + shading → facial hair → eyes →
// mouth → FrontHair → eyebrows → FrontHat → accessory.
//
// Production port (src/avatar): strict-TS fixes, static shape layers are memoised (hair, hat, facial
// hair, glasses do not re-render while the face morphs), the chin crease fades on a frown (critique
// item 3) and `sweatSize` scales the temple drop (critique item 2).

import React, { memo } from 'react'
import { clamp, lerp, smoothstep } from '../lib/path'
import { FACE_D, FACE_SHADOW_D } from './parts/face'
import { normalEyes } from './parts/eyes/NormalEyes'
import { lashLeftLash, lashRightLash } from './parts/eyes/Lashes'
import { normalEyebrows } from './parts/eyebrows/Normal'
import { stubble } from './parts/facialHair/Stubble'
import { mediumBeard } from './parts/facialHair/MediumBeard'
import { roundGlasses } from './parts/accessories/RoundGlasses'
import { tinyGlasses } from './parts/accessories/TinyGlasses'
import { shades } from './parts/accessories/Shades'
import { shortHair } from './parts/hair/ShortHair'
import { bobHair } from './parts/hair/BobCut'
import { longHair } from './parts/hair/LongHair'
import { pixieHair } from './parts/hair/PixieCut'
import { buzzHair } from './parts/hair/BuzzCut'
import { afroHair } from './parts/hair/Afro'
import { bunHair } from './parts/hair/BunHair'
import { baldingHair } from './parts/hair/BaldingHair'
import { beanie } from './parts/hats/Beanie'
import { turban } from './parts/hats/Turban'
import { renderShape, renderShapes, type HairPart, type HatPart, type Palette, type Shape } from './shapes'
import { CLOTHING_COLORS, HAIR_COLORS, OUTLINE, SKIN_TONES, TONGUE, WHITE, type ColorPair } from './theme'

export type { ColorPair } from './theme'
export { SKIN_TONES, HAIR_COLORS, CLOTHING_COLORS, OUTLINE } from './theme'

// ---------------------------------------------------------------------------------------------
// Geometry constants (Bean Heads' 1000-unit head space; the head never scales)
// ---------------------------------------------------------------------------------------------

export const HEAD = {
  /** Neck-seam anchor: the body's neck top must meet the head here. */
  anchor: { x: 500, y: 758.7 },
  faceCenter: { x: 500, y: 500 },
  faceRadius: 266.75,
  /** Top of the face circle. Hair/hats extend ≥ 150 units above this (bun/afro/beanie to y ≈ 25–60). */
  faceTop: 233.25,
  /** Lowest point of the jaw (centre of the chin). */
  jawBottom: 755,
  /** Face circle extents in x. */
  faceLeft: 233.25,
  faceRight: 766.75,
  mouthCenter: { x: 500, y: 630 },
  eyeLeft: { x: 338.8, y: 549.1 },
  eyeRight: { x: 658.2, y: 549.3 },
} as const

export type HairStyle = 'short' | 'bob' | 'long' | 'pixie' | 'buzz' | 'afro' | 'bun' | 'balding' | 'none'
export type FacialHair = 'none' | 'stubble' | 'mediumBeard'
export type Accessory = 'none' | 'roundGlasses' | 'tinyGlasses' | 'shades'
export type Hat = 'none' | 'beanie' | 'turban'

export const HAIR_PARTS: Record<HairStyle, HairPart> = {
  short: shortHair,
  bob: bobHair,
  long: longHair,
  pixie: pixieHair,
  buzz: buzzHair,
  afro: afroHair,
  bun: bunHair,
  balding: baldingHair,
  none: { back: [], front: [] },
}

const HATS: Record<Exclude<Hat, 'none'>, HatPart> = { beanie, turban }
const FACIAL_HAIR: Record<Exclude<FacialHair, 'none'>, Shape[]> = { stubble, mediumBeard }
const ACCESSORIES: Record<Exclude<Accessory, 'none'>, Shape[]> = { roundGlasses, tinyGlasses, shades }

// ---------------------------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------------------------

export interface Stroke {
  color: string
  /** Stroke width in head units. Upstream outlines are 12. 0 removes the stroke cleanly. */
  width: number
}

export interface BeanHeadProps {
  /** Mood m ∈ [−1, 1]: −1 full frown, 0 neutral, +1 broad open smile. Default 0. */
  m?: number
  /** Skin base/shadow pair. Default SKIN_TONES.brown (#D8985D / #C6854E). */
  skin?: ColorPair
  /** Default 'short'. */
  hairStyle?: HairStyle
  /** Default HAIR_COLORS.darkBrown (#6E4530 / #5A3725). */
  hairColor?: ColorPair
  /** Silhouette outline (face, hair, hat, jowl). Default { color: '#592d3d', width: 12 }. width 0 = no outlines. */
  outline?: Stroke
  /**
   * Facial-feature ink: eye outlines, pupils, brows, mouth, glasses. Default: outline colour and
   * outline width, or width 10 when outline width is 0 (features never disappear).
   */
  ink?: Stroke
  /** Cheek flush ∈ [0, 1] (high-BMI vitality cue). Default 0. */
  blush?: number
  /** Blush colour. Default '#E8616B'. */
  blushColor?: string
  /** Tired ∈ [0, 1]: under-eye shading + heavier lids (both BMI extremes). Default 0. */
  tired?: number
  /** Face fullness ∈ [0, 1]: jowls + double chin drawn at the jaw line. The face circle never scales. Default 0. */
  faceFullness?: number
  /** Perspiration ∈ [0, 1]: sweat drops at the temples (high-BMI vitality cue). Default 0. */
  sweat?: number
  /** Temple drop size multiplier (default 1). The drop's opacity still follows `sweat`. */
  sweatSize?: number
  /** If set, every skin-coloured fill is wrapped in <g filter="url(#skinFilterId)">. */
  skinFilterId?: string
  /** Prefix for internal clipPath ids. Pass StyleRenderArgs.idPrefix (unique per figure). Default 'bh-'. */
  idPrefix?: string
  /** Override the mood-derived eye openness (e.g. for a blink). 1 = fully open, 0 = closed. */
  eyeOpenness?: number
  /** Upstream eyelashes. Default false. */
  lashes?: boolean
  /** Default 'none'. */
  facialHair?: FacialHair
  /** Default 'none'. */
  accessory?: Accessory
  /** Default 'none'. */
  hat?: Hat
  /** Default CLOTHING_COLORS.blue. */
  hatColor?: ColorPair
  /**
   * 'all' (default) renders the whole head. To put long hair behind the body, render
   * <BeanHead layer="back"/> before the body and <BeanHead layer="front"/> after it.
   */
  layer?: 'all' | 'back' | 'front'
}

interface DefaultIdentity {
  skin: ColorPair
  hairStyle: HairStyle
  hairColor: ColorPair
  outline: Stroke
  facialHair: FacialHair
  accessory: Accessory
  hat: Hat
  lashes: boolean
}

/** The default identity (the owner-approved mockup look). */
export const DEFAULT_IDENTITY: DefaultIdentity = {
  skin: SKIN_TONES.brown,
  hairStyle: 'short',
  hairColor: HAIR_COLORS.darkBrown,
  outline: { color: OUTLINE, width: 12 },
  facialHair: 'none',
  accessory: 'none',
  hat: 'none',
  lashes: false,
}

// ---------------------------------------------------------------------------------------------
// Mood-driven feature geometry (exported for tests and for styles that want to sync body cues)
// ---------------------------------------------------------------------------------------------

const f2 = (x: number) => Math.round(x * 100) / 100

/**
 * The mouth: ONE closed path of two cubics (upper lip curve + lower lip curve) centred on x = 500,
 * y ≈ 630. The command structure is identical for every m, so it lerps continuously:
 *   m ≤ 0.5   the two curves coincide: a single stroked line, arched down (frown) or up (smile);
 *   m > 0.5   the curves part into an open "D" smile whose interior is filled (teeth + tongue).
 * Amplitudes are tuned for phone size (face ≈ 55–90 pt wide): m = −1 is a deep, unmistakable frown.
 */
export function mouthGeometry(mIn: number) {
  const m = clamp(mIn, -1, 1)
  const cx = HEAD.mouthCenter.x
  const sad = Math.max(-m, 0)
  const happy = Math.max(m, 0)
  const hw = 62 - 8 * sad + 14 * happy // half-width: 54 (frown) … 62 (neutral) … 76 (smile)
  const yC = 632 + 24 * sad - 22 * happy // mouth corners: down for frown, up for smile
  const yMid = 632 - 26 * sad + 22 * happy // middle of the lip line: up for frown, down for smile
  const open = smoothstep(0.5, 1, m)
  const yU = lerp(yMid, yC + 8, open) // upper lip middle (flattens as the mouth opens)
  const yL = yMid + 30 * open // lower lip middle (drops as the mouth opens)
  const aL = hw * 0.56
  const aU = lerp(aL, hw * 0.4, open)
  const ctlU = (4 * yU - yC) / 3 // symmetric cubic: mid y = (yC + 3·ctl) / 4
  const ctlL = (4 * yL - yC) / 3
  const xl = cx - hw
  const xr = cx + hw
  const d =
    `M${f2(xl)},${f2(yC)} ` +
    `C${f2(xl + aU)},${f2(ctlU)} ${f2(xr - aU)},${f2(ctlU)} ${f2(xr)},${f2(yC)} ` +
    `C${f2(xr - aL)},${f2(ctlL)} ${f2(xl + aL)},${f2(ctlL)} ${f2(xl)},${f2(yC)} Z`
  // Upper teeth: the upper-lip curve shifted down, closed back along the upper lip.
  const tH = 16 * open
  const teeth =
    `M${f2(xl)},${f2(yC)} ` +
    `C${f2(xl + aU)},${f2(ctlU)} ${f2(xr - aU)},${f2(ctlU)} ${f2(xr)},${f2(yC)} ` +
    `L${f2(xr)},${f2(yC + tH)} ` +
    `C${f2(xr - aU)},${f2(ctlU + tH)} ${f2(xl + aU)},${f2(ctlU + tH)} ${f2(xl)},${f2(yC + tH)} Z`
  return { d, teeth, open, hw, yC, yU, yL }
}

/** Eye openness from mood, exactly REPORT §4.1: 0.85 + 0.15·max(m, 0). Drawn as a vertical squash. */
export function eyeOpennessFor(m: number): number {
  return 0.85 + 0.15 * Math.max(clamp(m, -1, 1), 0)
}

/**
 * Upper-lid cover as a fraction of eye height, at the outer and inner eye corners.
 * Frown: a tilted "sad" lid (outer corner droops). Tired: a level heavy lid.
 */
export function lidCover(m: number, tired = 0): { outer: number; inner: number } {
  const sad = Math.max(-clamp(m, -1, 1), 0)
  const t = clamp(tired, 0, 1)
  // Capped so the lid never reaches the pupil (pupil top ≈ 0.42 of eye height) when both apply.
  return { outer: Math.min(0.34 * t + 0.34 * sad, 0.42), inner: Math.min(0.34 * t + 0.02 * sad, 0.36) }
}

/**
 * Eyebrow pose from mood. Frown: brows tilt so the inner ends rise (concerned/sad, up to 16°,
 * about each brow's centre) and sit a little lower; smile: brows lift and stay level (relaxed).
 * `angle` is for the viewer-left brow; the right brow mirrors.
 */
export function browPose(mIn: number) {
  const m = clamp(mIn, -1, 1)
  const sad = Math.max(-m, 0)
  const happy = Math.max(m, 0)
  return { angle: -16 * sad, lift: 12 * sad - 12 * happy }
}

// Eye geometry measured from the upstream NormalEyes paths (resvg bbox).
const EYES = [
  { white: normalEyes[1], shadow: normalEyes[0], pupil: normalEyes[2], x0: 263, x1: 414, top: 481.9, bottom: 616.4, cx: 338.8, cy: 549.1, outerLeft: true },
  { white: normalEyes[4], shadow: normalEyes[3], pupil: normalEyes[5], x0: 583, x1: 733, top: 482.3, bottom: 616.4, cx: 658.2, cy: 549.3, outerLeft: false },
] as const
const BROW_PIVOTS = { left: { x: 338.5, y: 447 }, right: { x: 653, y: 447 } }

/**
 * Jowl / double-chin silhouette at fullness φ ∈ [0, 1]: a pear that starts tangent to the face
 * circle at the cheeks, swells outwards below them and rounds under the chin. At φ = 0 it lies
 * inside the jaw (invisible). `inset` shrinks it (for the lit inner area).
 */
export function jowlPath(phi: number, inset = 0): string {
  const p = clamp(phi, 0, 1)
  const r = HEAD.faceRadius
  const beta = (14 * Math.PI) / 180 // start point on the circle, 14° below horizontal
  const sx = r * Math.cos(beta) - inset // x offset from 500
  const sy = 500 + r * Math.sin(beta)
  const tx = -Math.sin(beta) // circle tangent (heading down, clockwise on the right side)
  const ty = Math.cos(beta)
  const R = lerp(178, 262, p) - inset // widest half-width
  const yM = lerp(672, 694, p) // height of the widest point
  const B = lerp(742, 806, p) - inset // bottom of the chin
  const L1 = lerp(30, 60, p)
  const c = lerp(34, 58, p)
  const wB = R * 0.58
  const x = 500
  const right =
    `C${f2(x + sx + tx * L1)},${f2(sy + ty * L1)} ${f2(x + R)},${f2(yM - lerp(40, 62, p))} ${f2(x + R)},${f2(yM)} ` +
    `C${f2(x + R)},${f2(yM + c)} ${f2(x + wB)},${f2(B)} ${x},${f2(B)} `
  const left =
    `C${f2(x - wB)},${f2(B)} ${f2(x - R)},${f2(yM + c)} ${f2(x - R)},${f2(yM)} ` +
    `C${f2(x - R)},${f2(yM - lerp(40, 62, p))} ${f2(x - sx - tx * L1)},${f2(sy + ty * L1)} ${f2(x - sx)},${f2(sy)} `
  return `M${f2(x - sx)},${f2(sy)} L${f2(x + sx)},${f2(sy)} ${right}${left}Z`
}

const BIG_RECT = 'M-1000,-1000H2000V3000H-1000Z'
const LASHES: Shape[] = [...lashLeftLash, ...lashRightLash]

// ---------------------------------------------------------------------------------------------
// Static shape layers. Hair, hats, facial hair and glasses never change while the face morphs, so
// they are memoised on primitive props and skipped by React on every animation frame.
// ---------------------------------------------------------------------------------------------

interface ShapeLayerProps {
  shapes: readonly Shape[]
  keyPrefix: string
  transform?: string
  skinBase: string
  skinShadow: string
  hairBase: string
  hairShadow: string
  hatBase: string
  hatShadow: string
  outlineColor: string
  outlineWidth: number
  inkColor: string
  inkWidth: number
  hasHat: boolean
  skinFilterId?: string
}

const ShapeLayer = memo(function ShapeLayer(p: ShapeLayerProps): React.ReactElement {
  const palette: Palette = {
    skin: { base: p.skinBase, shadow: p.skinShadow },
    hair: { base: p.hairBase, shadow: p.hairShadow },
    hat: { base: p.hatBase, shadow: p.hatShadow },
    outlineColor: p.outlineColor,
    outlineWidth: p.outlineWidth,
    inkColor: p.inkColor,
    inkWidth: p.inkWidth,
    white: WHITE,
    tongue: TONGUE,
    hasHat: p.hasHat,
    skinFilterId: p.skinFilterId,
  }
  return <g transform={p.transform}>{renderShapes(p.shapes, palette, p.keyPrefix)}</g>
})

// ---------------------------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------------------------

function BeanHeadImpl(props: BeanHeadProps): React.ReactElement {
  const {
    m = 0,
    skin = DEFAULT_IDENTITY.skin,
    hairStyle = DEFAULT_IDENTITY.hairStyle,
    hairColor = DEFAULT_IDENTITY.hairColor,
    outline = DEFAULT_IDENTITY.outline,
    blush = 0,
    blushColor = '#E8616B',
    tired = 0,
    faceFullness = 0,
    sweat = 0,
    sweatSize = 1,
    skinFilterId,
    idPrefix = 'bh-',
    lashes = DEFAULT_IDENTITY.lashes,
    facialHair = DEFAULT_IDENTITY.facialHair,
    accessory = DEFAULT_IDENTITY.accessory,
    hat = DEFAULT_IDENTITY.hat,
    hatColor = CLOTHING_COLORS.blue,
    layer = 'all',
  } = props
  const ink: Stroke = props.ink ?? {
    color: outline.width > 0 ? outline.color : OUTLINE,
    width: outline.width > 0 ? outline.width : 10,
  }
  const mood = clamp(m, -1, 1)
  const tiredC = clamp(tired, 0, 1)
  const phi = clamp(faceFullness, 0, 1)
  const hair = HAIR_PARTS[hairStyle] ?? HAIR_PARTS.short
  const hatPart = hat !== 'none' ? HATS[hat] : null
  const hatScale = hair.hatScale ?? 1

  const P: Palette = {
    skin,
    hair: hairColor,
    hat: hatColor,
    outlineColor: outline.color,
    outlineWidth: Math.max(0, outline.width),
    inkColor: ink.color,
    inkWidth: Math.max(0, ink.width),
    white: WHITE,
    tongue: TONGUE,
    hasHat: !!hatPart,
    skinFilterId,
  }
  const ow = P.outlineWidth
  const iw = P.inkWidth
  const id = (s: string) => `${idPrefix}${s}`
  // Skin-only filter wrapper.
  const sk = (key: string, children: React.ReactNode) =>
    skinFilterId ? (
      <g key={key} filter={`url(#${skinFilterId})`}>
        {children}
      </g>
    ) : (
      <React.Fragment key={key}>{children}</React.Fragment>
    )
  // Upstream hats scale about the centre of Bean Heads' 1000 × 990 viewBox.
  const hatTransform = (s: number) => (s === 1 ? undefined : `translate(500 495) scale(${s}) translate(-500 -495)`)
  const layer_ = (key: string, shapes: readonly Shape[], transform?: string) => (
    <ShapeLayer
      key={key}
      shapes={shapes}
      keyPrefix={key}
      transform={transform}
      skinBase={skin.base}
      skinShadow={skin.shadow}
      hairBase={hairColor.base}
      hairShadow={hairColor.shadow}
      hatBase={hatColor.base}
      hatShadow={hatColor.shadow}
      outlineColor={P.outlineColor}
      outlineWidth={P.outlineWidth}
      inkColor={P.inkColor}
      inkWidth={P.inkWidth}
      hasHat={P.hasHat}
      skinFilterId={skinFilterId}
    />
  )

  const back: React.ReactNode[] = []
  if (layer !== 'front') {
    if (hatPart && hatScale > 0 && hatPart.back.length) back.push(layer_('hat-back', hatPart.back, hatTransform(hatScale)))
    back.push(layer_('hair-back', hair.back))
  }

  // The back-only instance (long hair behind the body) never needs the face: skip building it.
  if (layer === 'back') {
    return (
      <g data-part="bean-head">
        <g data-layer="back">{back}</g>
      </g>
    )
  }

  const front: React.ReactNode[] = []
  const defs: React.ReactNode[] = []

  // --- Jowls / double chin (behind the face; the face outline is clipped away inside them) -----
  const showJowl = phi > 0.001
  if (showJowl) {
    const jowl = jowlPath(phi)
    defs.push(
      <clipPath key="cp-face" id={id('face-outline')}>
        <path d={`${BIG_RECT} ${jowl}`} clipRule="evenodd" />
      </clipPath>,
    )
    if (ow > 0) {
      front.push(<path key="jowl-ol" d={jowl} fill="none" stroke={outline.color} strokeWidth={ow} strokeLinejoin="round" />)
    }
    front.push(
      sk(
        'jowl',
        <>
          <path d={jowl} fill={skin.shadow} />
          <path d={jowlPath(phi, 18 * phi)} fill={skin.base} transform={`translate(${f2(8 * phi)} 0)`} />
        </>,
      ),
    )
  }

  // --- Face + shading (upstream) -----------------------------------------------------------------
  front.push(
    sk(
      'face',
      <>
        <path d={FACE_D} fill={skin.base} />
        <path d={FACE_SHADOW_D} fill={skin.shadow} />
      </>,
    ),
  )
  if (ow > 0) {
    front.push(
      <path
        key="face-ol"
        d={FACE_D}
        fill="none"
        stroke={outline.color}
        strokeMiterlimit={10}
        strokeWidth={ow}
        clipPath={showJowl ? `url(#${id('face-outline')})` : undefined}
      />,
    )
  }
  if (showJowl) {
    // Chin crease along the original jaw line: wide, flat and faint so it reads as the jaw edge,
    // never as a second (smiling) mouth under a frown.
    const a = 0.55 * smoothstep(0.15, 0.6, phi) * (1 - 0.5 * Math.max(-mood, 0))
    front.push(
      <path
        key="chin-crease"
        d={`M${f2(392 - 10 * phi)},${f2(736 + 4 * phi)} C452,${f2(757 + 3 * phi)} 548,${f2(757 + 3 * phi)} ${f2(608 + 10 * phi)},${f2(736 + 4 * phi)}`}
        fill="none"
        stroke={ow > 0 ? outline.color : skin.shadow}
        strokeWidth={ow > 0 ? ow * 0.6 : Math.max(iw * 0.6, 5)}
        strokeLinecap="round"
        opacity={ow > 0 ? a : Math.min(1, a * 1.6)}
      />,
    )
  }

  // --- Cheek blush ---------------------------------------------------------------------------------
  const blushA = clamp(blush, 0, 1)
  if (blushA > 0.001) {
    const cpBlush = id('blush')
    defs.push(
      <clipPath key="cp-blush" id={cpBlush}>
        <path d={FACE_D} />
        {showJowl && <path d={jowlPath(phi)} />}
      </clipPath>,
    )
    front.push(
      <g key="blush" opacity={0.62 * blushA} clipPath={`url(#${cpBlush})`}>
        <ellipse cx={318} cy={654} rx={56} ry={32} fill={blushColor} />
        <ellipse cx={682} cy={654} rx={56} ry={32} fill={blushColor} />
      </g>,
    )
  }

  // --- Facial hair (upstream draws it before the eyes) -------------------------------------------
  if (facialHair !== 'none') front.push(layer_('facial-hair', FACIAL_HAIR[facialHair]))

  // --- Tired: under-eye shading -------------------------------------------------------------------
  if (tiredC > 0.001) {
    const bags = EYES.map((e, i) => {
      const x0 = e.x0 + 14
      const x1 = e.x1 - 14
      const yTop = e.bottom + 6
      return (
        <g key={`bag${i}`}>
          <path
            d={`M${x0},${yTop} C${x0 + 22},${yTop + 40} ${x1 - 22},${yTop + 40} ${x1},${yTop} C${x1 - 26},${yTop + 24} ${x0 + 26},${yTop + 24} ${x0},${yTop} Z`}
            fill="#5E3F63"
            opacity={0.3 * tiredC}
          />
          <path
            d={`M${x0 + 12},${yTop + 14} C${x0 + 34},${yTop + 36} ${x1 - 34},${yTop + 36} ${x1 - 12},${yTop + 14}`}
            fill="none"
            stroke={ink.color}
            strokeWidth={Math.max(iw * 0.45, 4)}
            strokeLinecap="round"
            opacity={0.55 * tiredC}
          />
        </g>
      )
    })
    front.push(<g key="tired">{bags}</g>)
  }

  // --- Eyes: mood openness = vertical squash; frown/tired = upper lid ---------------------------
  const openness = clamp(props.eyeOpenness ?? eyeOpennessFor(mood), 0.05, 1)
  const lid = lidCover(mood, tiredC)
  EYES.forEach((e, i) => {
    const cpId = id(`eye${i}`)
    defs.push(
      <clipPath key={`cp-eye${i}`} id={cpId}>
        <path d={e.white.d} />
      </clipPath>,
    )
    const H = e.bottom - e.top
    const yOuter = e.top + lid.outer * H
    const yInner = e.top + lid.inner * H
    const [yLeft, yRight] = e.outerLeft ? [yOuter, yInner] : [yInner, yOuter]
    const showLid = Math.max(lid.outer, lid.inner) > 0.01
    const qy = f2((yLeft + yRight) / 2 + 8)
    const lidEdge = `M${e.x0 - 10},${f2(yLeft)} Q${e.cx},${qy} ${e.x1 + 10},${f2(yRight)}`
    const lidFill =
      `M${e.x0 - 10},${e.top - 30} L${e.x1 + 10},${e.top - 30} L${e.x1 + 10},${f2(yRight)} ` +
      `Q${e.cx},${qy} ${e.x0 - 10},${f2(yLeft)} Z`
    front.push(
      <g key={`eye${i}`} transform={`translate(0 ${f2(e.cy)}) scale(1 ${f2(openness)}) translate(0 ${f2(-e.cy)})`}>
        {renderShape(e.shadow, P, 'sh')}
        <path d={e.white.d} fill={WHITE} />
        {renderShape(e.pupil, P, 'pu')}
        {showLid && (
          <g clipPath={`url(#${cpId})`}>
            {sk('lid', <path d={lidFill} fill={skin.base} />)}
            {iw > 0 && <path d={lidEdge} fill="none" stroke={ink.color} strokeWidth={iw * 0.9} strokeLinecap="round" />}
          </g>
        )}
        {iw > 0 && <path d={e.white.d} fill="none" stroke={ink.color} strokeWidth={iw} strokeMiterlimit={10} />}
      </g>,
    )
  })
  if (lashes) {
    front.push(
      <g key="lashes" transform="translate(0 -5)">
        {renderShapes(LASHES, P, 'la')}
      </g>,
    )
  }

  // --- Mouth: one continuous parametric path --------------------------------------------------------
  const mg = mouthGeometry(mood)
  const mouthW = Math.max(iw * 1.1, 9)
  if (mg.open > 0.001) {
    const cpMouth = id('mouth')
    defs.push(
      <clipPath key="cp-mouth" id={cpMouth}>
        <path d={mg.d} />
      </clipPath>,
    )
    front.push(
      <g key="mouth-inside">
        <path d={mg.d} fill={ink.color} />
        <g clipPath={`url(#${cpMouth})`}>
          <ellipse cx={500} cy={f2(mg.yL + 2)} rx={f2(mg.hw * 0.55)} ry={f2(9 + 20 * mg.open)} fill={TONGUE} />
          <path d={mg.teeth} fill={WHITE} />
        </g>
      </g>,
    )
  }
  front.push(
    <path
      key="mouth"
      d={mg.d}
      fill="none"
      stroke={ink.color}
      strokeWidth={mouthW}
      strokeLinejoin="round"
      strokeLinecap="round"
    />,
  )

  // --- Front hair, brows, front hat, accessory (upstream order) ---------------------------------
  front.push(layer_('hair-front', hair.front))

  const pose = browPose(mood)
  const [browR, browL] = normalEyebrows // upstream order: right (x 588–718), then left (x 273–403)
  front.push(
    <g key="brows" transform={`translate(0 ${f2(pose.lift)})`}>
      <g transform={`rotate(${f2(pose.angle)} ${BROW_PIVOTS.left.x} ${BROW_PIVOTS.left.y})`}>{renderShape(browL, P, 'bl')}</g>
      <g transform={`rotate(${f2(-pose.angle)} ${BROW_PIVOTS.right.x} ${BROW_PIVOTS.right.y})`}>{renderShape(browR, P, 'br')}</g>
    </g>,
  )

  if (hatPart && hatScale > 0) {
    front.push(layer_('hat-front', hatPart.front, hatTransform(hatScale)))
  }
  if (accessory !== 'none') front.push(layer_('accessory', ACCESSORIES[accessory]))

  // --- Sweat drops at the temples --------------------------------------------------------------------
  const sw = clamp(sweat, 0, 1)
  if (sw > 0.001) {
    const drop = (x: number, y: number, s: number, key: string, a: number) => (
      <g key={key} transform={`translate(${x} ${y}) scale(${f2(s)})`} opacity={a}>
        <path
          d="M0,-30 C10,-14 18,-2 18,10 C18,21 10,28 0,28 C-10,28 -18,21 -18,10 C-18,-2 -10,-14 0,-30 Z"
          fill="#A8DDF5"
          stroke={ink.color}
          strokeWidth={iw > 0 ? 6 : 0}
          strokeLinejoin="round"
        />
        <ellipse cx={-6} cy={8} rx={4.5} ry={7} fill={WHITE} opacity={0.9} />
      </g>
    )
    front.push(drop(748, 408, (0.75 + 0.45 * sw) * sweatSize, 'sweat1', smoothstep(0, 0.25, sw)))
    front.push(drop(258, 448, (0.65 + 0.35 * sw) * sweatSize, 'sweat2', smoothstep(0.45, 0.75, sw)))
  }

  return (
    <g data-part="bean-head">
      {defs.length > 0 && <defs>{defs}</defs>}
      {layer !== 'front' && <g data-layer="back">{back}</g>}
      <g data-layer="front">{front}</g>
    </g>
  )
}

/** Memoised: callers keep palette/stroke props referentially stable, so unchanged heads cost nothing per frame. */
export const BeanHead = memo(BeanHeadImpl)
