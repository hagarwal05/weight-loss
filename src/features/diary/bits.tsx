import { useEffect, useId, useMemo, useState, type ComponentProps, type ReactNode } from 'react'
import { Sparkles, TriangleAlert } from 'lucide-react'
import { retryOpenDb, useDbStatus } from '@/db'
import type { Meal, MealItem } from '@/db/types'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { useKeyboardInset } from '@/features/weight/useKeyboardInset'
import { fmtInt } from './dayLabel'
import { kcalRange } from './nutrition'

/** "Estimate" is a word plus an icon, never colour alone (REPORT §8.7). */
export function EstimateBadge({ className }: { className?: string }) {
  return (
    <Badge variant="outline" className={cn('h-auto min-h-5 gap-1 border-brand-ink/40 px-2 py-0.5 text-xs text-brand-ink', className)}>
      <Sparkles aria-hidden="true" />
      Estimate
    </Badge>
  )
}

/** kcal with, for AI items, the low-high range underneath. Never red, never "over"/"under" wording. */
export function KcalCell({ item, align = 'right' }: { item: MealItem; align?: 'left' | 'right' }) {
  const range = kcalRange(item)
  return (
    <span className={cn('flex shrink-0 flex-col', align === 'right' ? 'items-end text-right' : 'items-start text-left')}>
      <span className="metric text-base font-semibold">
        {fmtInt(item.kcal)}
        <span className="ml-1 text-sm font-normal text-muted-foreground">kcal</span>
      </span>
      {range ? (
        <span className="metric text-sm text-muted-foreground">
          <span aria-hidden="true">
            {fmtInt(range.low)}–{fmtInt(range.high)}
          </span>
          <span className="sr-only">
            estimated range {fmtInt(range.low)} to {fmtInt(range.high)} calories
          </span>
        </span>
      ) : null}
    </span>
  )
}

/** Blob -> object URL with cleanup. jsdom (no createObjectURL) and a missing blob both give null. */
export function useObjectUrl(blob: Blob | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!blob || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
      setUrl(null)
      return
    }
    const made = URL.createObjectURL(blob)
    setUrl(made)
    return () => {
      URL.revokeObjectURL(made)
    }
  }, [blob])
  return url
}

/** The meal's photo thumbnail (AI meals only). Keyed by id + updatedAt so a live refresh doesn't re-create the URL. */
export function MealThumb({ meal, className }: { meal: Meal; className?: string }) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const blob = useMemo(() => meal.thumb ?? null, [meal.id, meal.updatedAt])
  const url = useObjectUrl(blob)
  if (!url) return null
  return <img src={url} alt="" className={cn('size-12 shrink-0 rounded-xl border bg-muted object-cover', className)} />
}

export interface PillOption<T extends string> {
  value: T
  label: string
}

/**
 * Single-choice pills as a labelled group of toggle buttons (aria-pressed), 44 px tall. The chosen
 * pill is bold and ringed as well as filled, so the choice never rests on colour.
 */
export function Pills<T extends string>({
  value,
  onChange,
  options,
  label,
  className,
  wrap = true,
}: {
  value: T
  onChange(value: T): void
  options: readonly PillOption<T>[]
  label: string
  className?: string
  wrap?: boolean
}) {
  return (
    <div role="group" aria-label={label} className={cn('flex gap-2', wrap ? 'flex-wrap' : 'overflow-x-auto [scrollbar-width:none]', className)}>
      {options.map((option) => {
        const on = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(option.value)}
            className={cn(
              'min-h-11 shrink-0 rounded-full border px-4 text-base transition-colors outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/60',
              on ? 'border-foreground/50 bg-brand-soft font-bold text-brand-ink ring-1 ring-foreground/15' : 'border-border bg-card font-medium text-foreground hover:bg-muted',
            )}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

/** Label above, 48 px input, hint/error below; the error replaces the hint and is announced. Plain ink, never alarm red. */
export function LabeledInput({
  label,
  hint,
  error,
  className,
  ...props
}: Omit<ComponentProps<typeof Input>, 'id'> & { label: string; hint?: ReactNode; error?: string | null }) {
  const id = useId()
  const noteId = `${id}-note`
  const note = error ?? hint
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-base font-medium">
        {label}
      </label>
      <Input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={note ? noteId : undefined}
        className="h-12 rounded-xl px-3.5 text-base md:text-base"
        {...props}
      />
      {note ? (
        <p id={noteId} role={error ? 'alert' : undefined} className={cn('text-sm', error ? 'font-medium text-foreground' : 'text-muted-foreground')}>
          {note}
        </p>
      ) : null}
    </div>
  )
}

/** Friendly storage-error banner with a retry, shown when the db can't open or a live query failed. */
export function DbErrorNotice({ className }: { className?: string }) {
  const status = useDbStatus()
  if (status.status !== 'error' || !status.error) return null
  return (
    <div role="alert" className={cn('flex flex-col gap-2 rounded-xl border bg-card p-4', className)}>
      <p className="flex items-start gap-2 font-medium">
        <TriangleAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
        {status.error.message}
      </p>
      <Button variant="outline" onClick={() => void retryOpenDb().catch(() => undefined)} className="self-start">
        Try again
      </Button>
    </div>
  )
}

/** Quiet loading placeholder: static under reduced motion. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn('animate-pulse rounded-xl bg-muted motion-reduce:animate-none', className)} />
}

/**
 * Protein / carbs / fat tiles. auto-fit columns: three across at normal text, stacking one per row
 * at 200% text instead of clipping the label (rem min width grows with the text size).
 */
export function MacroTiles({ protein, carbs, fat, className }: { protein: number; carbs: number; fat: number; className?: string }) {
  const tiles = [
    ['Protein', protein],
    ['Carbs', carbs],
    ['Fat', fat],
  ] as const
  return (
    <dl className={cn('grid grid-cols-[repeat(auto-fit,minmax(min(100%,5.5rem),1fr))] gap-2 text-center', className)}>
      {tiles.map(([label, grams]) => (
        <div key={label} className="rounded-[14px] bg-muted px-2 py-2">
          <dt className="text-sm text-muted-foreground">{label}</dt>
          <dd className="metric text-base font-semibold whitespace-nowrap">{fmtInt(grams)} g</dd>
        </div>
      ))}
    </dl>
  )
}

/**
 * Sticky-footer content that rides above the iOS on-screen keyboard. Safari doesn't resize the
 * layout viewport for the keyboard, so a bottom button would sit behind it while a field has focus;
 * the inset is 0 whenever no text field is focused (same approach as the weigh-in sheet).
 */
export function KeyboardLift({ children, className }: { children: ReactNode; className?: string }) {
  const inset = useKeyboardInset()
  return (
    <div className={className} style={inset > 0 ? { marginBottom: inset } : undefined}>
      {children}
    </div>
  )
}
