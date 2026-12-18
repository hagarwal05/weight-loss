import { describe, expect, it } from 'vitest'
import { flattenPath, xsAtY } from './lib/geometry'
import { BODY_BASES, BODY_CHANGES, type BodyChanges } from './config'
import { appliedFrame, calibratedShapeBmi, figureArgs, NARROW_FULL_BMI, shapeBmiFor, TWEAK_FULL_BMI, tweakGate } from './render'
import { makeWarp, warpPath } from './body/proportions'
import { planFor, regionPath } from './body/templates'
import { resolveLook } from './palettes'
import { vitality } from './vitality'

describe('calibratedShapeBmi (the Build slider; shape only)', () => {
  // [real BMI, bodyChanges, build, expected shape BMI]
  const table: [number, BodyChanges, number, number][] = [
    // (a) ignored entirely while the real BMI is below 18.5, in either direction
    [17, 'on', 5, 17],
    [17, 'on', -5, 17],
    [18.4, 'on', 3, 18.4],
    [16, 'subtle', 2, shapeBmiFor(16, 'subtle')],
    [15, 'off', -4, 25],
    // (b) from 18.5 up, never below 18.5
    [18.5, 'on', -5, 18.5],
    [18.5, 'on', 0, 18.5],
    [19, 'on', -5, 18.5],
    [22, 'on', -5, 18.5],
    [22, 'on', -3, 19],
    [25, 'on', -5, 20],
    [40, 'on', -5, 35],
    // fuller
    [22, 'on', 3, 25],
    [25, 'on', 0.5, 25.5],
    [40, 'on', 5, 45],
    [68, 'on', 5, 70],
    // bodyChanges composes first, then the nudge is added to the shape BMI
    [22, 'off', 2, 27],
    [22, 'off', -5, 20],
    [30, 'subtle', 0, 27],
    [30, 'subtle', 2, 29],
    [30, 'subtle', -5, 22],
    // 19 is only 0.5 BMI past the line: the nudge is faded in (tweakGate = 0.104), so just -0.52 of -5 applies
    [19, 'subtle', -5, 22.6 - 0.52],
    // no data (non-finite) draws the neutral body and the nudge still applies
    [Number.NaN, 'on', 1, 23],
  ]
  it.each(table)('real BMI %s, body changes %s, build %s -> shape %s', (bmi, bodyChanges, build, expected) => {
    expect(calibratedShapeBmi(bmi, bodyChanges, build)).toBeCloseTo(expected, 9)
  })

  it('without a build it is exactly shapeBmiFor', () => {
    for (const changes of BODY_CHANGES) for (let bmi = 14; bmi <= 50; bmi += 0.5) expect(calibratedShapeBmi(bmi, changes, 0)).toBe(shapeBmiFor(bmi, changes))
  })

  it('never draws a healthy-weight user below 18.5, and never touches a low-range user (sweep)', () => {
    for (const changes of BODY_CHANGES) {
      for (let bmi = 12; bmi <= 60; bmi += 0.25) {
        for (let build = -5; build <= 5; build += 0.5) {
          const shape = calibratedShapeBmi(bmi, changes, build)
          if (bmi < 18.5) expect(shape).toBe(shapeBmiFor(bmi, changes))
          else expect(shape).toBeGreaterThanOrEqual(18.5)
          expect(Number.isFinite(shape)).toBe(true)
        }
      }
    }
  })

  it('ignores a non-finite build', () => {
    expect(calibratedShapeBmi(25, 'on', Number.NaN)).toBe(25)
  })

  it('ignores the build while the low-range flag is on, even when the BMI has already passed 18.5 (the debounce)', () => {
    for (const build of [-5, 5]) {
      expect(calibratedShapeBmi(18.6, 'on', build, true)).toBe(18.6)
      expect(calibratedShapeBmi(21.5, 'on', build, true)).toBe(21.5)
    }
    expect(calibratedShapeBmi(18.6, 'on', 5, false)).toBeGreaterThan(18.6)
  })

  it('is continuous across 18.5 for the biggest build: no overnight jump when the trend crosses the line', () => {
    let prev = calibratedShapeBmi(17, 'on', 5)
    for (let bmi = 17; bmi <= 24; bmi += 0.01) {
      const shape = calibratedShapeBmi(bmi, 'on', 5)
      // The BMI itself moves 0.01; the nudge may add at most its own slope (5 * 1.5 / 2.5 = 3 per unit).
      expect(Math.abs(shape - prev)).toBeLessThan(0.01 * 4)
      prev = shape
    }
    // The domain draws at most 0.02 f a day (about 0.1 BMI near here), so a day's step stays gentle.
    expect(calibratedShapeBmi(18.5, 'on', 5)).toBe(18.5)
    expect(calibratedShapeBmi(18.6, 'on', 5) - 18.6).toBeLessThan(0.4)
  })
})

describe('tweakGate', () => {
  it('is 0 in the low range, rises smoothly to 1 at TWEAK_FULL_BMI, and stays there', () => {
    expect(tweakGate(15)).toBe(0)
    expect(tweakGate(18.49)).toBe(0)
    expect(tweakGate(18.5)).toBe(0)
    expect(tweakGate(TWEAK_FULL_BMI)).toBe(1)
    expect(tweakGate(40)).toBe(1)
    let prev = 0
    for (let bmi = 18.5; bmi <= TWEAK_FULL_BMI; bmi += 0.05) {
      const g = tweakGate(bmi)
      expect(g).toBeGreaterThanOrEqual(prev)
      prev = g
    }
  })

  it('is 0 for the debounced low-range flag at any BMI, and neutral (fully on) for no data', () => {
    expect(tweakGate(30, true)).toBe(0)
    expect(tweakGate(19, true)).toBe(0)
    expect(tweakGate(Number.NaN)).toBe(1)
  })
})

