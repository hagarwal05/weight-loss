import { describe, expect, it } from 'vitest'
import { flattenPath, xsAtY } from '../lib/geometry'
import { parsePath } from '../lib/path'
import { armWarp, BASE_FIGURE_HEIGHT, figureHeight, IDENTITY_WARP, INNER_RADIUS, isDefaultProportions, makeWarp, rectPath, sanitizeProportions, STRETCH_FROM_Y, warpFor, warpPath, type Proportions } from './proportions'
import { REGION_NAMES } from './template'
import { BODY_TEMPLATES, planFor, regionPath } from './templates'
import { BODY_BASES } from '../config'

/** Small deterministic PRNG so a failure reproduces. */
function rng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 2 ** 32
  }
}
const randomProportions = (r: () => number): Proportions => ({ height: r() * 2 - 1, shoulders: r() * 2 - 1, hips: r() * 2 - 1 })
const BMI_GRID = Array.from({ length: 31 }, (_, i) => 15 + i)
const CORNERS: Proportions[] = [-1, 0, 1].flatMap((height) => [-1, 0, 1].flatMap((shoulders) => [-1, 0, 1].map((hips) => ({ height, shoulders, hips }))))

describe('identity', () => {
  it('returns the input string untouched for all-zero proportions, on a BMI grid, for every region and base', () => {
    for (const base of BODY_BASES) {
      const plan = planFor(base)
      for (const bmi of BMI_GRID) {
        for (const name of REGION_NAMES) {
          const d = regionPath(plan, name, bmi)
          expect(warpPath(d, makeWarp({ height: 0, shoulders: 0, hips: 0 }))).toBe(d)
          expect(warpPath(d, warpFor(0, 0, 0))).toBe(d)
        }
      }
    }
  })

  it('treats non-finite and out-of-range inputs as clamped / zero', () => {
    expect(sanitizeProportions({ height: Number.NaN, shoulders: 7, hips: -Infinity })).toEqual({ height: 0, shoulders: 1, hips: -1 })
    expect(isDefaultProportions({ height: 0, shoulders: 0, hips: 0 })).toBe(true)
    expect(isDefaultProportions({ hips: 0.5 })).toBe(false)
    expect(makeWarp({ height: Number.NaN })).toBe(IDENTITY_WARP)
    expect(figureHeight({})).toBe(BASE_FIGURE_HEIGHT)
    expect(figureHeight({ height: 0 })).toBe(2730)
  })

  it('caches the warp for repeated proportions', () => {
    expect(warpFor(0.5, 0.25, -0.5)).toBe(warpFor(0.5, 0.25, -0.5))
    expect(warpFor(0, 0, 0)).toBe(IDENTITY_WARP)
  })
})

describe('what never moves', () => {
  it('leaves y untouched down to the stretch line for any proportions', () => {
    const r = rng(1)
    for (let i = 0; i < 400; i++) {
      const warp = makeWarp(randomProportions(r))
      const y = r() * STRETCH_FROM_Y
      const x = r() * 1000
      expect(warp(x, y)[1]).toBe(y)
    }
  })

  it('leaves the head, neck and collar region (y <= 820) completely untouched, and the neck column at every height', () => {
    const r = rng(2)
    for (let i = 0; i < 400; i++) {
      const p = randomProportions(r)
      const warp = makeWarp(p)
      const x = r() * 1000
      const y = r() * 820
      expect(warp(x, y)).toEqual([x, y])
      // Inside the inner radius nothing moves sideways, at any height.
      const nx = 500 + (r() * 2 - 1) * INNER_RADIUS
      expect(warp(nx, r() * 2700)[0]).toBe(nx)
    }
  })

  it('moves the shoulder line sideways but never vertically (broad shoulders widen the tee at y ~ 860)', () => {
    const [x, y] = makeWarp({ shoulders: 1 })(296, 858)
    expect(y).toBe(858)
    expect(x).toBeLessThan(296)
    const [x2] = makeWarp({ shoulders: -1 })(296, 858)
    expect(x2).toBeGreaterThan(296)
  })

  it('mirrors: the same offset on both sides of the centre line', () => {
    const warp = makeWarp({ height: 0.7, shoulders: -0.4, hips: 1 })
    for (const y of [900, 1100, 1500, 1800, 2300]) {
      const [lx, ly] = warp(300, y)
      const [rx, ry] = warp(700, y)
      expect(lx + rx).toBeCloseTo(1000, 9)
      expect(ly).toBe(ry)
    }
  })
})

