import { describe, expect, it } from 'vitest'
import {
  assertSameStructure,
  assertTracksCompatible,
  byBmi,
  clamp,
  compilePath,
  evalPath,
  invLerp,
  lerp,
  lerpColor,
  lerpPath,
  mirrorKeyframesX,
  mirrorPathX,
  parsePath,
  pathSignature,
  piecewise,
  piecewiseColor,
  piecewiseNumber,
  serializePath,
  smoothstep,
  tokenize,
  trackKeyframes,
} from './path'

/** Canonical text of a path: the serializer joins every argument with commas. */
const canon = (d: string): string => serializePath(parsePath(d))

describe('tokenize / parsePath', () => {
  it('splits commands and numbers, including exponents, signs and compact forms', () => {
    expect(tokenize('M10-5.5e1.5L-.5,2').map((t) => (t.kind === 'cmd' ? t.value : t.value))).toEqual(['M', 10, -55, 0.5, 'L', -0.5, 2])
  })

  it('throws on a character that is not path syntax, naming the position', () => {
    expect(() => tokenize('M0,0 X5')).toThrow(/Unexpected character 'X' at 5/)
  })

  it('expands implicit repeats and turns repeated M into L', () => {
    expect(pathSignature('M0,0 10,10 20,20')).toBe('M L L')
    expect(pathSignature('m0,0 1,1')).toBe('m l')
    expect(pathSignature('C1,1 2,2 3,3 4,4 5,5 6,6')).toBe('C C')
  })

  it('rejects a command with too few numbers and a path that starts with a number', () => {
    expect(() => parsePath('M0,0 C1,1 2,2')).toThrow(/Command 'C' needs 6 numbers, got 4 at 13/)
    expect(() => parsePath('5,5 M0,0')).toThrow(/must start with a command/)
  })

  it('serialises with comma-joined arguments, 2-decimal rounding and no "-0"', () => {
    expect(serializePath(parsePath('M0.123456,-0.001 L1,2 Z'))).toBe('M0.12,0 L1,2 Z')
    expect(serializePath(parsePath('C1 2 3 4 5 6'))).toBe('C1,2,3,4,5,6')
  })
})

