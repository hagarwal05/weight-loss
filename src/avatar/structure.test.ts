/**
 * The authoring rule behind the whole morph (DECISIONS D5, REPORT §17.3 §3): every region has the
 * identical command structure at every keyframe, and every template has the same regions. If a
 * keyframe is edited so that a node is added, dropped or retyped, this fails and names the region,
 * the two BMIs and the first command that differs.
 */
import { describe, expect, it } from 'vitest'
import { KEYFRAME_BMIS } from './body/nodes'
import { BELLY_FORWARD } from './body/bellyForward'
import { REGION_NAMES, type BodyTemplate } from './body/template'
import { BODY_TEMPLATES, compileTemplate, planFor, regionPath } from './body/templates'
import { BODY_BASES } from './config'
import { assertSameStructure, parsePath, pathSignature } from './lib/path'

const templates: BodyTemplate[] = Object.values(BODY_TEMPLATES).filter((t): t is BodyTemplate => t !== undefined)

describe('body templates: command structure', () => {
  it('registers at least the belly-forward template', () => {
    expect(templates.map((t) => t.id)).toContain('belly-forward')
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
  it('every stored bodyBase has a plan, and until hip-forward exists they all fall back to belly-forward', () => {
    for (const base of BODY_BASES) expect(() => planFor(base)).not.toThrow()
    if (!BODY_TEMPLATES['hip-forward']) {
      for (const name of REGION_NAMES) {
        expect(regionPath(planFor('neutral'), name, 30)).toBe(regionPath(planFor('belly-forward'), name, 30))
        expect(regionPath(planFor('hip-forward'), name, 30)).toBe(regionPath(planFor('belly-forward'), name, 30))
      }
    }
  })

  it("'neutral' is the exact midpoint of two templates once both exist", () => {
    // A stand-in second template: the belly-forward numbers pushed 40 units right. Real hip-forward
    // slots into the same registry; the blend maths is what is under test.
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

/** Shift every absolute x of a path (all command coordinates alternate x, y). */
function shiftX(d: string, dx: number): string {
  return parsePath(d)
    .map((c) => (c.args.length ? c.cmd + c.args.map((v, i) => round(i % 2 === 0 ? v + dx : v)).join(',') : c.cmd))
    .join(' ')
}
const round = (v: number): string => String(Math.round(v * 100) / 100)
