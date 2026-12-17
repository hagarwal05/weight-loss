import { describe, expect, it } from 'vitest'
import { bmiBand } from '@/domain/bmi'
import {
  faceCues,
  faceFullnessFor,
  healthFilter,
  healthFilterValues,
  isIdentityFilter,
  lerpFilterValues,
  vitality,
} from './vitality'
import { renderToStaticMarkup } from 'react-dom/server'

const IDENTITY = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0]
const close = (a: readonly number[], b: readonly number[], eps = 1e-9) => a.every((v, i) => Math.abs(v - (b[i] ?? NaN)) <= eps)

describe('vitality (D1: symmetric cues, 0 in the healthy band)', () => {
  it('every cue is exactly 0 across the healthy band 18.6-25', () => {
    for (let bmi = 18.6; bmi <= 25; bmi += 0.2) {
      const v = vitality(bmi)
      expect([v.desaturate, v.coolShift, v.flush, v.sweat, v.slump, v.tired], `BMI ${bmi}`).toEqual([0, 0, 0, 0, 0, 0])
      expect(v.breath).toEqual({ amp: 1, period: 4 })
    }
  })

  it('underweight: REPORT 4.4 table (-45 % at <16, ramp to -15 % just under 18.5, cool shift, slump, tired)', () => {
    const severe = vitality(15)
    expect(severe).toMatchObject({ desaturate: 0.45, coolShift: 1, slump: 1, tired: 1, flush: 0, sweat: 0, band: 'under-severe' })
    expect(vitality(16).desaturate).toBe(0.45)
    expect(vitality(17).desaturate).toBeCloseTo(0.32, 2)
    expect(vitality(18.4).desaturate).toBeGreaterThanOrEqual(0.15)
  })

  it('a band the chip names never looks identical to the healthy one (floors at both band edges)', () => {
    expect(vitality(18.49).desaturate).toBeGreaterThanOrEqual(0.15)
    expect(vitality(18.49).slump).toBeGreaterThanOrEqual(0.2)
    expect(vitality(25.5).flush).toBeGreaterThanOrEqual(0.15)
    expect(vitality(29.9).flush).toBeGreaterThanOrEqual(0.15)
  })

  it('overweight and obese: flush rises monotonically to 1, sweat starts after 30, tired after 35', () => {
    let last = vitality(25).flush
    for (let bmi = 25.5; bmi <= 40; bmi += 0.5) {
      const f = vitality(bmi).flush
      expect(f, `BMI ${bmi}`).toBeGreaterThanOrEqual(last - 1e-9)
      last = f
    }
    expect(vitality(40).flush).toBe(1)
    expect(vitality(29.9).sweat).toBe(0)
    expect(vitality(33).sweat).toBeGreaterThan(0.3)
    expect(vitality(35).tired).toBe(0)
    expect(vitality(40).tired).toBe(1)
    expect(vitality(40).sweat).toBe(1)
  })

  it('breathing is heavier at the high end and shallower and slower at the low end', () => {
    expect(vitality(40).breath.amp).toBeGreaterThan(vitality(22).breath.amp)
    expect(vitality(15).breath.amp).toBeLessThan(vitality(22).breath.amp)
    expect(vitality(15).breath.period).toBeGreaterThan(vitality(22).breath.period)
    expect(vitality(40).breath.period).toBeGreaterThan(vitality(22).breath.period)
  })

  it('uses the domain layer band, so it can never disagree with the chip', () => {
    for (let bmi = 14; bmi <= 48; bmi += 0.25) expect(vitality(bmi).band).toBe(bmiBand(bmi))
  })

  it('a non-finite BMI looks neutral (not the heaviest or thinnest figure)', () => {
    for (const bad of [NaN, Infinity, -Infinity]) {
      const v = vitality(bad)
      expect([v.desaturate, v.flush, v.sweat, v.slump, v.tired]).toEqual([0, 0, 0, 0, 0])
    }
    expect(vitality(NaN).band).toBeNull()
  })

  it('is continuous, except the documented band-edge floors (18.5 and 25) which ease over 0.1 BMI', () => {
    const keys = ['desaturate', 'coolShift', 'flush', 'sweat', 'slump', 'tired'] as const
    let prev = vitality(14)
    for (let bmi = 14.1; bmi <= 48; bmi += 0.1) {
      const v = vitality(bmi)
      for (const k of keys) {
        const jump = Math.abs(v[k] - prev[k])
        // The only step bigger than 0.2 is the underweight floor (0.33 cool shift) leaving at 18.5-18.6.
        if (bmi > 18.5 && bmi < 18.7) expect(jump, `${k} at ${bmi.toFixed(1)}`).toBeLessThanOrEqual(0.34)
        else expect(jump, `${k} at ${bmi.toFixed(1)}`).toBeLessThan(0.2)
      }
      prev = v
    }
  })

  it('the underweight floor holds right up to the 18.5 edge, so the chip never names a band that looks healthy', () => {
    expect(vitality(18.49)).toMatchObject({ desaturate: 0.15, coolShift: 0.33, slump: 0.2, tired: 0.2 })
    expect(vitality(18.7)).toMatchObject({ desaturate: 0, coolShift: 0, slump: 0, tired: 0 })
  })
})

