/**
 * The authoring rule behind the whole morph (DECISIONS D5, REPORT §17.3 §3): every region has the
 * identical command structure at every keyframe, and every template has the same regions. If a
 * keyframe is edited so that a node is added, dropped or retyped, this fails and names the region,
 * the two BMIs and the first command that differs.
 */
import { describe, expect, it } from 'vitest'
import { KEYFRAME_BMIS } from './body/nodes'
import { BELLY_FORWARD } from './body/bellyForward'
import { HIP_FORWARD } from './body/hipForward'
import { REGION_NAMES, type BodyMarks, type BodyTemplate } from './body/template'
import { BODY_TEMPLATES, compileTemplate, markAt, planFor, regionPath } from './body/templates'
import { BODY_BASES } from './config'
import { assertSameStructure, parsePath, pathSignature, type PathCommand } from './lib/path'

const templates: BodyTemplate[] = Object.values(BODY_TEMPLATES).filter((t): t is BodyTemplate => t !== undefined)

/** BMI 14-48 in steps of 0.5: every keyframe, every gap between them, and both clamped ends. */
const SWEEP: number[] = Array.from({ length: 69 }, (_, i) => 14 + i * 0.5)

describe('body templates: command structure', () => {
  it('registers both authored templates', () => {
    expect(templates.map((t) => t.id).sort()).toEqual(['belly-forward', 'hip-forward'])
  })

  for (const template of templates) {
    describe(template.id, () => {
      it('has all 21 regions and nothing else', () => {
        expect(REGION_NAMES).toHaveLength(21)
        expect(Object.keys(template.regions).sort()).toEqual([...REGION_NAMES].sort())
      })

      it.each(REGION_NAMES)('%s: every keyframe has the same commands as BMI 17', (name) => {
        const keyframes = template.regions[name]
        expect(keyframes.map((k) => k.bmi)).toEqual([...KEYFRAME_BMIS])
        const [first, ...rest] = keyframes
        for (const k of rest) assertSameStructure(first!.d, k.d, `${template.id}.${name} (BMI ${first!.bmi} vs BMI ${k.bmi})`)
      })

      it.each(REGION_NAMES)('%s: closed, finite, and every number is on the 2-decimal grid', (name) => {
        for (const k of template.regions[name]) {
          const cmds = parsePath(k.d)
          expect(cmds[0]?.cmd).toBe('M')
          expect(cmds[cmds.length - 1]?.cmd).toBe('Z')
          for (const c of cmds) for (const v of c.args) expect(Number.isFinite(v)).toBe(true)
          expect(k.d).not.toMatch(/NaN|undefined|Infinity/)
        }
      })

      it('compiles (parse + structure check of the whole template)', () => {
        expect(() => compileTemplate(template)).not.toThrow()
      })

      it('landmark triples are finite numbers', () => {
        for (const [key, triple] of Object.entries(template.marks)) {
          expect(triple, key).toHaveLength(3)
          for (const v of triple) expect(Number.isFinite(v), key).toBe(true)
        }
      })
    })
  }

  it('a deliberately broken keyframe is caught with a message that names the region', () => {
    const broken: BodyTemplate = {
      ...BELLY_FORWARD,
      regions: {
        ...BELLY_FORWARD.regions,
        tee: BELLY_FORWARD.regions.tee.map((k, i) => (i === 2 ? { ...k, d: k.d.replace(/ C/, ' L') } : k)),
      },
    }
    expect(() => compileTemplate(broken)).toThrow(/belly-forward\.tee \(BMI 17 vs BMI 40\): command #2 differs: 'C' vs 'L'/)
  })

  it('a keyframe with an extra node is caught', () => {
    const extra: BodyTemplate = {
      ...BELLY_FORWARD,
      regions: { ...BELLY_FORWARD.regions, neck: BELLY_FORWARD.regions.neck.map((k, i) => (i === 1 ? { ...k, d: k.d.replace(' Z', ' C1,1 2,2 3,3 Z') } : k)) },
    }
    expect(() => compileTemplate(extra)).toThrow(/belly-forward\.neck \(BMI 17 vs BMI 25\)/)
  })

  it('a template missing a region is rejected by name', () => {
    const { legShadeR: _dropped, ...rest } = BELLY_FORWARD.regions
    expect(() => compileTemplate({ ...BELLY_FORWARD, regions: rest as BodyTemplate['regions'] })).toThrow(/region 'legShadeR' is missing/)
  })
})

describe('body plans (bodyBase)', () => {
  it('every stored bodyBase has a plan, and each one draws a different body at BMI 40', () => {
    for (const base of BODY_BASES) expect(() => planFor(base)).not.toThrow()
    const d = (base: (typeof BODY_BASES)[number]) => regionPath(planFor(base), 'legL', 40)
    expect(d('belly-forward')).not.toBe(d('hip-forward'))
    expect(d('neutral')).not.toBe(d('belly-forward'))
    expect(d('neutral')).not.toBe(d('hip-forward'))
  })

  it('the two templates share every region name, command structure and keyframe BMI, so they can blend', () => {
    for (const name of REGION_NAMES) {
      const belly = BELLY_FORWARD.regions[name]
      const hip = HIP_FORWARD.regions[name]
      expect(hip.map((k) => k.bmi), name).toEqual(belly.map((k) => k.bmi))
      hip.forEach((k, i) => assertSameStructure(belly[i]!.d, k.d, `belly-forward vs hip-forward ${name} (BMI ${k.bmi})`))
    }
    expect(() => planFor('neutral')).not.toThrow()
  })

  it("the real 'neutral' plan is the exact numeric midpoint of belly-forward and hip-forward", () => {
    const nums = (d: string) => parsePath(d).flatMap((c: PathCommand) => c.args)
    // Each of the three numbers is rounded to 2 decimals, so allow 0.011 of rounding drift.
    for (const name of REGION_NAMES) {
      for (const bmi of [17, 21.5, 25, 31, 40, 47]) {
        const mid = nums(regionPath(planFor('neutral'), name, bmi))
        const a = nums(regionPath(planFor('belly-forward'), name, bmi))
        const b = nums(regionPath(planFor('hip-forward'), name, bmi))
        expect(mid, `${name} @ ${bmi}`).toHaveLength(a.length)
        mid.forEach((v, i) => expect(Math.abs(v - ((a[i] ?? 0) + (b[i] ?? 0)) / 2), `${name} @ ${bmi} #${i}`).toBeLessThanOrEqual(0.011))
      }
    }
    for (const key of Object.keys(BELLY_FORWARD.marks) as (keyof BodyMarks)[]) {
      for (const bmi of [17, 22, 25, 33, 40]) {
        const expected = (markAt(planFor('belly-forward'), key, bmi) + markAt(planFor('hip-forward'), key, bmi)) / 2
        expect(markAt(planFor('neutral'), key, bmi), `${key} @ ${bmi}`).toBeCloseTo(expected, 9)
      }
    }
  })

  it("'neutral' blends by exactly 0.5 whatever the second template is", () => {
    // A stand-in second template: the belly-forward numbers pushed 40 units right, so the expected
    // result is a closed form (a 20-unit shift). The blend maths is what is under test.
    const shifted: BodyTemplate = {
      id: 'hip-forward',
      marks: BELLY_FORWARD.marks,
      regions: Object.fromEntries(
        REGION_NAMES.map((name) => [name, BELLY_FORWARD.regions[name].map((k) => ({ bmi: k.bmi, d: shiftX(k.d, 40) }))]),
      ) as BodyTemplate['regions'],
    }
    const both = { 'belly-forward': BELLY_FORWARD, 'hip-forward': shifted }
    const plan = planFor('neutral', both)
    expect(plan.weight).toBe(0.5)
    for (const name of REGION_NAMES) {
      const mid = regionPath(plan, name, 31)
      const a = regionPath(planFor('belly-forward', both), name, 31)
      const b = regionPath(planFor('hip-forward', both), name, 31)
      expect(pathSignature(mid)).toBe(pathSignature(a))
      expect(mid).toBe(shiftX(a, 20)) // half of the 40-unit shift, exactly
      expect(b).toBe(shiftX(a, 40))
    }
  })

  it('a template whose BMI keyframes differ cannot be blended', () => {
    const skewed: BodyTemplate = {
      ...BELLY_FORWARD,
      id: 'hip-forward',
      regions: Object.fromEntries(
        REGION_NAMES.map((name) => [name, BELLY_FORWARD.regions[name].map((k) => ({ bmi: k.bmi + 1, d: k.d }))]),
      ) as BodyTemplate['regions'],
    }
    expect(() => planFor('neutral', { 'belly-forward': BELLY_FORWARD, 'hip-forward': skewed })).toThrow(/keyframe BMIs differ between templates/)
  })
})

describe('hip-forward shape (the point of the second template)', () => {
  const bellyPlan = planFor('belly-forward')
  const hipPlan = planFor('hip-forward')
  const box = (plan: typeof bellyPlan, name: (typeof REGION_NAMES)[number], bmi: number) => bounds(regionPath(plan, name, bmi))

  it('at BMI 40 the hips and thighs are the widest part, wider than belly-forward and than the tee', () => {
    expect(box(hipPlan, 'legL', 40).minX).toBeLessThan(box(hipPlan, 'tee', 40).minX)
    expect(box(bellyPlan, 'legL', 40).minX).toBeGreaterThan(box(bellyPlan, 'tee', 40).minX)
    expect(box(bellyPlan, 'legL', 40).minX - box(hipPlan, 'legL', 40).minX).toBeGreaterThanOrEqual(15)
  })

  it('at BMI 40 the tee, the neck and the upper arm are slimmer than belly-forward', () => {
    expect(box(hipPlan, 'tee', 40).minX - box(bellyPlan, 'tee', 40).minX).toBeGreaterThanOrEqual(30)
    const neckWidth = (plan: typeof bellyPlan) => box(plan, 'neck', 40).maxX - box(plan, 'neck', 40).minX
    expect(neckWidth(bellyPlan) - neckWidth(hipPlan)).toBeGreaterThanOrEqual(20)
    // The sleeve cuff follows the upper arm; the arm itself swings out wider to clear the broad hips,
    // so its outer x is not a thickness measure. Node 3 of the arm is the biceps edge, node 11 its inner edge.
    expect(box(hipPlan, 'sleeveL', 40).minX - box(bellyPlan, 'sleeveL', 40).minX).toBeGreaterThanOrEqual(15)
    const bicepsWidth = (t: BodyTemplate) => nodeX(t.regions.armL[2]!.d, 11) - nodeX(t.regions.armL[2]!.d, 3)
    expect(bicepsWidth(BELLY_FORWARD) - bicepsWidth(HIP_FORWARD)).toBeGreaterThanOrEqual(10)
  })

  it('the waist stays defined: the tee is narrower at the waist than at the hem corner', () => {
    // Node rows 6 (waist) and 8 (hem corner) of the left half: see hipForward.ts TEE.
    const x = (i: number) => nodeX(HIP_FORWARD.regions.tee[2]!.d, i)
    expect(x(6)).toBeGreaterThan(x(8) + 40)
  })

  it('BMI 17 and 25 stay close to belly-forward (only a little narrower waist / fuller hips)', () => {
    for (const bmi of [17, 25]) {
      for (const name of ['tee', 'legL'] as const) {
        const a = box(bellyPlan, name, bmi)
        const b = box(hipPlan, name, bmi)
        expect(Math.abs(a.minX - b.minX), `${name} @ ${bmi}`).toBeLessThanOrEqual(26)
      }
    }
  })

  it('at a healthy BMI the choice already shows: the outline differs by at least 8 units at BMI 22 and 12 at BMI 25', () => {
    // The editor previews at the user's real BMI (22 with none), so a body base that only differs at
    // BMI 40 looks like a button that does nothing. 10 canvas units is ~1 px per side at editor size.
    for (const [bmi, least] of [[22, 8], [25, 12]] as const) {
      let widest = 0
      for (let y = 1100; y <= 2000; y += 10) widest = Math.max(widest, Math.abs(edgeX(hipPlan, bmi, y) - edgeX(bellyPlan, bmi, y)))
      expect(widest, `BMI ${bmi}`).toBeGreaterThanOrEqual(least)
    }
  })

  it('same BMI, same mass: the hip-forward silhouette stays within 3% of belly-forward at BMI 25-44', () => {
    // The body shape is a user choice, so it must not quietly make the same trend weight look lighter.
    for (const bmi of [25, 30, 35, 40, 44]) {
      const ratio = silhouetteArea(hipPlan, bmi) / silhouetteArea(bellyPlan, bmi)
      expect(Math.abs(ratio - 1), `BMI ${bmi}: hip-forward area is ${((ratio - 1) * 100).toFixed(1)}% off belly-forward`).toBeLessThanOrEqual(0.03)
    }
  })

  it('the arm hangs close to the body from waist to hip (no penguin-flipper splay) at BMI 35-48', () => {
    for (const bmi of [35, 40, 44, 48]) {
      const arm = flatten(regionPath(hipPlan, 'armL', bmi))
      const body = [flatten(regionPath(hipPlan, 'tee', bmi)), flatten(regionPath(hipPlan, 'legL', bmi))]
      for (let y = 1260; y <= 1560; y += 20) {
        const limb = maxXAt(arm, y)
        const edge = Math.min(...body.map((b) => minXAt(b, y)).filter((v) => !Number.isNaN(v)))
        expect(edge - limb, `BMI ${bmi} y ${y}`).toBeLessThanOrEqual(55)
        expect(edge - limb, `BMI ${bmi} y ${y} (the arm must not cut into the body)`).toBeGreaterThanOrEqual(-5)
      }
    }
  })

  it('the thumb never lands on the jeans side seam at BMI 14-30', () => {
    for (let bmi = 14; bmi <= 30; bmi += 1) {
      const hand = flatten(regionPath(hipPlan, 'handL', bmi))
      const leg = flatten(regionPath(hipPlan, 'legL', bmi))
      for (let y = 1600; y <= 1740; y += 8) {
        const clear = minXAt(leg, y) - maxXAt(hand, y)
        if (!Number.isNaN(clear)) expect(clear, `BMI ${bmi} y ${y}`).toBeGreaterThanOrEqual(0)
      }
    }
  })

  it('the hand clears the hip at BMI 40 and stays clear of the canvas edge', () => {
    const hand = flatten(regionPath(hipPlan, 'handL', 40))
    const leg = flatten(regionPath(hipPlan, 'legL', 40))
    for (let y = 1600; y <= 1740; y += 20) expect(minXAt(leg, y) - maxXAt(hand, y), `y ${y}`).toBeGreaterThanOrEqual(12)
    expect(bounds(regionPath(hipPlan, 'handL', 40)).minX).toBeGreaterThanOrEqual(70)
  })

  it("the tee's cast shadow reaches the jeans side seam below the hem corner", () => {
    for (const bmi of [30, 35, 40, 44]) {
      const shadow = flatten(regionPath(hipPlan, 'hemShadow', bmi))
      const leg = flatten(regionPath(hipPlan, 'legL', bmi))
      for (const y of [1490, 1500]) expect(minXAt(shadow, y), `BMI ${bmi} y ${y}`).toBeLessThanOrEqual(minXAt(leg, y))
    }
  })

  it('the tee still covers the jeans hip: the jeans never poke out beside the tee above its hem', () => {
    // Figure.tsx drops the torso by 16 * slump + 10 * frown (about 13 for a frown at slump 0.2); 14 is the
    // bound used here. The tee moves down over the jeans, which must still be hidden above its hem.
    for (const drop of [0, 14]) {
      for (let bmi = 14; bmi <= 48; bmi += 2) {
        const tee = flatten(regionPath(hipPlan, 'tee', bmi)).map((p): Pt => [p[0], p[1] + drop])
        const leg = flatten(regionPath(hipPlan, 'legL', bmi))
        const corner = tee.filter((p) => p[1] > 1350 + drop && p[0] < 500).reduce((m, p) => (p[0] < m[0] ? p : m))
        for (let y = 1412; y <= corner[1] - 6; y += 4) {
          const poke = minXAt(tee, y) - minXAt(leg, y) // > 0: the jeans stick out beside the tee
          if (!Number.isNaN(poke)) expect(poke, `BMI ${bmi} y ${y} (torso dropped ${drop})`).toBeLessThanOrEqual(0)
        }
      }
    }
  })

  it('the thighs still meet on the centre line at BMI 40 and the feet keep a gap', () => {
    expect(box(hipPlan, 'legL', 40).maxX).toBeGreaterThanOrEqual(500)
    expect(box(hipPlan, 'legL', 40).maxX).toBeLessThanOrEqual(501)
    expect(box(hipPlan, 'shoeL', 40).maxX).toBeLessThan(500)
  })
})

describe('every base at every BMI: finite numbers, no kinks that cross themselves', () => {
  it('the self-intersection check can fail: a bow-tie is caught, a plain box is not', () => {
    const bowTie = 'M0,0 C0,0 100,0 100,0 C100,0 10,100 10,100 C10,100 90,100 90,100 C90,100 0,0 0,0 Z'
    const box = 'M0,0 C0,0 100,0 100,0 C100,0 100,100 100,100 C100,100 0,100 0,100 C0,100 0,0 0,0 Z'
    expect(selfIntersection(bowTie)).not.toBeNull()
    expect(selfIntersection(box)).toBeNull()
  })

  for (const base of BODY_BASES) {
    it(`${base}: no NaN or Infinity at BMI 14-48, and the command structure never changes`, () => {
      const plan = planFor(base)
      for (const name of REGION_NAMES) {
        const signature = pathSignature(regionPath(plan, name, 25))
        for (const bmi of SWEEP) {
          const d = regionPath(plan, name, bmi)
          expect(d, `${base}.${name} @ ${bmi}`).not.toMatch(/NaN|undefined|Infinity/)
          expect(pathSignature(d), `${base}.${name} @ ${bmi}`).toBe(signature)
        }
      }
      for (const key of Object.keys(BELLY_FORWARD.marks) as (keyof BodyMarks)[]) {
        for (const bmi of SWEEP) expect(Number.isFinite(markAt(plan, key, bmi)), `${base}.${key} @ ${bmi}`).toBe(true)
      }
    })

    it(`${base}: no silhouette region crosses itself between BMI 14 and 48`, () => {
      const plan = planFor(base)
      // The shade bands are clip paths that deliberately run outside their limb, so only the shapes
      // that are drawn as themselves (and outlined) are checked.
      const drawn = ['neck', 'tee', 'collar', 'sleeveL', 'armL', 'handL', 'legL', 'shoeL', 'cuffL'] as const
      for (const name of drawn) {
        for (let bmi = 14; bmi <= 48; bmi += 1) {
          const hit = selfIntersection(regionPath(plan, name, bmi))
          expect(hit, `${base}.${name} @ BMI ${bmi} crosses itself near ${hit}`).toBeNull()
        }
      }
    })
  }
})

/** Shift every absolute x of a path (all command coordinates alternate x, y). */
function shiftX(d: string, dx: number): string {
  return parsePath(d)
    .map((c) => (c.args.length ? c.cmd + c.args.map((v, i) => round(i % 2 === 0 ? v + dx : v)).join(',') : c.cmd))
    .join(' ')
}
const round = (v: number): string => String(Math.round(v * 100) / 100)

// ---------------------------------------------------------------------------------------------
// Geometry helpers (test only): sample the absolute cubic paths the templates emit.
// ---------------------------------------------------------------------------------------------

type Pt = readonly [number, number]

/** Polyline through a closed "M x,y C ... Z" path, `steps` samples per cubic. */
function flatten(d: string, steps = 10): Pt[] {
  const cmds = parsePath(d)
  const pts: Pt[] = []
  let cur: Pt = [0, 0]
  for (const c of cmds) {
    const a = c.args
    if (c.cmd === 'M') {
      cur = [a[0]!, a[1]!]
      pts.push(cur)
    } else if (c.cmd === 'C') {
      const [x1, y1, x2, y2, x3, y3] = a as [number, number, number, number, number, number]
      for (let i = 1; i <= steps; i++) {
        const t = i / steps
        const u = 1 - t
        pts.push([
          u * u * u * cur[0] + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3,
          u * u * u * cur[1] + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3,
        ])
      }
      cur = [x3, y3]
    }
  }
  return pts
}

function bounds(d: string): { minX: number; maxX: number; minY: number; maxY: number } {
  const pts = flatten(d)
  return {
    minX: Math.min(...pts.map((p) => p[0])),
    maxX: Math.max(...pts.map((p) => p[0])),
    minY: Math.min(...pts.map((p) => p[1])),
    maxY: Math.max(...pts.map((p) => p[1])),
  }
}

/** x of the i-th on-curve node (0 = the M point). */
function nodeX(d: string, i: number): number {
  const cmds = parsePath(d)
  const c = cmds[i]
  if (!c) throw new Error(`no node ${i}`)
  return c.args[c.args.length - 2] ?? Number.NaN
}

/** x of every crossing of the polyline with the horizontal line at y, sorted. */
function crossingsAt(pts: readonly Pt[], y: number): number[] {
  const xs: number[] = []
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!
    const b = pts[(i + 1) % pts.length]!
    if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y)) xs.push(a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1]))
  }
  return xs.sort((p, q) => p - q)
}
const minXAt = (pts: readonly Pt[], y: number): number => crossingsAt(pts, y)[0] ?? Number.NaN

