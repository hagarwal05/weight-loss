/**
 * The True Proportions body (everything below the head) as two memoised layers: LowerBody (shoes,
 * jeans) and Torso (neck, arms, hands, tee). Props are primitives and the pose (shoulder drop,
 * breathing, hop) lives on wrapper <g>s in Figure, so React skips both layers on every frame where
 * only the mood, a blink or a reaction changes; only a BMI morph re-evaluates the 21 paths.
 *
 * Skin FILLS go through the health filter; every skin OUTLINE is drawn outside it, so the body
 * line stays exactly OUTLINE_COLOR like the head's. Clothing is never filtered.
 */
import { memo, type CSSProperties, type ReactElement } from 'react'
import { markAt, regionPath, type BodyPlan } from './templates'
import type { RegionName } from './template'

/** Inline style carrying CSS custom properties (the breathing animation reads them). */
export type CssVars = CSSProperties & Record<`--${string}`, string | number>

/** Warm dark brown outline, oklch(38% 0.05 41). Shared by the head and the body. */
export const OUTLINE_COLOR = '#59392d'
export const OUTLINE_WIDTH = 8

/** REPORT §8.5 palette, hex (resvg does not parse oklch). The tee colour comes from the look. */
const DENIM = '#4476b7'
const DENIM_SHADOW = '#365e98'
const SNEAKER = '#fcf8f1'
const SNEAKER_SHADOW = '#e1dacf'
const CORAL = '#f37e61'

const n2 = (v: number): number => Math.round(v * 100) / 100

interface Shared {
  plan: BodyPlan
  /** BMI the SHAPE is drawn at (after the bodyChanges setting). */
  bmi: number
  idPrefix: string
}

const outline = { stroke: OUTLINE_COLOR, strokeWidth: OUTLINE_WIDTH, strokeLinejoin: 'round' as const }

// ---------------------------------------------------------------------------------------------
// Shoes + jeans
// ---------------------------------------------------------------------------------------------

