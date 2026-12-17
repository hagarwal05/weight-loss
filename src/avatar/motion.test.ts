import { describe, expect, it } from 'vitest'
import { BLINK_GAP_MS, BLINK_MS, BODY_SPRING, MOOD_SPRING, MotionEngine, REACTION_MS, SpringValue, reactionPose, restFrame, sameFrame } from './motion'

/** Run a spring from `from` to `to` at 60 fps; returns the trace and the time it settled (ms). */
function run(from: number, to: number, spec = MOOD_SPRING, maxMs = 5000) {
  const s = new SpringValue(from, spec)
  s.to(to, 0)
  const trace: number[] = [s.value]
  let settled = -1
  for (let t = 16; t <= maxMs; t += 16) {
    const moving = s.step(t)
    trace.push(s.value)
    if (!moving) {
      settled = t
      break
    }
  }
  return { trace, settled, final: s.value }
}

describe('springs (stiffness 300 / damping 24 for mood, a softer one for the body)', () => {
  it('mood settles on its target in about half a second with a small overshoot', () => {
    const r = run(-1, 1)
    expect(r.final).toBe(1)
    expect(r.settled).toBeGreaterThan(300)
    expect(r.settled).toBeLessThan(800)
    // Underdamped: it passes the target a little (a lively mouth) but never by more than 8 % of the travel.
    const peak = Math.max(...r.trace)
    expect(peak).toBeGreaterThan(1)
    expect(peak).toBeLessThan(1 + 0.08 * 2)
  })

  it('the body morph takes about a second and never overshoots, so BMI stays inside the keyframes', () => {
    const r = run(17, 40, BODY_SPRING)
    expect(r.final).toBe(40)
    expect(r.settled).toBeGreaterThan(800)
    expect(r.settled).toBeLessThan(1500)
    expect(Math.max(...r.trace)).toBeLessThanOrEqual(40.0001)
    expect(Math.min(...r.trace)).toBeGreaterThanOrEqual(17)
    for (let i = 1; i < r.trace.length; i++) expect(r.trace[i]!).toBeGreaterThanOrEqual(r.trace[i - 1]! - 1e-9)
  })

  it('moves smoothly: no single 16 ms frame covers more than 12 % of the travel', () => {
    const { trace } = run(17, 40, BODY_SPRING)
    for (let i = 1; i < trace.length; i++) expect(Math.abs(trace[i]! - trace[i - 1]!)).toBeLessThan(0.12 * 23)
  })

  it('retargeting mid-flight carries velocity: no snap back, no stall', () => {
    const s = new SpringValue(17, BODY_SPRING)
    s.to(40, 0)
    s.step(300)
    const mid = s.value
    s.step(316)
    const speedBefore = s.value - mid
    expect(speedBefore).toBeGreaterThan(0)
    s.to(30, 316) // a new, nearer target while still moving up
    const afterRetarget = s.value
    s.step(332)
    expect(s.value - afterRetarget).toBeGreaterThan(0) // it kept going up first (carried velocity)...
    let t = 332
    while (s.step((t += 16)) && t < 6000);
    expect(s.value).toBe(30) // ...and still settles exactly on the new target
  })

  it('a target equal to the current one never starts a spring', () => {
    const s = new SpringValue(25, BODY_SPRING)
    s.to(25, 0)
    expect(s.step(16)).toBe(false)
    expect(s.value).toBe(25)
  })

  it('snap jumps instantly and cancels motion', () => {
    const s = new SpringValue(17, BODY_SPRING)
    s.to(40, 0)
    s.step(100)
    s.snap(22)
    expect(s.value).toBe(22)
    expect(s.step(200)).toBe(false)
    expect(s.value).toBe(22)
  })

  it('restSpeed/restDelta mean it settles (does not tick forever)', () => {
    for (const spec of [MOOD_SPRING, BODY_SPRING]) expect(run(0, 1, spec, 4000).settled).toBeGreaterThan(0)
  })
})

