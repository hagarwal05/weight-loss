/**
 * The avatar's motion model, with no React and no DOM: springs, the blink and the reactions as plain
 * functions of time, so every number is unit-testable and the hook (useAvatarMotion) only schedules frames.
 *
 * Springs are Motion 15's `spring` generator (the same maths as `animate`, but ~2.5 KB gzip instead of the
 * ~30 KB the full `animate` pulls in). Retargeting carries the current velocity into the new spring, so
 * dragging a slider (or a second weigh-in landing mid-morph) never stalls or snaps.
 */
import { spring, type KeyframeGenerator } from 'motion'
import { clamp } from './lib/path'

export type AvatarReaction = 'happy' | 'nod'

export interface SpringSpec {
  stiffness: number
  damping: number
  /** Settled when within this distance of the target... */
  restDelta: number
  /** ...and slower than this (units per second). */
  restSpeed: number
}

/** REPORT §4.1: stiffness 300, damping 24. Settles in ~0.55 s with ~5 % overshoot: a lively mouth. */
export const MOOD_SPRING: SpringSpec = { stiffness: 300, damping: 24, restDelta: 0.002, restSpeed: 0.05 }
/**
 * The body morph ("animated over ~1 s", REPORT §4.2). 300/24 settles in half a second, which is too
 * snappy for a body changing shape, so this one is near critically damped (2*sqrt(50) = 14.1): ~1.1 s
 * and no overshoot, so the BMI never leaves the keyframe range it is heading for.
 */
export const BODY_SPRING: SpringSpec = { stiffness: 50, damping: 14, restDelta: 0.01, restSpeed: 0.05 }

export class SpringValue {
  value: number
  private target: number
  private readonly spec: SpringSpec
  private gen: KeyframeGenerator<number> | null = null
  private t0 = 0

  constructor(initial: number, spec: SpringSpec) {
    this.value = initial
    this.target = initial
    this.spec = spec
  }

  /** Aim at a new target, keeping the velocity the old spring had at `now`. */
  to(target: number, now: number): void {
    if (target === this.target) return
    this.step(now)
    const velocity = this.gen?.velocity?.(Math.max(0, now - this.t0)) ?? 0
    this.target = target
    this.gen = spring({ keyframes: [this.value, target], velocity, ...this.spec })
    this.t0 = now
  }

  /** Jump (no animation). */
  snap(value: number): void {
    this.value = value
    this.target = value
    this.gen = null
  }

  /** Advance to `now` (ms). Returns true while still moving. */
  step(now: number): boolean {
    if (!this.gen) return false
    const s = this.gen.next(Math.max(0, now - this.t0))
    if (s.done) {
      this.value = this.target
      this.gen = null
      return false
    }
    this.value = s.value
    return true
  }
}

export interface MotionTargets {
  /** Real BMI (health look). */
  bmi: number
  /** BMI the body shape is drawn at. */
  shapeBmi: number
  /** Final mood in [-1, 1]. */
  m: number
}

export interface MotionFrame extends MotionTargets {
  /** 0 = eyes open, 1 = fully closed (a blink in progress). */
  blink: number
  /** Whole-figure vertical offset in body units (negative = up). */
  hopY: number
  /** Extra head drop in body units. */
  nodDy: number
}

export interface ReactionPose {
  hopY: number
  nodDy: number
  /** 0-1: how far to push the mood towards a smile. */
  smileBoost: number
}

const NO_POSE: ReactionPose = { hopY: 0, nodDy: 0, smileBoost: 0 }

export const REACTION_MS: Record<AvatarReaction, number> = { happy: 850, nod: 750 }
export const BLINK_MS = 180

/**
 * Pure pose of a reaction at progress p in [0, 1]. 'happy' = one hop with a smile boost; 'nod' = two quick
 * head dips with a gentle smile. Zero at both ends so the figure always lands where it started.
 */
export function reactionPose(kind: AvatarReaction | null, p: number): ReactionPose {
  if (!kind || p <= 0 || p >= 1) return NO_POSE
  if (kind === 'happy') {
    return { hopY: -100 * Math.sin(Math.PI * p), nodDy: 0, smileBoost: Math.min(1, Math.sin(Math.PI * p) * 1.6) }
  }
  return { hopY: 0, nodDy: 55 * (0.5 - 0.5 * Math.cos(4 * Math.PI * p)), smileBoost: 0.4 * Math.sin(Math.PI * p) }
}

/** Seconds-to-next-blink bounds (REPORT §4.1: every 3-6 s). */
export const BLINK_GAP_MS = { min: 3000, max: 6000 } as const

export interface StepResult {
  frame: MotionFrame
  /** True when another frame is needed (something is still moving). */
  active: boolean
  /** True on the step where a reaction finished. */
  reactionDone: boolean
}

export class MotionEngine {
  private readonly bmi: SpringValue
  private readonly shape: SpringValue
  private readonly mood: SpringValue
  private reaction: { kind: AvatarReaction; start: number } | null = null
  private blinkStart: number | null = null

  constructor(initial: MotionTargets) {
    this.bmi = new SpringValue(initial.bmi, BODY_SPRING)
    this.shape = new SpringValue(initial.shapeBmi, BODY_SPRING)
    this.mood = new SpringValue(initial.m, MOOD_SPRING)
  }

  retarget(t: MotionTargets, now: number): void {
    this.bmi.to(t.bmi, now)
    this.shape.to(t.shapeBmi, now)
    this.mood.to(t.m, now)
  }

  /** Jump to the targets and drop any reaction or blink in flight (reduced motion, animate=false). */
  snap(t: MotionTargets): void {
    this.bmi.snap(t.bmi)
    this.shape.snap(t.shapeBmi)
    this.mood.snap(t.m)
    this.reaction = null
    this.blinkStart = null
  }

  react(kind: AvatarReaction, now: number): void {
    this.reaction = { kind, start: now }
  }

  blink(now: number): void {
    this.blinkStart = now
  }

  step(now: number): StepResult {
    const moving = [this.bmi.step(now), this.shape.step(now), this.mood.step(now)].some(Boolean)

    let pose = NO_POSE
    let reactionDone = false
    if (this.reaction) {
      const p = (now - this.reaction.start) / REACTION_MS[this.reaction.kind]
      if (p >= 1) {
        this.reaction = null
        reactionDone = true
      } else {
        pose = reactionPose(this.reaction.kind, p)
      }
    }

    let blink = 0
    if (this.blinkStart !== null) {
      const p = (now - this.blinkStart) / BLINK_MS
      if (p >= 1) this.blinkStart = null
      else blink = Math.sin(Math.PI * Math.max(0, p))
    }

    const m = clamp(this.mood.value + (1 - this.mood.value) * pose.smileBoost * 0.9, -1, 1)
    return {
      frame: { bmi: this.bmi.value, shapeBmi: this.shape.value, m, blink, hopY: pose.hopY, nodDy: pose.nodDy },
      active: moving || this.reaction !== null || this.blinkStart !== null,
      reactionDone,
    }
  }
}

/** The pose when nothing is moving. */
export const restFrame = (t: MotionTargets): MotionFrame => ({ ...t, blink: 0, hopY: 0, nodDy: 0 })

export function sameFrame(a: MotionFrame, b: MotionFrame): boolean {
  return a.bmi === b.bmi && a.shapeBmi === b.shapeBmi && a.m === b.m && a.blink === b.blink && a.hopY === b.hopY && a.nodDy === b.nodDy
}
