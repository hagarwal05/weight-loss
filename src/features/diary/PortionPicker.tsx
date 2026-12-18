import { useState } from 'react'
import type { Portion } from '@/db/types'
import { NumberField, parseDecimal } from '@/components/NumberField'
import { MAX_GRAMS, clampGrams, portionCount, stepFor } from './nutrition'

/** Slider range chosen once per opening (a max that moved under the thumb while dragging would feel broken). */
export const sliderMaxFor = (grams: number): number => Math.min(MAX_GRAMS, Math.max(300, Math.ceil((grams * 2) / 50) * 50))

const fmtGrams = (g: number): string => String(Math.round(g * 10) / 10)

const sameGrams = (a: number, b: number): boolean => Math.abs(a - b) < 0.05

/**
 * "How much?": unit pills (the food's own portions plus 100 g), a grams field with +/- steppers and
 * a slider. Uncontrolled after the first render: the parent gets every change through onChange and
 * remounts (key) to restart. The stepper moves by the last tapped portion while the amount is a
 * whole multiple of it ("1 slice" -> 2 slices), else by 5/10/25 g depending on the size.
 */
export function PortionPicker({
  initialGrams,
  portions = [],
  onChange,
  idPrefix = 'portion',
}: {
  initialGrams: number
  portions?: readonly Portion[]
  onChange(grams: number): void
  idPrefix?: string
}) {
  const [text, setText] = useState(fmtGrams(initialGrams))
  const [tapped, setTapped] = useState<Portion | null>(() => portions.find((p) => sameGrams(p.grams, initialGrams)) ?? null)
  const [max] = useState(() => sliderMaxFor(initialGrams))

  const grams = clampGrams(parseDecimal(text) ?? 0)
  const multiple = tapped && grams > 0 && sameGrams(grams / tapped.grams, Math.round(grams / tapped.grams)) ? tapped : null
  const step = multiple ? multiple.grams : stepFor(grams)

  const set = (value: number, from?: Portion | null) => {
    const next = clampGrams(value)
    setText(fmtGrams(next))
    if (from !== undefined) setTapped(from)
    onChange(next)
  }

  const presets: Portion[] = [...portions, { label: '100 g', grams: 100 }]

  return (
    <div className="flex flex-col gap-3">
      {/* A lone "100 g" pill adds nothing, so presets show only when the food has its own portions. */}
      {portions.length > 0 ? (
      <div role="group" aria-label="Quick amounts" className="flex flex-wrap gap-2">
        {presets.map((preset) => {
          const on = sameGrams(grams, preset.grams)
          return (
            <button
              key={`${preset.label}-${preset.grams}`}
              type="button"
              aria-pressed={on}
              onClick={() => set(preset.grams, preset.label === '100 g' ? null : preset)}
              className={
                'min-h-11 rounded-full border px-3.5 text-base transition-colors outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/60 ' +
                (on ? 'border-foreground/50 bg-brand-soft font-bold text-brand-ink ring-1 ring-foreground/15' : 'border-border bg-card font-medium hover:bg-muted')
              }
            >
              {preset.label}
              {preset.label === '100 g' ? '' : <span className="metric text-muted-foreground"> · {fmtGrams(preset.grams)} g</span>}
            </button>
          )
        })}
      </div>
      ) : null}

      <NumberField
        id={`${idPrefix}-grams`}
        label="Amount"
        unit="g"
        value={text}
        step={step}
        min={0}
        max={MAX_GRAMS}
        onChange={(value) => {
          setText(value)
          onChange(clampGrams(parseDecimal(value) ?? 0))
        }}
        hint={multiple ? (portionCount(grams, multiple) ?? undefined) : undefined}
      />

      <input
        type="range"
        aria-label="Amount slider"
        aria-valuetext={`${fmtGrams(grams)} grams`}
        min={0}
        max={max}
        step={5}
        value={Math.min(grams, max)}
        onChange={(event) => set(Number(event.target.value), null)}
        className="h-11 w-full cursor-pointer accent-primary"
      />
    </div>
  )
}