describe('faceCues: both ends read as comparably "off" (critique item 2)', () => {
  it('BMI 40 carries a clear sweat drop, blush and tired eyes; BMI 17 carries tired eyes', () => {
    const heavy = faceCues(vitality(40), 0)
    const thin = faceCues(vitality(17), 0)
    expect(heavy.sweat).toBeGreaterThanOrEqual(0.22) // the critic's suggested 0.17 -> 0.22
    expect(heavy.blush).toBeCloseTo(0.75, 5)
    expect(heavy.tired).toBeGreaterThanOrEqual(0.65) // 0.55 -> 0.65
    expect(thin.tired).toBeGreaterThan(0.6)
    expect(thin.sweat).toBe(0)
    // Strength at the heavy end is within 25 % of the thin end's tired eyes: not a one-sided cue.
    expect(heavy.tired / thin.tired).toBeGreaterThan(0.75)
  })

  it('the head fades its first drop in over sweat 0-0.25, so 0.22 shows it at ~90 % opacity', () => {
    const s = faceCues(vitality(40), 0).sweat
    const t = Math.min(1, s / 0.25)
    expect(t * t * (3 - 2 * t)).toBeGreaterThan(0.9)
    expect(s).toBeLessThan(0.45) // still ONE drop (the second appears above 0.45)
  })

  it('underweight tired eyes ease on a neutral or smiling face but keep full strength on a frown', () => {
    const v = vitality(15)
    expect(faceCues(v, -1).tired).toBe(1)
    expect(faceCues(v, 0).tired).toBe(0.75)
    expect(faceCues(v, 1).tired).toBe(0.75)
    expect(faceCues(v, -0.25).tired).toBeGreaterThan(0.75)
  })

  it("'literal' replaces the flush with the tint but keeps the non-colour cues (sweat, tired eyes)", () => {
    const v = vitality(40)
    const lit = faceCues(v, 0, 'literal')
    expect(lit.blush).toBe(0)
    expect(lit.sweat).toBe(faceCues(v, 0, 'vitality').sweat)
    expect(lit.tired).toBe(faceCues(v, 0, 'vitality').tired)
  })

  it('face fullness is capped at 0.58 (critique item 3) and starts after BMI ~26', () => {
    expect(faceFullnessFor(1)).toBe(0.58)
    expect(faceFullnessFor(0.9)).toBeCloseTo(0.58, 5)
    expect(faceFullnessFor(0.42)).toBe(0)
    expect(faceFullnessFor(0)).toBe(0)
    expect(faceFullnessFor(0.66)).toBeCloseTo(0.29, 2)
  })
})