describe('reaction poses', () => {
  it('are exactly zero at both ends and for no reaction', () => {
    for (const kind of ['happy', 'nod'] as const) {
      expect(reactionPose(kind, 0)).toEqual({ hopY: 0, nodDy: 0, smileBoost: 0 })
      expect(reactionPose(kind, 1)).toEqual({ hopY: 0, nodDy: 0, smileBoost: 0 })
    }
    expect(reactionPose(null, 0.5)).toEqual({ hopY: 0, nodDy: 0, smileBoost: 0 })
  })

  it("'happy' is one hop up (negative y) with a smile boost that peaks mid-way", () => {
    const mid = reactionPose('happy', 0.5)
    expect(mid.hopY).toBe(-100)
    expect(mid.smileBoost).toBe(1)
    expect(mid.nodDy).toBe(0)
    expect(reactionPose('happy', 0.25).hopY).toBeGreaterThan(-100)
    expect(reactionPose('happy', 0.25).hopY).toBeLessThan(0)
  })

  it("'nod' dips the head twice and never moves the body", () => {
    const dips = Array.from({ length: 101 }, (_, i) => reactionPose('nod', i / 100))
    expect(dips.every((p) => p.hopY === 0 && p.nodDy >= 0)).toBe(true)
    const peaks = dips.filter((p, i) => i > 0 && i < 100 && p.nodDy > dips[i - 1]!.nodDy && p.nodDy >= dips[i + 1]!.nodDy)
    expect(peaks).toHaveLength(2)
    expect(Math.max(...dips.map((p) => p.nodDy))).toBeCloseTo(55, 0)
  })

  it('last well under a second and a half', () => {
    expect(REACTION_MS.happy).toBeLessThan(1500)
    expect(REACTION_MS.nod).toBeLessThan(1500)
  })
})

describe('MotionEngine', () => {
  const t = (bmi: number, m = 0) => ({ bmi, shapeBmi: bmi, m })

  it('starts at rest on its initial values and reports nothing moving', () => {
    const e = new MotionEngine(t(25))
    const r = e.step(0)
    expect(r.active).toBe(false)
    expect(sameFrame(r.frame, restFrame(t(25)))).toBe(true)
  })

  it('animates a BMI change, settles on it exactly, then goes idle', () => {
    const e = new MotionEngine(t(17))
    e.retarget(t(40), 0)
    const mid = e.step(400)
    expect(mid.active).toBe(true)
    expect(mid.frame.bmi).toBeGreaterThan(17)
    expect(mid.frame.bmi).toBeLessThan(40)
    let now = 400
    let r = mid
    while (r.active && now < 5000) r = e.step((now += 16))
    expect(r.frame.bmi).toBe(40)
    expect(r.frame.shapeBmi).toBe(40)
    expect(r.active).toBe(false)
  })

  it('moves the shape BMI and the real BMI independently (bodyChanges is shape-only)', () => {
    const e = new MotionEngine({ bmi: 17, shapeBmi: 25, m: 0 })
    e.retarget({ bmi: 40, shapeBmi: 25, m: 0 }, 0)
    const r = e.step(300)
    expect(r.frame.bmi).toBeGreaterThan(17)
    expect(r.frame.shapeBmi).toBe(25)
  })

  it('a happy reaction hops, boosts the smile, ends exactly once and lands at rest', () => {
    const e = new MotionEngine(t(25, -1))
    e.react('happy', 0)
    const mid = e.step(REACTION_MS.happy / 2)
    expect(mid.frame.hopY).toBeLessThan(-90)
    expect(mid.frame.m).toBeGreaterThan(0.5) // pushed from -1 towards a smile
    expect(mid.reactionDone).toBe(false)
    const end = e.step(REACTION_MS.happy + 1)
    expect(end.reactionDone).toBe(true)
    expect(end.frame.hopY).toBe(0)
    expect(end.frame.m).toBe(-1)
    expect(e.step(REACTION_MS.happy + 20).reactionDone).toBe(false)
  })

  it('the mood stays inside [-1, 1] even with a smile boost on a happy face', () => {
    const e = new MotionEngine(t(25, 1))
    e.react('happy', 0)
    for (let ms = 0; ms <= REACTION_MS.happy; ms += 10) expect(e.step(ms).frame.m).toBeLessThanOrEqual(1)
  })

  it('a blink closes and reopens within BLINK_MS and keeps the loop alive only while it lasts', () => {
    const e = new MotionEngine(t(25))
    e.blink(0)
    expect(e.step(BLINK_MS / 2).frame.blink).toBeCloseTo(1, 1)
    expect(e.step(BLINK_MS / 2).active).toBe(true)
    const after = e.step(BLINK_MS + 1)
    expect(after.frame.blink).toBe(0)
    expect(after.active).toBe(false)
  })

  it('blinks are scheduled 3 to 6 seconds apart', () => {
    expect(BLINK_GAP_MS).toEqual({ min: 3000, max: 6000 })
  })

  it('snap drops reactions and blinks in flight and jumps to the targets', () => {
    const e = new MotionEngine(t(17))
    e.retarget(t(40), 0)
    e.react('nod', 0)
    e.blink(0)
    e.snap(t(30, 0.5))
    const r = e.step(10)
    expect(r.frame).toEqual({ bmi: 30, shapeBmi: 30, m: 0.5, blink: 0, hopY: 0, nodDy: 0 })
    expect(r.active).toBe(false)
    expect(r.reactionDone).toBe(false)
  })
})