describe('appliedFrame (Shoulders / Hips as drawn)', () => {
  it('draws nothing in the low range, whatever the sliders say', () => {
    for (const v of [-1, -0.5, 0.5, 1]) {
      expect(appliedFrame(v, 17, 17)).toBe(0)
      expect(appliedFrame(v, 16, 16)).toBe(0)
      expect(appliedFrame(v, 22, 22, true)).toBe(0)
    }
  })

  it('passes a healthy-weight widening through unchanged and never returns -0', () => {
    expect(appliedFrame(1, 25, 25)).toBe(1)
    expect(appliedFrame(0.4, 40, 40)).toBe(0.4)
    expect(Object.is(appliedFrame(-1, 17, 17), -0)).toBe(false)
    expect(Object.is(appliedFrame(0, 25, 25), 0)).toBe(true)
  })

  it('caps narrowing near the line and gives the full range from NARROW_FULL_BMI', () => {
    expect(appliedFrame(-1, 22, 18.5)).toBe(0)
    expect(appliedFrame(-1, 22, 22)).toBeGreaterThan(-0.6)
    expect(appliedFrame(-1, 30, NARROW_FULL_BMI)).toBe(-1)
    expect(appliedFrame(-1, 30, 40)).toBe(-1)
  })
})

describe('the figure is never drawn narrower than the default 18.5 figure (the safety floor for Shoulders / Hips)', () => {
  /** Half-width of the outer silhouette (tee or jeans) at a few heights. */
  const HEIGHTS = Array.from({ length: 64 }, (_, i) => 880 + i * 20)
  const halfAt = (base: (typeof BODY_BASES)[number], bmi: number, warp?: ReturnType<typeof makeWarp>): number[] => {
    const plan = planFor(base)
    return HEIGHTS.map((y) => {
      let best = 0
      for (const name of ['tee', 'legL'] as const) {
        const d = regionPath(plan, name, bmi)
        const xs = xsAtY(flattenPath(warp ? warpPath(d, warp) : d, 12), y)
        if (xs.length) best = Math.max(best, 500 - (xs[0] ?? 500))
      }
      return best
    })
  }

  it('holds for every base, every real BMI from 18.5 up, with Build -5 and both width sliders at -1 (and the real-BMI-22 case from the review)', () => {
    for (const base of BODY_BASES) {
      const floor = halfAt(base, 18.5)
      for (const bmi of [18.5, 19, 20, 21, 22, 23, 24, 25, 26, 28, 32, 40]) {
        for (const build of [0, -5]) {
          const shape = calibratedShapeBmi(bmi, 'on', build)
          const args = figureArgs({ bmi, m: 0, look: resolveLook({ build, shoulders: -1, hips: -1 }), healthStyle: 'vitality', idPrefix: 'x-' })
          expect(args.bmi).toBeCloseTo(shape, 9)
          const warp = makeWarp({ shoulders: args.look.shoulders, hips: args.look.hips })
          const widths = halfAt(base, args.bmi, warp)
          widths.forEach((w, i) => {
            if (floor[i] && w) expect(w, `${base} real ${bmi} build ${build} y ${HEIGHTS[i]}`).toBeGreaterThanOrEqual((floor[i] ?? 0) - 0.01)
          })
        }
      }
    }
  }, 60_000)

  it('below 18.5 the width sliders change nothing: the figure is the default one', () => {
    for (const bmi of [14, 16, 17, 18.4]) {
      const args = figureArgs({ bmi, m: 0, look: resolveLook({ build: 5, shoulders: -1, hips: 1 }), healthStyle: 'vitality', idPrefix: 'x-' })
      expect(args.look.shoulders).toBe(0)
      expect(args.look.hips).toBe(0)
      expect(args.bmi).toBe(bmi)
    }
  })

  it('also holds while the debounced flag is on above 18.5', () => {
    const args = figureArgs({ bmi: 18.7, lowRange: true, m: 0, look: resolveLook({ build: 5, shoulders: 1, hips: -1 }), healthStyle: 'vitality', idPrefix: 'x-' })
    expect(args.look.shoulders).toBe(0)
    expect(args.look.hips).toBe(0)
    expect(args.bmi).toBe(18.7)
  })
})

describe('figureArgs with a build', () => {
  const args = (bmi: number, build: number) => figureArgs({ bmi, m: 0, look: resolveLook({ build }), healthStyle: 'vitality', idPrefix: 'x-' })

  it('draws the shape at the calibrated BMI but reads every health cue from the real BMI', () => {
    const slim = args(40, -5)
    const plain = args(40, 0)
    expect(slim.bmi).toBe(35)
    expect(plain.bmi).toBe(40)
    expect(slim.f).toBeLessThan(plain.f)
    expect(slim.vitality).toEqual(plain.vitality)
    expect(slim.filter).toEqual(plain.filter)
    expect(slim.vitality).toEqual(vitality(40))
  })

  it('keeps the low-range look and shape when the real BMI is low, whatever the build', () => {
    for (const build of [-5, 0, 5]) {
      const a = args(17, build)
      expect(a.bmi).toBe(17)
      expect(a.vitality).toEqual(vitality(17))
    }
  })

  it('an explicit shapeBmi wins (AvatarView passes its animated value)', () => {
    expect(figureArgs({ bmi: 30, shapeBmi: 28, m: 0, look: resolveLook({ build: 5 }), healthStyle: 'vitality', idPrefix: 'x-' }).bmi).toBe(28)
  })
})