describe('health filter: vitality vs literal', () => {
  it('is the identity matrix across 18.6-25, in both styles', () => {
    for (const bmi of [18.6, 20, 22, 24, 25]) {
      for (const style of ['vitality', 'literal'] as const) {
        const f = healthFilterValues(bmi, style)
        expect(close(f.matrix, IDENTITY, 1e-6), `${style} @ ${bmi}`).toBe(true)
        expect(isIdentityFilter(f)).toBe(true)
      }
    }
  })

  it("'literal' is identical to 'vitality' below 25, including the underweight cool shift", () => {
    for (const bmi of [14, 16, 17, 18, 18.5, 21, 24.9, 25]) {
      expect(close(healthFilterValues(bmi, 'literal').matrix, healthFilterValues(bmi, 'vitality').matrix), `BMI ${bmi}`).toBe(true)
    }
  })

  it('underweight is a real change (not the identity): desaturated and shifted cool', () => {
    const f = healthFilterValues(15)
    expect(isIdentityFilter(f)).toBe(false)
    expect(f.saturate).toBeCloseTo(0.55, 2)
    // Blue gain up, red gain down: the cool grey-blue shift.
    expect(f.matrix[12]!).toBeGreaterThan(f.matrix[0]!)
  })

  it("'literal' differs from 'vitality' at BMI 35: vitality warms toward red, literal toward yellow-olive", () => {
    const v = healthFilterValues(35, 'vitality')
    const l = healthFilterValues(35, 'literal')
    expect(close(v.matrix, l.matrix, 1e-3)).toBe(false)
    expect(l.saturate).toBeCloseTo(1.2, 5)
    expect(l.hueRotate).toBeCloseTo(10, 5)
    expect(isIdentityFilter(l)).toBe(false)
    const skin: [number, number, number] = [216, 152, 93]
    const base = hue(skin)
    expect(hue(applyToSkin(v.matrix, skin))).toBeLessThan(base) // toward red
    expect(hue(applyToSkin(l.matrix, skin))).toBeGreaterThan(base) // toward yellow
    // At BMI 40 the literal tint is clearly olive: hue past 45 degrees, where vitality stays orange-red.
    expect(hue(applyToSkin(healthFilterValues(40, 'literal').matrix, skin))).toBeGreaterThan(45)
    expect(hue(applyToSkin(healthFilterValues(40, 'vitality').matrix, skin))).toBeLessThan(base)
  })

  it('the literal tint ramps up with BMI (0.3 at 26 to 0.6 at 40) and never tints below 25', () => {
    const skin: [number, number, number] = [216, 152, 93]
    const shift = (bmi: number) => hue(applyToSkin(healthFilterValues(bmi, 'literal').matrix, skin)) - hue(skin)
    expect(shift(25)).toBe(0)
    expect(shift(26)).toBeGreaterThan(-5) // sepia at 0.3 desaturates first; hue is still near the original
    expect(shift(40)).toBeGreaterThan(shift(35))
    expect(shift(35)).toBeGreaterThan(shift(30))
    expect(isIdentityFilter(healthFilterValues(25, 'literal'))).toBe(true)
    expect(isIdentityFilter(healthFilterValues(25.5, 'literal'))).toBe(false)
  })

  it('vitality flushes warm at the heavy end: saturation up, hue toward red', () => {
    const f = healthFilterValues(40, 'vitality')
    expect(f.saturate).toBeCloseTo(1.12, 5)
    expect(f.hueRotate).toBeCloseTo(-6, 5)
  })

  it('the matrix is 20 finite numbers for every BMI and both styles', () => {
    for (let bmi = 10; bmi <= 70; bmi += 0.5) {
      for (const style of ['vitality', 'literal'] as const) {
        const m = healthFilterValues(bmi, style).matrix
        expect(m).toHaveLength(20)
        expect(m.every(Number.isFinite)).toBe(true)
      }
    }
  })

  it('renders as ONE feColorMatrix (three chained primitives per skin group cost time on iOS)', () => {
    const html = renderToStaticMarkup(<svg>{healthFilter('f1', healthFilterValues(40, 'literal'))}</svg>)
    expect(html).toMatch(/<filter id="f1"/)
    expect(html.match(/<feColorMatrix/g)).toHaveLength(1)
    expect(html).toContain('color-interpolation-filters="sRGB"')
    expect(html).not.toMatch(/NaN|undefined/)
    expect(html.match(/values="([^"]+)"/)?.[1]?.split(' ')).toHaveLength(20)
  })

  it('lerpFilterValues blends every entry', () => {
    const a = healthFilterValues(15)
    const b = healthFilterValues(40)
    const mid = lerpFilterValues(a, b, 0.5)
    expect(mid.matrix).toHaveLength(20)
    expect(mid.matrix[0]!).toBeCloseTo((a.matrix[0]! + b.matrix[0]!) / 2, 9)
    expect(lerpFilterValues(a, b, 0).saturate).toBe(a.saturate)
    expect(lerpFilterValues(a, b, 1).hueRotate).toBe(b.hueRotate)
  })
})

/** Apply a 4x5 colour matrix to an opaque RGB colour (0-255). */
function applyToSkin(m: readonly number[], rgb: readonly [number, number, number]): [number, number, number] {
  const [r, g, b] = rgb.map((v) => v / 255) as [number, number, number]
  const row = (i: number) => (m[i * 5]! * r + m[i * 5 + 1]! * g + m[i * 5 + 2]! * b + m[i * 5 + 4]!) * 255
  return [row(0), row(1), row(2)]
}

/** Hue angle in degrees (0 = red, 60 = yellow, 120 = green) of an 0-255 RGB colour. */
function hue([r, g, b]: readonly [number, number, number]): number {
  const mx = Math.max(r, g, b)
  const mn = Math.min(r, g, b)
  if (mx === mn) return 0
  const d = mx - mn
  const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4
  return (h * 60 + 360) % 360
}
