/**
 * The full figure: back hair, body, front head, composited in body units (the head is drawn at its
 * natural 1000-unit scale and NEVER scaled: identity lives in the head, weight in the body).
 *
 * The viewBox is AVATAR_VIEWBOX = "0 0 1000 2730" at the default proportions (figureHeight() for
 * others, since the floor moves): the sole is at ~2697 and the tallest hair (afro
 * y ~20, bun/beanie y ~56 before the hat's 1.12 scale) needs room above the 233 face top. The mockup
 * canvas started at y = 140, which clipped every tall hairstyle and hat; this one does not.
 *
 * Pure: the same props give the same markup. No CSS filter functions (resvg ignores them) and no
 * CSS `d` animation; the only CSS is the optional idle-breathing keyframes (transform only).
 */
import { memo, useMemo, type ReactElement } from 'react'
import { BeanHead, type Stroke } from './head/BeanHead'
import { LowerBody, Torso, OUTLINE_COLOR, OUTLINE_WIDTH, type CssVars } from './body/Body'
import { BASE_FIGURE_HEIGHT } from './body/proportions'
import { planFor } from './body/templates'
import type { BodyBase, HealthStyle } from './config'
import type { ResolvedLook } from './palettes'
import { clamp } from './lib/path'
import { faceCues, faceFullnessFor, healthFilter, isIdentityFilter, type HealthFilterValues, type Vitality } from './vitality'

export const AVATAR_WIDTH = 1000
/** Default-proportions values; AvatarView uses figureHeight() for other proportions. */
export const AVATAR_HEIGHT = BASE_FIGURE_HEIGHT
export const AVATAR_VIEWBOX = `0 0 ${AVATAR_WIDTH} ${AVATAR_HEIGHT}`

const OUTLINE: Stroke = { color: OUTLINE_COLOR, width: OUTLINE_WIDTH }
/**
 * Facial-feature ink (mouth, brows, lids, eye rims). Heavier than the 8-unit silhouette line so the
 * expression keeps its weight at phone size.
 */
const INK: Stroke = { color: OUTLINE_COLOR, width: 11 }

/** The BMI-40 sweat drop is drawn larger than the head's default so it still reads at phone size. */
const SWEAT_SIZE = 1.4

export interface FigureArgs {
  /** BMI the SHAPE is drawn at (already mapped through bodyChanges). */
  bmi: number
  /** Final mood m in [-1, 1] (the domain layer already applied expression mode and safety rules). */
  m: number
  /** Fatness f(bmi) of the SHAPE being shown; drives the face fullness. */
  f: number
  /** Health look for the REAL BMI (never hidden by bodyChanges). */
  vitality: Vitality
  /** The skin colour matrix for the real BMI and healthStyle (see healthFilterValues). */
  filter: HealthFilterValues
  look: ResolvedLook
  healthStyle: HealthStyle
  bodyBase: BodyBase
  /** Prefix for every id this figure defines (filters, clip paths). Must be unique per instance. */
  idPrefix: string
  /** Blink / override of the mood-derived eye openness (1 = open). */
  eyeOpenness?: number
  /** Whole-figure vertical offset in body units (the reaction hop; negative = up). */
  hopY?: number
  /** Extra head drop in body units (the nod reaction). */
  nodDy?: number
  /** Render the idle-breathing CSS (only when motion is allowed). */
  breathing?: boolean
}

const n2 = (v: number): number => Math.round(v * 100) / 100

/**
 * Idle breathing as CSS custom properties; the torso scales about the belly and the head rides the
 * chest. Transform-only CSS animation on <g> elements: composited, iOS-safe, zero JS per frame.
 */
function breathVars(amp: number, period: number): CssVars {
  return {
    '--mav-sx': n2(1 + 0.004 * amp),
    '--mav-sy': n2(1 + 0.016 * amp),
    // The shoulders sit ~620 units above the scale origin, so they rise ~10 units per unit of amp.
    '--mav-rise': `${n2(-10 * amp)}px`,
    '--mav-p': `${n2(period)}s`,
  }
}

/**
 * The torso scales about (500, 1500) via an explicit translate/scale/translate, so it does not
 * depend on how a browser resolves transform-origin on SVG elements (Safari has quirks there).
 */