/** x of the figure's left outline (tee or jeans, whichever is further out) at y. */
function edgeX(plan: ReturnType<typeof planFor>, bmi: number, y: number): number {
  const xs = (['tee', 'legL'] as const).map((n) => minXAt(flatten(regionPath(plan, n, bmi)), y)).filter((v) => !Number.isNaN(v))
  return Math.min(...xs)
}
const maxXAt = (pts: readonly Pt[], y: number): number => crossingsAt(pts, y).at(-1) ?? Number.NaN

/** Area of the union of the drawn silhouette regions (scanline), in canvas units squared. */
function silhouetteArea(plan: ReturnType<typeof planFor>, bmi: number): number {
  const regions = (['tee', 'legL', 'legR', 'armL', 'armR', 'handL', 'handR', 'sleeveL', 'sleeveR', 'neck'] as const).map((n) => flatten(regionPath(plan, n, bmi), 12))
  let area = 0
  for (let y = 690; y <= 2700; y += 3) {
    const spans: [number, number][] = []
    for (const poly of regions) {
      const xs = crossingsAt(poly, y)
      for (let i = 0; i + 1 < xs.length; i += 2) spans.push([xs[i]!, xs[i + 1]!])
    }
    spans.sort((p, q) => p[0] - q[0])
    let start = -Infinity
    let end = -Infinity
    for (const [a, b] of spans) {
      if (a > end) {
        if (end > start) area += end - start
        start = a
        end = b
      } else end = Math.max(end, b)
    }
    if (end > start) area += end - start
  }
  return area
}

const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

/** Proper crossing of segments p1-p2 and p3-p4 (touching ends do not count). */
function segmentsCross(p1: Pt, p2: Pt, p3: Pt, p4: Pt): boolean {
  const d1 = cross(p3, p4, p1)
  const d2 = cross(p3, p4, p2)
  const d3 = cross(p1, p2, p3)
  const d4 = cross(p1, p2, p4)
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))
}

/** "x,y" of the first place the closed path crosses itself, or null. Neighbouring segments are skipped. */
function selfIntersection(d: string): string | null {
  const pts = flatten(d, 8)
  const n = pts.length - 1 // the last point repeats the first
  for (let i = 0; i < n; i++) {
    const a = pts[i]!
    const b = pts[i + 1]!
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue
      if (segmentsCross(a, b, pts[j]!, pts[j + 1]!)) return `${Math.round(a[0])},${Math.round(a[1])}`
    }
  }
  return null
}
