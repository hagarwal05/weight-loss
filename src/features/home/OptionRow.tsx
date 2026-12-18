import { useEffect, useId, useRef } from 'react'
import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface Option {
  id: string
  label: string
  /** CSS background for a colour swatch (swatch rows only). */
  swatch?: string
}

export interface OptionRowProps {
  label: string
  /** The selected option's name, shown beside the heading (swatches carry no visible text). */
  value: string
  options: readonly Option[]
  selected: string
  onSelect: (id: string) => void
  swatches?: boolean
  /** False while the stored look is still loading: the selected option isn't known yet, so don't centre. */
  ready?: boolean
}

/**
 * One editor category: a heading plus a horizontally scrolling row of toggle buttons (aria-pressed,
 * so the selection is a state, not just a colour: a ring AND a check mark). Swatch buttons carry an
 * accessible name of "<option> <category>"; chips show their text. The selected one starts centred once the stored look has loaded.
 */
export function OptionRow({ label, value, options, selected, onSelect, swatches, ready = true }: OptionRowProps) {
  const headingId = useId()
  const row = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!ready) return
    const container = row.current
    const active = container?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (container && active) container.scrollLeft = Math.max(0, active.offsetLeft - (container.clientWidth - active.offsetWidth) / 2)
    // Once, when the stored look arrives (not on every tap: scrolling under the finger would fight it).
  }, [ready])

  return (
    <section aria-labelledby={headingId} className="min-w-0">
      <h3 id={headingId} className="mb-1.5 flex items-baseline gap-2 font-display text-base font-bold">
        {label}
        <span className="text-sm font-medium text-muted-foreground">{value}</span>
      </h3>
      <div ref={row} className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {options.map((option) => {
          const on = option.id === selected
          return swatches ? (
            <button
              key={option.id}
              type="button"
              aria-pressed={on}
              aria-label={`${option.label} ${label.toLowerCase()}`}
              title={option.label}
              onClick={() => onSelect(option.id)}
              className={cn(
                'relative flex size-11 shrink-0 items-center justify-center rounded-full border-2 outline-none focus-visible:ring-3 focus-visible:ring-ring/60 active:scale-95',
                on ? 'border-foreground ring-2 ring-foreground/25' : 'border-foreground/15',
              )}
              style={{ background: option.swatch }}
            >
              {on ? (
                <span aria-hidden="true" className="flex size-5 items-center justify-center rounded-full bg-foreground text-background">
                  <Check className="size-3.5" strokeWidth={3} />
                </span>
              ) : null}
            </button>
          ) : (
            <button
              key={option.id}
              type="button"
              aria-pressed={on}
              onClick={() => onSelect(option.id)}
              className={cn(
                'flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-4 text-sm font-semibold whitespace-nowrap outline-none focus-visible:ring-3 focus-visible:ring-ring/60 active:scale-95',
                on ? 'border-foreground bg-foreground text-background' : 'bg-card',
              )}
            >
              {on ? <Check aria-hidden="true" className="size-4" strokeWidth={3} /> : null}
              {option.label}
            </button>
          )
        })}
      </div>
    </section>
  )
}