describe('assertSameStructure', () => {
  it('passes for the same letters, whatever the numbers', () => {
    expect(() => assertSameStructure('M0,0 C1,1 2,2 3,3 Z', 'M9,9 C8,8 7,7 6,6 Z')).not.toThrow()
  })

  it('names the first differing command, its index and the letters', () => {
    expect(() => assertSameStructure('M0,0 C1,1 2,2 3,3 Z', 'M0,0 L3,3 Z', 'torso (BMI 17 vs BMI 40)')).toThrow(
      /torso \(BMI 17 vs BMI 40\): command #2 differs: 'C' vs 'L'/,
    )
  })

  it('treats absolute and relative as different (they cannot be lerped together)', () => {
    expect(() => assertSameStructure('M0,0 L1,1', 'M0,0 l1,1')).toThrow(/command #2 differs: 'L' vs 'l'/)
  })

  it('reports a command-count mismatch with the first extra command', () => {
    expect(() => assertSameStructure('M0,0 L1,1 Z', 'M0,0 L1,1 L2,2 Z')).toThrow(/command #3 differs: 'Z' vs 'L'/)
    expect(() => assertSameStructure('M0,0 L1,1', 'M0,0 L1,1 L2,2')).toThrow(/command count differs: 2 vs 3; first extra command is #3 'L'/)
  })

  it('rejects arcs whose flags differ and labels unparseable input', () => {
    expect(() => assertSameStructure('M0,0 A5,5 0 0 1 9,9', 'M0,0 A5,5 0 1 1 9,9')).toThrow(/arc #2 flags differ/)
    expect(() => assertSameStructure('M0,0 Q', 'M0,0 L1,1', 'region')).toThrow(/region: first path does not parse/)
  })
})

describe('lerpPath / piecewise', () => {
  const a = 'M0,0 C0,10 10,10 10,0 Z'
  const b = 'M100,200 C100,210 110,210 110,200 Z'

  it('interpolates every number linearly', () => {
    expect(lerpPath(a, b, 0.5)).toBe(canon('M50,100 C50,110 60,110 60,100 Z'))
    expect(lerpPath(a, b, 0.25)).toBe(canon('M25,50 C25,60 35,60 35,50 Z'))
  })

  it('returns the endpoints exactly at t = 0 and t = 1, without needing matching structure', () => {
    expect(lerpPath(a, 'M1,1 L2,2', 0)).toBe(canon(a))
    expect(lerpPath('M1,1 L2,2', a, 1)).toBe(canon(a))
  })

  it('does not interpolate arc flags', () => {
    expect(lerpPath('M0,0 A5,5 0 0 1 9,9', 'M0,0 A9,9 0 0 1 99,99', 0.5)).toBe('M0,0 A7,7,0,0,1,54,54')
  })

  it('piecewise picks the neighbouring keyframes and clamps outside the range', () => {
    const kf = [
      { bmi: 40, d: 'M40,0 L0,0' },
      { bmi: 17, d: 'M17,0 L0,0' },
      { bmi: 25, d: 'M25,0 L0,0' },
    ]
    expect(piecewise(kf, 17)).toBe('M17,0 L0,0')
    expect(piecewise(kf, 21)).toBe('M21,0 L0,0')
    expect(piecewise(kf, 25)).toBe('M25,0 L0,0')
    expect(piecewise(kf, 32.5)).toBe('M32.5,0 L0,0')
    expect(piecewise(kf, 5)).toBe('M17,0 L0,0')
    expect(piecewise(kf, 90)).toBe('M40,0 L0,0')
    expect(() => piecewise([], 20)).toThrow(/no keyframes/)
  })
})

describe('compilePath / evalPath', () => {
  const kf = [
    { bmi: 17, d: 'M0,0 C0,10 10,10 10,0 Z' },
    { bmi: 25, d: 'M10,10 C10,20 20,20 20,10 Z' },
    { bmi: 40, d: 'M40,40 C40,50 50,50 50,40 Z' },
  ]

  it('gives exactly what the string API gives, for every BMI', () => {
    const track = compilePath(kf)
    for (let bmi = 10; bmi <= 48; bmi += 0.7) expect(evalPath(track, bmi)).toBe(piecewise(kf, bmi))
  })

  it('refuses to compile keyframes whose structure differs and names the region', () => {
    expect(() => compilePath([kf[0]!, { bmi: 25, d: 'M0,0 L1,1 Z' }], 'belly-forward.tee')).toThrow(/belly-forward\.tee \(BMI 17 vs BMI 25\)/)
    expect(() => compilePath([], 'x')).toThrow(/x: no keyframes/)
  })

  it('blends two compatible tracks per number; weight 0.5 is the exact midpoint', () => {
    const t1 = compilePath(kf)
    const far = compilePath(kf.map((k) => ({ bmi: k.bmi, d: k.d.replace(/\d+(\.\d+)?/g, (n) => String(Number(n) + 100)) })))
    const mid = evalPath(t1, 21, { track: far, weight: 0.5 })
    expect(mid).toBe(lerpPath(evalPath(t1, 21), evalPath(far, 21), 0.5))
    expect(evalPath(t1, 21, { track: far, weight: 0 })).toBe(evalPath(t1, 21))
    expect(evalPath(t1, 21, { track: far, weight: 1 })).toBe(evalPath(far, 21))
    // Blending a track with itself changes nothing, at any weight.
    expect(evalPath(t1, 21, { track: t1, weight: 0.37 })).toBe(evalPath(t1, 21))
    // The midpoint of a track and a copy shifted by +100 is the track shifted by +50, exactly.
    expect(evalPath(t1, 17, { track: far, weight: 0.5 })).toBe(canon('M50,50 C50,60 60,60 60,50 Z'))
  })

  it('assertTracksCompatible catches different structure and different keyframe BMIs', () => {
    const base = compilePath(kf)
    expect(() => assertTracksCompatible(base, compilePath(kf), 'ok')).not.toThrow()
    expect(() => assertTracksCompatible(base, compilePath([{ bmi: 17, d: 'M0,0 L1,1' }]), 'tee')).toThrow(/tee: command structure differs/)
    expect(() => assertTracksCompatible(base, compilePath(kf.map((k) => ({ ...k, bmi: k.bmi + 1 }))), 'tee')).toThrow(/keyframe BMIs differ/)
  })

  it('trackKeyframes round-trips the authored keyframes', () => {
    expect(trackKeyframes(compilePath(kf))).toEqual(kf.map((k) => ({ bmi: k.bmi, d: canon(k.d) })))
  })
})

describe('mirrorPathX', () => {
  it('reflects absolute coordinates about x = 500 and keeps the structure', () => {
    expect(mirrorPathX('M400,10 C410,20 420,30 430,40 Z')).toBe(canon('M600,10 C590,20 580,30 570,40 Z'))
    expect(pathSignature(mirrorPathX('M400,10 C410,20 420,30 430,40 Z'))).toBe('M C Z')
  })

  it('negates relative x, flips the arc sweep and handles H', () => {
    expect(mirrorPathX('m10,5 l3,4')).toBe('m-10,5 l-3,4')
    expect(mirrorPathX('M0,0 H100')).toBe('M1000,0 H900')
    expect(mirrorPathX('M0,0 A5,5 30 0 1 9,9')).toBe('M1000,0 A5,5,-30,0,0,991,9')
  })

  it('is its own inverse', () => {
    const d = 'M123.45,6 C1,2 3,4 5,6 Z'
    expect(mirrorPathX(mirrorPathX(d))).toBe(canon(d))
    expect(mirrorKeyframesX([{ bmi: 17, d }])[0]?.bmi).toBe(17)
  })
})

describe('scalars, numbers and colours', () => {
  it('clamp / lerp / invLerp / smoothstep', () => {
    expect(clamp(5, 0, 3)).toBe(3)
    expect(clamp(-5, 0, 3)).toBe(0)
    expect(lerp(10, 20, 0.25)).toBe(12.5)
    expect(invLerp(10, 20, 15)).toBe(0.5)
    expect(invLerp(5, 5, 99)).toBe(0)
    expect(smoothstep(0, 1, -1)).toBe(0)
    expect(smoothstep(0, 1, 2)).toBe(1)
    expect(smoothstep(0, 1, 0.5)).toBe(0.5)
    expect(smoothstep(0, 1, 0.25)).toBeLessThan(0.25)
  })

  it('piecewiseNumber interpolates and clamps', () => {
    const k = [
      { bmi: 16, v: 0 },
      { bmi: 18, v: 10 },
      { bmi: 20, v: 10 },
    ]
    expect(piecewiseNumber(k, 17)).toBe(5)
    expect(piecewiseNumber(k, 19)).toBe(10)
    expect(piecewiseNumber(k, 0)).toBe(0)
    expect(piecewiseNumber(k, 99)).toBe(10)
  })

  it('lerpColor mixes in sRGB, accepts #rgb, and rejects junk', () => {
    expect(lerpColor('#000000', '#ffffff', 0.5)).toBe('#808080')
    expect(lerpColor('#f00', '#00f', 0)).toBe('#ff0000')
    expect(lerpColor('#ff0000', '#0000ff', 1)).toBe('#0000ff')
    expect(() => lerpColor('red', '#fff', 0.5)).toThrow(/expected #rgb or #rrggbb/)
    expect(piecewiseColor([{ bmi: 0, v: '#000000' }, { bmi: 10, v: '#ffffff' }], 5)).toBe('#808080')
  })

  it('byBmi sorts its keys (object key order is not BMI order) and handles numbers and colours', () => {
    expect(byBmi(21, { 40: 100, 17: 0, 25: 20 })).toBe(10)
    expect(byBmi(32.5, { 40: 100, 17: 0, 25: 20 })).toBe(60)
    expect(byBmi(5, { 17: 3, 25: 4 })).toBe(3)
    expect(byBmi(17, { 17: '#000000', 25: '#ffffff' })).toBe('#000000')
    expect(byBmi(21, { 17: '#000000', 25: '#ffffff' })).toBe('#808080')
    expect(() => byBmi(1, {})).toThrow(/empty table/)
  })
})
