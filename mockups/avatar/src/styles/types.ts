/**
 * The contract between the render harness and an avatar body style.
 *
 * A style lives in src/styles/<id>/index.tsx and `export default`s an AvatarStyle whose `id`
 * equals the folder name. Folders whose names start with "_" are internal (excluded from the
 * comparison sheet). Adding a style folder needs no edits to any shared file.
 */
import type React from 'react'
import type { Vitality } from '../lib/params'
import type { PathKeyframe } from '../lib/path'

export interface StyleRenderArgs {
  /** Trend BMI being depicted (the sheets use 17 / 25 / 40; the morph strip uses 17–40). */
  bmi: number
  /** Mood m ∈ [−1, 1]: −1 full frown, 0 neutral, +1 broad smile. Pass straight to <BeanHead m>. */
  m: number
  /** Fatness f(bmi) ∈ [0, 1] (REPORT §4.2). */
  f: number
  /** Health h(bmi) ∈ [−1, 1] (REPORT §4.2). */
  h: number
  /** D1 "vitality" look for this BMI (REPORT §4.4). */
  vitality: Vitality
  /**
   * Unique per rendered figure. Several figures share one SVG document, so EVERY id the style
   * defines (filters, gradients, clipPaths, masks) must start with this prefix, and the same
   * prefix should be passed to <BeanHead idPrefix>. scripts/check.ts enforces this.
   */
  idPrefix: string
}

export interface AvatarStyle {
  /** Must equal the folder name under src/styles/. */
  id: string
  /** Display name for sheet titles, e.g. "Soft Pebble". */
  name: string
  /** One-line pitch shown under the name. */
  tagline: string
  /** Canvas size in canvas units. The head lives in Bean Heads' 1000-unit space (see README). */
  width: number
  height: number
  /**
   * The full figure at the given args as a <g> in canvas units (0,0 = canvas top-left), defs
   * included. Must be pure: the same args give the same markup. No CSS animations or CSS filters.
   */
  render(args: StyleRenderArgs): React.ReactElement
  /**
   * Every morphing region (one closed path each) → its keyframes, normally BMI 17 / 25 / 40.
   * scripts/check.ts asserts identical command structure across each region's keyframes.
   */
  keyframes: Record<string, PathKeyframe[]>
}

/** The BMI values every style authors keyframes at. */
export const KEYFRAME_BMIS = [17, 25, 40] as const

/** Identity helper that gives authors type checking and autocompletion. */
export const defineStyle = (style: AvatarStyle): AvatarStyle => style
