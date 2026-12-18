import { useId, useRef, type ReactNode } from 'react'
import { Slider as SliderPrimitive } from '@base-ui/react/slider'
import { cn } from '@/lib/utils'

export interface BodySliderProps {
  label: string
  /** Words at the two ends, e.g. "Shorter" / "Taller". */
  minLabel: string
  maxLabel: string
  value: number
  min: number
  max: number
  step: number
  /** Step for PageUp/PageDown and Shift+arrows. */
  largeStep?: number
  onChange: (value: number) => void
  /** The slider in words ("a little taller"); announced as aria-valuetext and shown as the heading's value. */
  describe: (value: number) => string
  disabled?: boolean
  /** Shown under the label (a hint, or why it is disabled); read out with the slider. */
  hint?: ReactNode
  /** Id of an element elsewhere that explains this slider (e.g. why it is paused); read out with the hint. */
  describedBy?: string
  /** Called with true when the slider takes focus (a drag focuses the thumb too) and false when it lets go. */
  onActiveChange?: (active: boolean) => void
  className?: string
}

/**
 * A labelled slider built for thumbs: a 28 px thumb inside a 44 px hit area, a thick track, and a tick
 * at the middle ("average"). Wraps Base UI's slider rather than editing src/components/ui/slider.tsx
 * (whose 12 px thumb is too small to grab). Everything is draft state: onChange fires continuously
 * while dragging so the preview follows the finger, and nothing is saved until the sheet's Done.
 * The wrapper stops the sheet's swipe-to-close from stealing a sideways drag.
 *
 * Only the THUMB takes presses: the track and its row are pointer-events-none, so a swipe that starts
 * on a track scrolls the sheet (a full-width touch-none row would have blocked the scroll and, through
 * Base UI's track press, jumped the value to the finger). Pointer events bubble from the thumb to the
 * control as before, so dragging, the 44 px hit area and the keyboard are unchanged.
 */
export function BodySlider({ label, minLabel, maxLabel, value, min, max, step, largeStep, onChange, describe, disabled, hint, describedBy, onActiveChange, className }: BodySliderProps) {
  const labelId = useId()
  const hintId = useId()
  const text = describe(value)
  const mid = ((0 - min) / (max - min)) * 100
  // True from a press until the slider loses focus: a drag must never scroll the sheet under the finger.
  const byPointer = useRef(false)
  return (
    <div
      className={cn('min-w-0', disabled && 'opacity-60', className)}
      onPointerDownCapture={() => {
        byPointer.current = true
      }}
      onFocus={(event) => {
        onActiveChange?.(true)
        // Tabbing (or a screen reader) to the thumb: bring the label, value and hint into view with it, not just the track under the sticky preview.
        if (!byPointer.current) event.currentTarget.scrollIntoView?.({ block: 'nearest' })
      }}
      onBlur={() => {
        byPointer.current = false
        onActiveChange?.(false)
      }}
    >
      <div className="flex items-baseline justify-between gap-3">
        <span id={labelId} className="font-display text-base font-bold">
          {label}
        </span>
        <span aria-hidden="true" className="text-sm font-medium text-muted-foreground">
          {text}
        </span>
      </div>
      {hint ? (
        <div id={hintId} className="mt-0.5 flex flex-col gap-1 text-sm text-muted-foreground">
          {hint}
        </div>
      ) : null}
      <SliderPrimitive.Root
        value={value}
        min={min}
        max={max}
        step={step}
        largeStep={largeStep ?? step * 2}
        disabled={disabled}
        onValueChange={(next) => onChange(Array.isArray(next) ? (next[0] ?? value) : next)}
        // A sideways drag is the slider's, not the drawer's.
        data-base-ui-swipe-ignore=""
        className="mt-1"
      >
        {/* Centre-aligned thumb (no layout measuring, so it never flashes hidden); the side margin is half the thumb, so it stays inside the row at both ends. */}
        <SliderPrimitive.Control className="pointer-events-none relative mx-3.5 flex h-11 items-center select-none data-disabled:cursor-not-allowed">
          <SliderPrimitive.Track className="relative h-3 w-full rounded-full bg-muted ring-1 ring-foreground/10 select-none">
            {/* The "average" tick, drawn behind the thumb. */}
            <span aria-hidden="true" className="absolute top-1/2 h-5 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground/35" style={{ left: `${mid}%` }} />
            <SliderPrimitive.Indicator className="rounded-full bg-brand/45" />
          </SliderPrimitive.Track>
          <SliderPrimitive.Thumb
            aria-labelledby={labelId}
            aria-describedby={[hint ? hintId : null, describedBy ?? null].filter(Boolean).join(' ') || undefined}
            getAriaValueText={(_formatted, v) => describe(v)}
            className="pointer-events-auto relative block size-7 shrink-0 touch-none rounded-full border-2 border-brand-ink bg-white shadow-md outline-none select-none after:absolute after:-inset-2 focus-within:ring-4 focus-within:ring-ring/50 data-dragging:scale-110 data-dragging:ring-4 data-dragging:ring-ring/40 motion-safe:transition-transform"
          />
        </SliderPrimitive.Control>
      </SliderPrimitive.Root>
      <div aria-hidden="true" className="flex justify-between text-sm text-muted-foreground">
        <span>{minLabel}</span>
        <span>{maxLabel}</span>
      </div>
    </div>
  )
}

/** "a little taller", "much broader": a signed [-1, 1] proportion in words, for the two ends `lo` and `hi`. */
export function describeProportion(value: number, lo: string, hi: string, neutral = 'average'): string {
  const size = Math.abs(value)
  if (size < 0.125) return neutral
  const word = value < 0 ? lo : hi
  return size < 0.4 ? `a little ${word}` : size < 0.75 ? word : `much ${word}`
}

/** The build nudge in words. Positive = the avatar is drawn fuller than the BMI alone would draw it. */
export function describeBuild(value: number): string {
  if (value === 0) return 'as your weight suggests'
  const size = Math.abs(value)
  const how = size <= 1.5 ? 'a little' : size <= 3.5 ? 'noticeably' : 'much'
  return `${how} ${value < 0 ? 'slimmer' : 'fuller'}`
}
