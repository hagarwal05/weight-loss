/**
 * React glue for the motion model in ./motion.ts. Everything is gated by `enabled` (the animate prop AND
 * not prefers-reduced-motion): when it is false the returned values ARE the targets, instantly, and no
 * timer, frame loop or spring exists.
 *
 *  - ONE requestAnimationFrame loop drives the springs (BMI, shape BMI, mood), the blink and the reaction,
 *    and it stops the moment nothing is moving, so an idle avatar costs zero JS per frame.
 *  - One state object per frame (not one per value), so a frame is one React render.
 *  - Blink every 3-6 s (random), by overriding the head's eye openness.
 *  - Idle breathing is pure CSS on <g> (see Figure.tsx), switched on by `breathing`.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { eyeOpennessFor } from './head/BeanHead'
import { BLINK_GAP_MS, MotionEngine, restFrame, sameFrame, type AvatarReaction, type MotionFrame } from './motion'

export type { AvatarReaction } from './motion'

export interface AvatarMotionInput {
  /** Real (trend) BMI. */
  bmi: number
  /** BMI the body shape is drawn at (after bodyChanges). */
  shapeBmi: number
  /** Final mood in [-1, 1]. */
  m: number
  enabled: boolean
  reaction: AvatarReaction | null
  onReactionDone?: () => void
}

export interface AvatarMotion {
  bmi: number
  shapeBmi: number
  m: number
  /** Eye openness override while blinking; undefined = the head's mood-derived openness. */
  eyeOpenness: number | undefined
  hopY: number
  nodDy: number
  breathing: boolean
}

export function useAvatarMotion(i: AvatarMotionInput): AvatarMotion {
  const { bmi, shapeBmi, m, enabled, reaction } = i
  const [frame, setFrame] = useState<MotionFrame>(() => restFrame({ bmi, shapeBmi, m }))
  const engine = useRef<MotionEngine | null>(null)
  const raf = useRef(0)
  const lastFrame = useRef(frame)
  const onDone = useRef(i.onReactionDone)
  useEffect(() => {
    onDone.current = i.onReactionDone
  })

  /** Start the frame loop if it is not running. It stops itself as soon as nothing is moving. */
  const start = useCallback(() => {
    if (raf.current || !engine.current) return
    const tick = (now: number) => {
      raf.current = 0
      const eng = engine.current
      if (!eng) return
      const r = eng.step(now)
      if (!sameFrame(r.frame, lastFrame.current)) {
        lastFrame.current = r.frame
        setFrame(r.frame)
      }
      if (r.reactionDone) onDone.current?.()
      if (r.active) raf.current = requestAnimationFrame(tick)
    }
    raf.current = requestAnimationFrame(tick)
  }, [])

  // Targets. When motion is off (or turns off) drop the engine; the render below returns the targets.
  useEffect(() => {
    if (!enabled) {
      cancelAnimationFrame(raf.current)
      raf.current = 0
      engine.current = null
      lastFrame.current = restFrame({ bmi, shapeBmi, m })
      return
    }
    const from = lastFrame.current
    engine.current ??= new MotionEngine({ bmi: from.bmi, shapeBmi: from.shapeBmi, m: from.m })
    engine.current.retarget({ bmi, shapeBmi, m }, performance.now())
    start()
  }, [bmi, shapeBmi, m, enabled, start])

  // Reactions: play when the prop turns non-null; with motion off, finish at once.
  useEffect(() => {
    if (!reaction) return
    if (!enabled || !engine.current) {
      onDone.current?.()
      return
    }
    engine.current.react(reaction, performance.now())
    start()
  }, [reaction, enabled, start])

  // Blink every 3-6 s while enabled and the tab is visible.
  useEffect(() => {
    if (!enabled) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const schedule = () => {
      timer = setTimeout(() => {
        if (typeof document === 'undefined' || document.visibilityState !== 'hidden') {
          engine.current?.blink(performance.now())
          start()
        }
        schedule()
      }, BLINK_GAP_MS.min + Math.random() * (BLINK_GAP_MS.max - BLINK_GAP_MS.min))
    }
    schedule()
    return () => clearTimeout(timer)
  }, [enabled, start])

  useEffect(
    () => () => {
      cancelAnimationFrame(raf.current)
      raf.current = 0
    },
    [],
  )

  // Disabled: the targets themselves, this very render (no one-frame lag behind a prop change).
  const f = enabled ? frame : restFrame({ bmi, shapeBmi, m })
  return {
    bmi: f.bmi,
    shapeBmi: f.shapeBmi,
    m: f.m,
    eyeOpenness: f.blink > 0.001 ? Math.max(0.05, eyeOpennessFor(f.m) * (1 - 0.95 * f.blink)) : undefined,
    hopY: f.hopY,
    nodDy: f.nodDy,
    breathing: enabled,
  }
}
