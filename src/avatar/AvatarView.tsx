/**
 * <AvatarView>: the one component the app renders. A responsive inline SVG (the viewBox scales it to
 * `height`), role="img" with a spoken description, unique ids per instance, motion gated by
 * prefers-reduced-motion and the `animate` prop.
 *
 * `m` is final: the domain layer already applied expression mode and the D2 safety rules, so this
 * component only renders it. `settings.bodyChanges` changes the BODY SHAPE only; the vitality cues
 * (tint, blush, sweat, slump, tired) and everything safety-related follow the REAL bmi.
 */
import { useId, useMemo, type ReactElement } from 'react'
import { AVATAR_WIDTH, AvatarFigure } from './Figure'
import { figureHeight } from './body/proportions'
import { DEFAULT_AVATAR_LOOK, DEFAULT_AVATAR_SETTINGS, type AvatarLook, type AvatarSettings } from './config'
import { resolveLook } from './palettes'
import { calibratedShapeBmi, describeAvatar, figureArgs, sanitizeBmi, sanitizeMood } from './render'
import { useAvatarMotion, type AvatarReaction } from './useAvatarMotion'
import { usePrefersReducedMotion } from './useReducedMotion'

export interface AvatarViewProps {
  /** The real (trend) BMI. Non-finite values draw the neutral body. */
  bmi: number
  /** Final mood in [-1, 1] (expression mode and safety rules already applied). */
  m: number
  look?: Partial<AvatarLook>
  /** Only bodyChanges and healthStyle are read here; expressionMode is already baked into `m`. */
  settings?: Partial<AvatarSettings>
  /**
   * The app's debounced underweight flag (params.underweight). While true the user's own body tweaks
   * (Build, Shoulders, Hips) are not drawn, the same signal that shows the low-range prompt. A real BMI
   * under 18.5 counts either way.
   */
  lowRange?: boolean
  /** CSS length of the SVG's height; the width follows the aspect ratio. Default '100%'. */
  height?: string | number
  /** false = a static pose and instant changes, regardless of the OS setting. Default true. */
  animate?: boolean
  /** Prefix for every id the SVG defines; default is unique per instance (useId). */
  idPrefix?: string
  className?: string
  /** Overrides the spoken description (the default describes the state in words). */
  title?: string
  /** Plays a short positive animation when set to a value; clear it in onReactionDone. */
  reaction?: AvatarReaction | null
  onReactionDone?: () => void
}

/** React's useId contains ':' which is invalid in url(#...) references on some engines. */
const safePrefix = (raw: string): string => `av${raw.replace(/[^A-Za-z0-9_-]/g, '')}-`

export function AvatarView(props: AvatarViewProps): ReactElement {
  const { bmi: bmiIn, m: mIn, settings, lowRange = false, height = '100%', animate = true, className, title, reaction = null, onReactionDone } = props
  const reduced = usePrefersReducedMotion()
  const enabled = animate && !reduced
  const auto = useId()
  const idPrefix = props.idPrefix ?? safePrefix(auto)

  const bodyChanges = settings?.bodyChanges ?? DEFAULT_AVATAR_SETTINGS.bodyChanges
  const healthStyle = settings?.healthStyle ?? DEFAULT_AVATAR_SETTINGS.healthStyle
  const bmi = sanitizeBmi(bmiIn)
  const m = sanitizeMood(mIn)
  // Keyed on the individual fields so a parent passing a fresh `look` object literal each render
  // does not defeat the memoised figure below.
  const lk = { ...DEFAULT_AVATAR_LOOK, ...props.look }
  const look = useMemo(
    () => resolveLook(lk),
    [lk.skinTone, lk.hairStyle, lk.hairColor, lk.facialHair, lk.accessory, lk.hat, lk.clothingColor, lk.background, lk.bodyBase, lk.height, lk.shoulders, lk.hips, lk.build, lk.chest],
  )

  const motion = useAvatarMotion({
    bmi,
    shapeBmi: calibratedShapeBmi(bmi, bodyChanges, look.build, lowRange),
    m,
    enabled,
    reaction,
    onReactionDone,
  })

  const args = useMemo(
    () => figureArgs({ bmi: motion.bmi, shapeBmi: motion.shapeBmi, lowRange, m: motion.m, look, healthStyle, idPrefix }),
    [motion.bmi, motion.shapeBmi, lowRange, motion.m, look, healthStyle, idPrefix],
  )
  const backdrop = look.background.stops
  // The viewBox follows the Height slider while every caller gives a fixed CSS height, so the figure FITS
  // its box: a taller avatar is drawn up to ~5 % smaller on screen (a shorter one ~6 % larger), head
  // included. In SVG units the head is never scaled (AvatarView.test.tsx compares its markup). Holding
  // the on-screen scale constant would need each caller's box to grow with the slider, so fit-to-box is
  // deliberate; it carries no weight cue.
  const figH = figureHeight(look)
  const label = title ?? describeAvatar(bmi, m)

  return (
    <svg
      className={className}
      role="img"
      aria-label={label}
      viewBox={`0 0 ${AVATAR_WIDTH} ${figH}`}
      preserveAspectRatio="xMidYMax meet"
      style={{ height, width: 'auto', maxWidth: '100%', display: 'block', overflow: 'visible' }}
      xmlns="http://www.w3.org/2000/svg"
    >
      {backdrop && (
        <>
          <defs>
            <linearGradient id={`${idPrefix}bg`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={backdrop[0]} />
              <stop offset="1" stopColor={backdrop[1]} />
            </linearGradient>
          </defs>
          <rect x={0} y={0} width={AVATAR_WIDTH} height={figH} rx={90} fill={`url(#${idPrefix}bg)`} />
        </>
      )}
      <AvatarFigure
        {...args}
        eyeOpenness={motion.eyeOpenness}
        hopY={motion.hopY}
        nodDy={motion.nodDy}
        breathing={motion.breathing}
      />
    </svg>
  )
}