function LowerBodyImpl({ plan, bmi, idPrefix }: Shared): ReactElement {
  const id = (s: string) => `${idPrefix}${s}`
  const d = (name: RegionName) => regionPath(plan, name, bmi)
  const mark = (key: Parameters<typeof markAt>[1]) => markAt(plan, key, bmi)
  const ol = outline

  const p = {
    legL: d('legL'),
    legR: d('legR'),
    legShadeL: d('legShadeL'),
    legShadeR: d('legShadeR'),
    hemShadow: d('hemShadow'),
    cuffL: d('cuffL'),
    cuffR: d('cuffR'),
    shoeL: d('shoeL'),
    shoeR: d('shoeR'),
  }
  const kneeX = mark('kneeX')
  const kneeY = mark('kneeY')
  const kneeHalf = mark('kneeW') * 0.42
  const shoeCx = mark('shoeCx')
  const shoeW = mark('shoeW')
  const pocketX0 = mark('pocketX0')
  const pocketX1 = mark('pocketX1')
  const pocketY0 = mark('pocketY0')
  const pocketY1 = mark('pocketY1')
  const cp = { legs: id('cp-legs'), legL: id('cp-legL'), legR: id('cp-legR'), shoeL: id('cp-shoeL'), shoeR: id('cp-shoeR') }

  // Knee hint: a short, soft crease on each knee (outline colour, low alpha) so the knee reads.
  const knee = (side: -1 | 1) => {
    const cx = side < 0 ? kneeX : 1000 - kneeX
    return (
      <path
        d={`M${n2(cx - kneeHalf)},${n2(kneeY + 6)} C${n2(cx - kneeHalf * 0.4)},${n2(kneeY - 10)} ${n2(cx + kneeHalf * 0.4)},${n2(kneeY - 10)} ${n2(cx + kneeHalf)},${n2(kneeY + 6)}`}
        fill="none"
        stroke={OUTLINE_COLOR}
        strokeWidth={6}
        strokeLinecap="round"
        opacity={0.35}
      />
    )
  }

  // Sneaker details (clipped to the shoe): one shadow tone for the sole, a coral midsole stripe.
  const shoeDetail = (side: -1 | 1) => {
    const cx = side < 0 ? shoeCx : 1000 - shoeCx
    const x = n2(cx - shoeW * 1.8)
    const w = n2(shoeW * 3.6)
    return (
      <g clipPath={`url(#${side < 0 ? cp.shoeL : cp.shoeR})`}>
        <rect x={x} y={2662} width={w} height={40} fill={SNEAKER_SHADOW} />
        <rect x={x} y={2650} width={w} height={13} fill={CORAL} />
      </g>
    )
  }

  // Jeans front-pocket openings: a soft curve from under the tee hem to the side seam.
  const pocket = (side: -1 | 1) => {
    const X = (x: number) => n2(side < 0 ? x : 1000 - x)
    return (
      <path
        d={`M${X(pocketX0)},${n2(pocketY0 - 30)} C${X(pocketX0 - 6)},${n2(pocketY1 - 10)} ${X(pocketX1 + 30)},${n2(pocketY1)} ${X(pocketX1 - 10)},${n2(pocketY1 + 4)}`}
        fill="none"
        stroke={OUTLINE_COLOR}
        strokeWidth={6}
        strokeLinecap="round"
        opacity={0.5}
      />
    )
  }

  return (
    <g data-part="lower-body">
      <defs>
        <clipPath id={cp.legs}>
          <path d={p.legL} />
          <path d={p.legR} />
        </clipPath>
        <clipPath id={cp.legL}>
          <path d={p.legL} />
        </clipPath>
        <clipPath id={cp.legR}>
          <path d={p.legR} />
        </clipPath>
        <clipPath id={cp.shoeL}>
          <path d={p.shoeL} />
        </clipPath>
        <clipPath id={cp.shoeR}>
          <path d={p.shoeR} />
        </clipPath>
      </defs>

      {/* Shoes, then legs over the shoe tops. */}
      <path d={p.shoeL} fill={SNEAKER} />
      <path d={p.shoeR} fill={SNEAKER} />
      {shoeDetail(-1)}
      {shoeDetail(1)}
      <path d={p.shoeL} fill="none" {...ol} />
      <path d={p.shoeR} fill="none" {...ol} />

      <path d={p.legL} fill={DENIM} {...ol} />
      <path d={p.legR} fill={DENIM} {...ol} />
      {/* One denim shadow tone: the tee's cast shadow under the hem. */}
      <g clipPath={`url(#${cp.legs})`}>
        <path d={p.hemShadow} fill={DENIM_SHADOW} />
        <path d={p.cuffL} fill={DENIM_SHADOW} />
        <path d={p.cuffR} fill={DENIM_SHADOW} />
      </g>
      <g clipPath={`url(#${cp.legL})`}>
        <path d={p.legShadeL} fill={DENIM_SHADOW} />
        {knee(-1)}
        {pocket(-1)}
      </g>
      <g clipPath={`url(#${cp.legR})`}>
        <path d={p.legShadeR} fill={DENIM_SHADOW} />
        {knee(1)}
        {pocket(1)}
      </g>
      {/* Re-stroke the legs so the inner seam stays crisp over the shade bands. */}
      <path d={p.legL} fill="none" {...ol} />
      <path d={p.legR} fill="none" {...ol} />
    </g>
  )
}

export const LowerBody = memo(LowerBodyImpl)

// ---------------------------------------------------------------------------------------------
// Neck, arms, hands, tee
// ---------------------------------------------------------------------------------------------

export interface TorsoProps extends Shared {
  skinBase: string
  skinShadow: string
  teeBase: string
  teeShadow: string
  /** Id of the skin health filter, or undefined when it would be the identity (skipped: cheaper). */
  skinFilterId: string | undefined
}