describe('shape of the warp', () => {
  it('is strictly increasing in y and in x (nothing folds, so shapes that did not overlap cannot)', () => {
    for (const p of CORNERS) {
      const warp = makeWarp(p)
      let prevY = -Infinity
      for (let y = 0; y <= 2800; y += 5) {
        const ny = warp(300, y)[1]
        expect(ny).toBeGreaterThan(prevY)
        prevY = ny
      }
      for (let y = 700; y <= 2700; y += 25) {
        let prevX = -Infinity
        for (let x = 0; x <= 500; x += 2) {
          const nx = warp(x, y)[0]
          expect(nx).toBeGreaterThan(prevX)
          prevX = nx
        }
      }
    }
  })

  it('stretches the torso about 7 % and the legs about 12 % at the slider ends', () => {
    const tall = makeWarp({ height: 1 })
    const torso = (tall(500, 1500)[1] - tall(500, 1000)[1]) / 500
    const legs = (tall(500, 2200)[1] - tall(500, 1800)[1]) / 400
    expect(torso).toBeGreaterThan(1.065)
    expect(torso).toBeLessThan(1.075)
    expect(legs).toBeGreaterThan(1.115)
    expect(legs).toBeLessThan(1.125)
    const short = makeWarp({ height: -1 })
    expect((short(500, 2200)[1] - short(500, 1800)[1]) / 400).toBeCloseTo(0.88, 2)
  })

  it('widens the shoulders about 12 % and the hips about 14 % at the slider ends', () => {
    const sh = makeWarp({ shoulders: 1 })
    expect((500 - sh(200, 930)[0]) / 300).toBeCloseTo(1.12, 2)
    const hp = makeWarp({ hips: 1 })
    expect((500 - hp(200, 1600)[0]) / 300).toBeCloseTo(1.14, 2)
    // The hip profile is spent by the calves, and the shoulder profile by the waist.
    expect(hp(200, 2300)[0]).toBe(200)
    expect(sh(200, 1300)[0]).toBe(200)
  })

  it('moves the floor with the height slider and the viewBox follows', () => {
    expect(figureHeight({ height: 1 })).toBeGreaterThan(BASE_FIGURE_HEIGHT + 100)
    expect(figureHeight({ height: -1 })).toBeLessThan(BASE_FIGURE_HEIGHT - 100)
    expect(figureHeight({ height: 1 })).toBe(Math.round(makeWarp({ height: 1 })(500, BASE_FIGURE_HEIGHT)[1]))
    expect(figureHeight({ shoulders: 1, hips: 1 })).toBe(BASE_FIGURE_HEIGHT)
  })
})

describe('warping every region', () => {
  const plan = planFor('belly-forward')

  it('keeps the command structure and produces no NaN, for every region, BMI 15-45 and slider corner', () => {
    for (const p of CORNERS) {
      const warp = makeWarp(p)
      for (const bmi of [15, 17, 20, 25, 30, 40, 45]) {
        for (const name of REGION_NAMES) {
          const d = regionPath(plan, name, bmi)
          const w = warpPath(d, warp)
          expect(w).not.toMatch(/NaN|undefined|Infinity/)
          expect(parsePath(w).map((c) => c.cmd)).toEqual(parsePath(d).map((c) => c.cmd))
        }
      }
    }
  })

  // The shade bands deliberately run outside the limb they are clipped to, so only visible shapes are checked.
  const VISIBLE = REGION_NAMES.filter((name) => !/Shade|Shadow|^cuff/.test(name))

  it('keeps every visible region inside the canvas (x 0..1000, y 0..figureHeight) at the slider corners and random settings', () => {
    const r = rng(3)
    const settings = [...CORNERS, ...Array.from({ length: 20 }, () => randomProportions(r))]
    for (const p of settings) {
      const warp = makeWarp(p)
      const maxY = figureHeight(p)
      for (const bmi of [15, 17, 25, 33, 40, 45]) {
        for (const name of VISIBLE) {
          const pts = flattenPath(warpPath(regionPath(plan, name, bmi), warp), 12)
          for (const [x, y] of pts) {
            if (x < 0 || x > 1000 || y < 0 || y > maxY) throw new Error(`${name} @ BMI ${bmi} ${JSON.stringify(p)}: (${x.toFixed(1)}, ${y.toFixed(1)}) is outside 0..1000 x 0..${maxY}`)
          }
        }
      }
    }
  })

  it('warps flat rectangles as closed paths', () => {
    const d = warpPath(rectPath(100, 2650, 200, 13), makeWarp({ height: 1, hips: 1 }))
    expect(parsePath(d).map((c) => c.cmd)).toEqual(['M', 'L', 'L', 'L', 'Z'])
  })

  it('behaves the same for every registered template (hip-forward once it exists)', () => {
    const warp = makeWarp({ height: 1, shoulders: 1, hips: 1 })
    for (const base of BODY_BASES) {
      const bodyPlan = planFor(base)
      for (const name of VISIBLE) {
        const pts = flattenPath(warpPath(regionPath(bodyPlan, name, 40), warp), 8)
        for (const [x, y] of pts) expect(Number.isFinite(x + y)).toBe(true)
      }
    }
    expect(Object.keys(BODY_TEMPLATES).length).toBeGreaterThan(0)
  })
})

