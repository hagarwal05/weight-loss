/**
 * The contract every body template (belly-forward, hip-forward, ...) fulfils. Templates differ only
 * in node positions: they list the SAME regions with the SAME command structure and keyframe BMIs,
 * so any two can be blended number by number (bodyBase 'neutral' = the exact midpoint).
 */
import type { BodyBase } from '../config'
import type { PathKeyframe } from '../lib/path'

/** A value at the three keyframe BMIs: [17, 25, 40]. */
export type Triple = readonly [number, number, number]

/** Every morphing region of the body (one closed cubic path each). */
export const REGION_NAMES = [
  'neck',
  'tee',
  'collar',
  'teeShade',
  'hemShadow',
  'sleeveL',
  'sleeveR',
  'armL',
  'armR',
  'handL',
  'handR',
  'legL',
  'legR',
  'shoeL',
  'shoeR',
  'cuffL',
  'cuffR',
  'armShadeL',
  'armShadeR',
  'legShadeL',
  'legShadeR',
] as const
export type RegionName = (typeof REGION_NAMES)[number]

/** Landmarks for flat decorations (knee folds, shoe sole, pockets), keyed [BMI 17, 25, 40]. */
export interface BodyMarks {
  kneeX: Triple
  kneeY: Triple
  kneeW: Triple
  shoeCx: Triple
  shoeW: Triple
  /** Front-pocket opening on each jeans leg: x at the waist / x at the side / y top / y bottom. */
  pocketX0: Triple
  pocketX1: Triple
  pocketY0: Triple
  pocketY1: Triple
}

export interface BodyTemplate {
  /** The two authored templates; 'neutral' is derived, never authored. */
  id: Exclude<BodyBase, 'neutral'>
  regions: Record<RegionName, PathKeyframe[]>
  marks: BodyMarks
}

/**
 * Build a value for every region. Written out (rather than looped) so adding a name to REGION_NAMES
 * without handling it here is a compile error, and no cast is needed to claim the record is complete.
 */
export function mapRegions<T>(fn: (name: RegionName) => T): Record<RegionName, T> {
  return {
    neck: fn('neck'),
    tee: fn('tee'),
    collar: fn('collar'),
    teeShade: fn('teeShade'),
    hemShadow: fn('hemShadow'),
    sleeveL: fn('sleeveL'),
    sleeveR: fn('sleeveR'),
    armL: fn('armL'),
    armR: fn('armR'),
    handL: fn('handL'),
    handR: fn('handR'),
    legL: fn('legL'),
    legR: fn('legR'),
    shoeL: fn('shoeL'),
    shoeR: fn('shoeR'),
    cuffL: fn('cuffL'),
    cuffR: fn('cuffR'),
    armShadeL: fn('armShadeL'),
    armShadeR: fn('armShadeR'),
    legShadeL: fn('legShadeL'),
    legShadeR: fn('legShadeR'),
  }
}