const BREATH_CSS =
  '.mav-bt,.mav-bh{transform-origin:0 0}' +
  '.mav-bt{animation:mav-bt var(--mav-p,4s) ease-in-out infinite}' +
  '.mav-bh{animation:mav-bh var(--mav-p,4s) ease-in-out infinite}' +
  '@keyframes mav-bt{50%{transform:translate(500px,1500px) scale(var(--mav-sx),var(--mav-sy)) translate(-500px,-1500px)}}' +
  '@keyframes mav-bh{50%{transform:translateY(var(--mav-rise))}}' +
  '@media (prefers-reduced-motion:reduce){.mav-bt,.mav-bh{animation:none}}'

function FigureImpl(a: FigureArgs): ReactElement {
  const { bmi, m: mIn, f, vitality: v, filter: fv, look, healthStyle, bodyBase, idPrefix } = a
  const m = clamp(mIn, -1, 1)
  const plan = planFor(bodyBase)

  // Posture. Slump (underweight / extreme fatigue) and mood both move head + shoulders a little:
  // the head sinks further than the shoulders when slumped, so the neck shortens into the collar
  // without rotating or scaling the head. Shoulders lift slightly on a smile.
  const sad = Math.max(-m, 0)
  const happy = Math.max(m, 0)
  const headDy = n2(80 * v.slump + 10 * sad - 6 * happy + (a.nodDy ?? 0))
  const shoulderDy = n2(16 * v.slump + 10 * sad - 8 * happy)

  const cues = faceCues(v, m, healthStyle)
  const skinFilterId = isIdentityFilter(fv) ? undefined : `${idPrefix}skin`
  const { amp, period } = v.breath
  // Rounded so the style object (and the memoised body layer below) only changes when it must.
  const breath = useMemo(
    () => (a.breathing ? breathVars(Math.round(amp * 20) / 20, Math.round(period * 10) / 10) : undefined),
    [a.breathing, amp, period],
  )

  // The back layer (long hair, hat back) never reads the face, so it keeps stable props and is
  // skipped by React while the face morphs or blinks.
  const headBack = {
    idPrefix,
    skin: look.skin,
    hairStyle: look.hairStyle,
    hairColor: look.hairColor,
    hat: look.hat,
    hatColor: look.clothing,
    outline: OUTLINE,
    ink: INK,
    skinFilterId,
  }
  const head = {
    m,
    idPrefix,
    skin: look.skin,
    hairStyle: look.hairStyle,
    hairColor: look.hairColor,
    facialHair: look.facialHair,
    accessory: look.accessory,
    hat: look.hat,
    hatColor: look.clothing,
    outline: OUTLINE,
    ink: INK,
    skinFilterId,
    blush: cues.blush,
    tired: cues.tired,
    sweat: cues.sweat,
    sweatSize: SWEAT_SIZE,
    faceFullness: faceFullnessFor(f),
    eyeOpenness: a.eyeOpenness,
  }
  const headClass = breath ? 'mav-bh' : undefined
  const headT = headDy === 0 ? undefined : `translate(0 ${headDy})`
  const hop = a.hopY ? `translate(0 ${n2(a.hopY)})` : undefined

  return (
    <g data-part="figure">
      <defs>
        {skinFilterId && healthFilter(skinFilterId, fv)}
        {breath && <style>{BREATH_CSS}</style>}
      </defs>
      <g transform={hop}>
        {/* Back hair / hat layer behind everything (long hair falls behind the shoulders). */}
        <g className={headClass} style={breath}>
          <g transform={headT}>
            <BeanHead {...headBack} layer="back" />
          </g>
        </g>
        <LowerBody plan={plan} bmi={bmi} idPrefix={idPrefix} height={look.height} shoulders={look.shoulders} hips={look.hips} />
        {/* Pose wrappers: the shoulder drop (mood + slump) and the breathing CSS live here so the
            memoised Torso is skipped on every frame the BMI is not moving. */}
        <g transform={shoulderDy === 0 ? undefined : `translate(0 ${shoulderDy})`}>
          <g className={breath ? 'mav-bt' : undefined} style={breath}>
            <Torso
              plan={plan}
              bmi={bmi}
              idPrefix={idPrefix}
              skinBase={look.skin.base}
              skinShadow={look.skin.shadow}
              teeBase={look.clothing.base}
              teeShadow={look.clothing.shadow}
              skinFilterId={skinFilterId}
              height={look.height}
              shoulders={look.shoulders}
              hips={look.hips}
              chest={look.chest}
            />
          </g>
        </g>
        <g className={headClass} style={breath}>
          <g transform={headT}>
            <BeanHead {...head} layer="front" />
          </g>
        </g>
      </g>
    </g>
  )
}

export const AvatarFigure = memo(FigureImpl)