function TorsoImpl({ plan, bmi, idPrefix, skinBase, skinShadow, teeBase, teeShadow, skinFilterId }: TorsoProps): ReactElement {
  const id = (s: string) => `${idPrefix}${s}`
  const d = (name: RegionName) => regionPath(plan, name, bmi)
  const ol = outline
  const skinFilter = skinFilterId ? `url(#${skinFilterId})` : undefined
  const p = {
    tee: d('tee'),
    teeShade: d('teeShade'),
    collar: d('collar'),
    sleeveL: d('sleeveL'),
    sleeveR: d('sleeveR'),
    neck: d('neck'),
    armL: d('armL'),
    armR: d('armR'),
    handL: d('handL'),
    handR: d('handR'),
    armShadeL: d('armShadeL'),
    armShadeR: d('armShadeR'),
  }
  const cp = { tee: id('cp-tee'), armL: id('cp-armL'), armR: id('cp-armR'), handL: id('cp-handL'), handR: id('cp-handR') }
  const union = { ...ol, strokeWidth: OUTLINE_WIDTH * 2 }

  return (
    <g data-part="torso">
      <defs>
        <clipPath id={cp.tee}>
          <path d={p.tee} />
        </clipPath>
        <clipPath id={cp.armL}>
          <path d={p.armL} />
        </clipPath>
        <clipPath id={cp.armR}>
          <path d={p.armR} />
        </clipPath>
        <clipPath id={cp.handL}>
          <path d={p.handL} />
        </clipPath>
        <clipPath id={cp.handR}>
          <path d={p.handR} />
        </clipPath>
      </defs>
      {/* Neck (skin, shadow tone like the Bean Heads jaw shadow) sits under the tee and the jaw. */}
      <g filter={skinFilter}>
        <path d={p.neck} fill={skinShadow} />
      </g>
      <path d={p.neck} fill="none" {...ol} />
      {/* Arm + hand outline as ONE union line: a double-width stroke behind both fills leaves an
          8-unit line outside the arm and hand silhouette, so the wrist has no seam or cuff line.
          The arm caps sit well inside the sleeve edge (see the ARM_STATIONS note), so the wider
          stroke never pokes out past the deltoid as a wedge. */}
      <path d={p.armL} fill="none" {...union} />
      <path d={p.armR} fill="none" {...union} />
      <path d={p.handL} fill="none" {...union} />
      <path d={p.handR} fill="none" {...union} />
      {/* Arms + hands (skin). Drawn before the tee so the sleeves cover the shoulder caps. */}
      <g filter={skinFilter}>
        <path d={p.armL} fill={skinBase} />
        <path d={p.armR} fill={skinBase} />
        <path d={p.handL} fill={skinBase} />
        <path d={p.handR} fill={skinBase} />
        {/* One skin shadow tone down each limb's viewer-left edge, through forearm and hand. */}
        <g clipPath={`url(#${cp.armL})`}>
          <path d={p.armShadeL} fill={skinShadow} />
        </g>
        <g clipPath={`url(#${cp.armR})`}>
          <path d={p.armShadeR} fill={skinShadow} />
        </g>
        <g clipPath={`url(#${cp.handL})`}>
          <path d={p.armShadeL} fill={skinShadow} />
        </g>
        <g clipPath={`url(#${cp.handR})`}>
          <path d={p.armShadeR} fill={skinShadow} />
        </g>
      </g>

      {/* Tee body + its one shadow tone (left flank + under-belly), clipped to the tee. */}
      <path d={p.tee} fill={teeBase} />
      <g clipPath={`url(#${cp.tee})`}>
        <path d={p.teeShade} fill={teeShadow} />
      </g>
      <path d={p.tee} fill="none" {...ol} />
      <path d={p.collar} fill={teeShadow} {...ol} />
      <path d={p.sleeveL} fill={teeBase} {...ol} />
      <path d={p.sleeveR} fill={teeBase} {...ol} />
    </g>
  )
}

export const Torso = memo(TorsoImpl)
