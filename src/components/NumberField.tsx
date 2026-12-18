import { useEffect, useId, useRef, type ChangeEvent, type FocusEvent } from 'react'
import { Minus, Plus } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface NumberFieldProps {
  /** The text in the box. Always uses '.' as the decimal mark, whatever the user typed. */
  value: string
  onChange(value: string): void
  unit?: string
  /** Always visible: the accessible name and the caption above the field. */
  label: string
  /** Stepper size, default 0.1. */
  step?: number
  /** Where the steppers start when the field is empty (default: min, else 0). */
  seed?: number
  min?: number
  max?: number
  autoFocus?: boolean
  id?: string
  /** Shown under the field (validation or a hint); announced with the field. */
  hint?: string
  invalid?: boolean
  className?: string
}

/** '81,4' and '81.4' both mean 81.4; anything unreadable is null. A bare '.' is not a number. */
export function parseDecimal(text: string): number | null {
  const normalised = text.trim().replace(',', '.')
  if (normalised === '' || !/^\d*\.?\d*$/.test(normalised) || normalised === '.') return null
  const n = Number(normalised)
  return Number.isFinite(n) ? n : null
}

/** Keep digits and the first decimal mark; a comma becomes a dot. Never throws away a valid number. */
export function sanitizeDecimal(raw: string): string {
  let out = ''
  let seenMark = false
  for (const ch of raw) {
    if (ch >= '0' && ch <= '9') out += ch
    else if ((ch === '.' || ch === ',') && !seenMark) {
      out += '.'
      seenMark = true
    }
  }
  return out.slice(0, 8)
}

const decimalsOf = (step: number): number => {
  const text = String(step)
  const dot = text.indexOf('.')
  return dot < 0 ? 0 : text.length - dot - 1
}

/**
 * Big decimal input for weights and similar (REPORT §8.4): inputmode="decimal" so iOS shows the
 * number pad, comma decimals accepted, a unit suffix, and 48 px +/- steppers for thumbs. Tapping a
 * prefilled value selects it, so typing replaces the trend in one go.
 */
export function NumberField({ value, onChange, unit, label, step = 0.1, seed, min, max, autoFocus, id, hint, invalid, className }: NumberFieldProps) {
  const auto = useId()
  const inputId = id ?? auto
  const hintId = `${inputId}-hint`
  const current = parseDecimal(value)
  const inputRef = useRef<HTMLInputElement>(null)
  // True from the first keystroke or stepper tap until blur: a prefill that arrives later must not be selected over the user's own typing.
  const edited = useRef(false)

  // A prefill can land after the field already has focus (the trend loads a beat after the form mounts).
  // The focus handler saw an empty box then, so select it here, or the user's reading would be typed after it.
  useEffect(() => {
    const el = inputRef.current
    if (el && !edited.current && value !== '' && document.activeElement === el) el.select()
  }, [value])

  const nudge = (direction: 1 | -1) => {
    edited.current = true
    const base = current ?? seed ?? min ?? 0
    const places = decimalsOf(step)
    let next = Number((base + direction * step).toFixed(places))
    if (min !== undefined) next = Math.max(min, next)
    if (max !== undefined) next = Math.min(max, next)
    onChange(next.toFixed(places))
  }

  const onInput = (event: ChangeEvent<HTMLInputElement>) => {
    edited.current = true
    onChange(sanitizeDecimal(event.target.value))
  }

  const selectUnlessEdited = (event: FocusEvent<HTMLInputElement>) => {
    const el = event.currentTarget
    const atFocus = el.value
    // Deferred: iOS Safari places the caret after focus fires, which would undo a synchronous select().
    window.setTimeout(() => {
      if (el.isConnected && document.activeElement === el && el.value === atFocus) el.select()
    }, 0)
  }

  const canDown = current === null || min === undefined || current > min
  const canUp = current === null || max === undefined || current < max

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={inputId} className="text-base font-medium">
        {label}
      </label>
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label={`Decrease ${label}`}
          onClick={() => nudge(-1)}
          disabled={!canDown}
          className="flex size-[48px] shrink-0 items-center justify-center rounded-full border bg-card text-foreground transition-colors outline-none select-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/60 active:bg-muted disabled:opacity-40"
        >
          <Minus aria-hidden="true" className="size-5" />
        </button>
        <div
          className={cn(
            // px, not rem: the box keeps its size at 200% text (like the steppers beside it), so the
            // number never ends up squeezed between a huge unit and a huge box.
            'relative flex min-h-[64px] min-w-0 flex-1 items-center rounded-2xl border bg-card focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50',
            invalid && 'border-destructive',
          )}
        >
          <input
            id={inputId}
            ref={inputRef}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            autoCorrect="off"
            enterKeyHint="done"
            // Over 16px always (iOS zooms the page into smaller inputs); capped by viewport width so
            // large text can't outgrow the box. Equal side padding keeps the number centred; the unit
            // floats over the right padding.
            className="metric min-h-[64px] w-full min-w-0 bg-transparent px-[44px] text-center font-display leading-tight font-extrabold outline-none [font-size:min(2.5rem,10.5vw)] placeholder:text-muted-foreground/60"
            value={value}
            onChange={onInput}
            onFocus={selectUnlessEdited}
            onBlur={() => {
              edited.current = false
            }}
            autoFocus={autoFocus}
            aria-invalid={invalid || undefined}
            aria-describedby={hint ? hintId : undefined}
            placeholder="0"
          />
          {unit ? (
            <span aria-hidden="true" className="pointer-events-none absolute top-1/2 right-3.5 mt-[4px] -translate-y-1/2 text-[18px] font-semibold text-muted-foreground">
              {unit}
            </span>
          ) : null}
        </div>
        <button
          type="button"
          aria-label={`Increase ${label}`}
          onClick={() => nudge(1)}
          disabled={!canUp}
          className="flex size-[48px] shrink-0 items-center justify-center rounded-full border bg-card text-foreground transition-colors outline-none select-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/60 active:bg-muted disabled:opacity-40"
        >
          <Plus aria-hidden="true" className="size-5" />
        </button>
      </div>
      {hint ? (
        // An error is an alert so a screen reader hears it when Save is refused (focus stays on Save). The key
        // remounts the node when a plain hint turns into an error: a role added to a live node isn't announced.
        <p key={invalid ? 'error' : 'hint'} id={hintId} role={invalid ? 'alert' : undefined} className={cn('text-sm', invalid ? 'text-foreground' : 'text-muted-foreground')}>
          {hint}
        </p>
      ) : null}
    </div>
  )
}