describe('the arms move rigidly with the body edge (a frame slider never fattens a limb)', () => {
  const plan = planFor('belly-forward')
  const spanAt = (d: string, y: number): number => {
    const xs = xsAtY(flattenPath(d, 14), y)
    return xs.length >= 2 ? (xs[xs.length - 1] ?? 0) - (xs[0] ?? 0) : 0
  }
  const armsFor = (bmi: number, p: Partial<Proportions>) => armWarp(regionPath(plan, 'tee', bmi), regionPath(plan, 'legL', bmi), p.height ?? 0, p.shoulders ?? 0, p.hips ?? 0)

  it('keeps hand, forearm, upper-arm and sleeve widths within 1 unit across Hips -1..1 and Shoulders -1..1', () => {
    for (const bmi of [17, 25, 40]) {
      for (const [name, y] of [['handL', 1700], ['armL', 1550], ['armL', 1000], ['sleeveL', 960]] as const) {
        const base = spanAt(warpPath(regionPath(plan, name, bmi), IDENTITY_WARP), y)
        expect(base, `${name} @ ${bmi}`).toBeGreaterThan(20)
        for (const hips of [-1, -0.5, 0.5, 1]) {
          const w = spanAt(warpPath(regionPath(plan, name, bmi), armsFor(bmi, { hips })), y)
          expect(Math.abs(w - base), `${name} @ BMI ${bmi}, hips ${hips}`).toBeLessThan(1)
        }
        for (const shoulders of [-1, -0.5, 0.5, 1]) {
          const w = spanAt(warpPath(regionPath(plan, name, bmi), armsFor(bmi, { shoulders })), y)
          expect(Math.abs(w - base), `${name} @ BMI ${bmi}, shoulders ${shoulders}`).toBeLessThan(1)
        }
      }
    }
  })

  it('keeps the arm-to-body clearance the default figure has, at every height down the arm', () => {
    const gap = (bmi: number, p: Partial<Proportions>, y: number) => {
      const body = makeWarp(p)
      const tee = xsAtY(flattenPath(warpPath(regionPath(plan, 'tee', bmi), body), 14), y)
      const leg = xsAtY(flattenPath(warpPath(regionPath(plan, 'legL', bmi), body), 14), y)
      const arm = xsAtY(flattenPath(warpPath(regionPath(plan, 'armL', bmi), armsFor(bmi, p)), 14), y)
      const edge = Math.min(tee[0] ?? Infinity, leg[0] ?? Infinity)
      return arm.length ? (arm[arm.length - 1] ?? 0) - edge : null
    }
    for (const bmi of [17, 25, 40]) {
      for (const p of [{ hips: 1 }, { hips: -1 }, { shoulders: 1 }, { shoulders: -1 }, { hips: 1, shoulders: 1 }]) {
        for (const y of [1000, 1200, 1400, 1550, 1650]) {
          const before = gap(bmi, {}, y)
          const after = gap(bmi, p, y)
          if (before === null || after === null) continue
          // The arm may not move INTO the body relative to the default figure (more than a hair), so it never overlaps wider hips.
          expect(after, `BMI ${bmi} ${JSON.stringify(p)} y ${y}`).toBeLessThanOrEqual(before + 4)
        }
      }
    }
  })

  it('is the plain warp (nothing built) when only height changes, and identity at the defaults', () => {
    const tee = regionPath(plan, 'tee', 25)
    const leg = regionPath(plan, 'legL', 25)
    expect(armWarp(tee, leg, 0, 0, 0)).toBe(IDENTITY_WARP)
    expect(armWarp(tee, leg, 0.5, 0, 0)).toBe(warpFor(0.5, 0, 0))
    const w = armWarp(tee, leg, 0.5, 0, 0.7)
    expect(w).not.toBe(warpFor(0.5, 0, 0.7))
  })

  it('moves the arms vertically exactly like the body, and nothing above the collar at all', () => {
    const w = armWarp(regionPath(plan, 'tee', 25), regionPath(plan, 'legL', 25), 0.6, 0.8, -0.7)
    const body = makeWarp({ height: 0.6, shoulders: 0.8, hips: -0.7 })
    for (const y of [900, 1200, 1700, 2100]) expect(w(250, y)[1]).toBe(body(250, y)[1])
    for (const x of [150, 300, 700]) {
      const [nx, ny] = w(x, 800)
      expect(nx).toBeCloseTo(x, 6)
      expect(ny).toBe(800)
    }
  })
})
