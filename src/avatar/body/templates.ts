/**
 * Template registry. Each authored template (BodyTemplate) is compiled once into number tracks;
 * a BodyPlan says which one(s) to evaluate for a bodyBase:
 *   'belly-forward' / 'hip-forward'  the template as authored;
 *   'neutral'                        the exact midpoint of the two (weight 0.5).
 * Until hip-forward is authored, every base falls back to belly-forward, so the app can already
 * store and send any bodyBase. Adding the second template is one file + one line in BODY_TEMPLATES.
 */
import type { BodyBase } from '../config'
import { assertTracksCompatible, at, compilePath, evalPath, lerp, piecewiseNumber, type PathTrack } from '../lib/path'
import { BELLY_FORWARD } from './bellyForward'
import { KEYFRAME_BMIS } from './nodes'
import { mapRegions, REGION_NAMES, type BodyMarks, type BodyTemplate, type RegionName, type Triple } from './template'

/** Authored templates by id. Add `'hip-forward': HIP_FORWARD` here once it exists. */
export const BODY_TEMPLATES: Partial<Record<BodyTemplate['id'], BodyTemplate>> = {
  'belly-forward': BELLY_FORWARD,
}

export interface CompiledTemplate {
  id: BodyTemplate['id']
  tracks: Record<RegionName, PathTrack>
  marks: BodyMarks
}

/** Parse + structure-check every region (throws, naming template and region, on any mismatch). */
export function compileTemplate(t: BodyTemplate): CompiledTemplate {
  const tracks = mapRegions((name) => {
    const kfs = t.regions[name]
    if (!kfs) throw new Error(`template ${t.id}: region '${name}' is missing`)
    return compilePath(kfs, `${t.id}.${name}`)
  })
  return { id: t.id, tracks, marks: t.marks }
}

export interface BodyPlan {
  a: CompiledTemplate
  /** Second template to blend towards, or null. */
  b: CompiledTemplate | null
  /** 0 = a, 1 = b. */
  weight: number
}

const compiled = new Map<BodyTemplate, CompiledTemplate>()
function compiledOf(t: BodyTemplate): CompiledTemplate {
  let c = compiled.get(t)
  if (!c) {
    c = compileTemplate(t)
    compiled.set(t, c)
  }
  return c
}

const plans = new Map<string, BodyPlan>()

/** The plan for a bodyBase over a template set (default: the registry). */
export function planFor(base: BodyBase, templates: Partial<Record<BodyTemplate['id'], BodyTemplate>> = BODY_TEMPLATES): BodyPlan {
  const belly = templates['belly-forward']
  const hip = templates['hip-forward']
  const first = belly ?? hip
  if (!first) throw new Error('planFor: no body template registered')
  const cacheable = templates === BODY_TEMPLATES
  const key = base
  const hit = cacheable ? plans.get(key) : undefined
  if (hit) return hit
  let plan: BodyPlan
  if (base === 'neutral' && belly && hip) {
    const a = compiledOf(belly)
    const b = compiledOf(hip)
    for (const name of REGION_NAMES) assertTracksCompatible(a.tracks[name], b.tracks[name], name)
    plan = { a, b, weight: 0.5 }
  } else if (base === 'hip-forward' && hip) {
    plan = { a: compiledOf(hip), b: null, weight: 0 }
  } else {
    plan = { a: compiledOf(belly ?? first), b: null, weight: 0 }
  }
  if (cacheable) plans.set(key, plan)
  return plan
}

/** `d` of one region at `bmi` under a plan (blended when the plan has two templates). */
export function regionPath(plan: BodyPlan, name: RegionName, bmi: number): string {
  return evalPath(plan.a.tracks[name], bmi, plan.b ? { track: plan.b.tracks[name], weight: plan.weight } : undefined)
}

const markKeys = (t: Triple) => KEYFRAME_BMIS.map((bmi, i) => ({ bmi, v: at(t, i) }))

/** A decoration landmark (knee, shoe, pocket) at `bmi`, blended like the regions. */
export function markAt(plan: BodyPlan, key: keyof BodyMarks, bmi: number): number {
  const a = piecewiseNumber(markKeys(plan.a.marks[key]), bmi)
  if (!plan.b) return a
  return lerp(a, piecewiseNumber(markKeys(plan.b.marks[key]), bmi), plan.weight)
}
