import { useId, type ComponentProps, type KeyboardEvent, type ReactNode } from 'react'
import { CalendarDays, ChevronDown } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'

export interface FieldControlProps {
  id: string
  'aria-describedby'?: string
  'aria-invalid'?: true
}

/**
 * Label above, control, then a hint or an error underneath. Labels are always visible (REPORT §8.7);
 * an error replaces the hint, is announced politely, and is plain ink (never alarm red text).
 */
export function Field({
  label,
  hint,
  error,
  children,
  className,
}: {
  label: string
  hint?: ReactNode
  error?: string | null
  children: (control: FieldControlProps) => ReactNode
  className?: string
}) {
  const id = useId()
  const noteId = `${id}-note`
  const note = error ?? hint
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-base font-medium">
        {label}
      </label>
      {children({ id, 'aria-describedby': note ? noteId : undefined, 'aria-invalid': error ? true : undefined })}
      {note ? (
        <p id={noteId} role={error ? 'alert' : undefined} className={cn('text-sm', error ? 'font-medium text-foreground' : 'text-muted-foreground')}>
          {note}
        </p>
      ) : null}
    </div>
  )
}

/** shadcn Input at phone size: 48 px tall, 16 px text (iOS zooms the page into smaller fields). */
export function TextInput({ className, ...props }: ComponentProps<typeof Input>) {
  return <Input className={cn('h-12 rounded-xl px-3.5 text-base md:text-base', className)} {...props} />
}

/** Native <select>: on iPhone it opens the system wheel picker, which beats a custom popup for short lists. */
export function NativeSelect({ className, children, ...props }: ComponentProps<'select'>) {
  return (
    <div className="relative">
      <select
        className={cn(
          'h-12 w-full appearance-none rounded-xl border border-input bg-transparent pr-10 pl-3.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30',
          className,
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown aria-hidden="true" className="pointer-events-none absolute top-1/2 right-3 size-5 -translate-y-1/2 text-muted-foreground" />
    </div>
  )
}

export interface ChoiceOption<T extends string | number> {
  value: T
  label: string
  detail?: string
}

/** Vertical single-choice list with a description per row (activity level). Arrow keys move and select. */
export function ChoiceList<T extends string | number>({
  value,
  onChange,
  options,
  ...aria
}: {
  value: T
  onChange(value: T): void
  options: readonly ChoiceOption<T>[]
  'aria-label'?: string
  'aria-labelledby'?: string
}) {
  const groupId = useId()
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return
    event.preventDefault()
    const index = options.findIndex((option) => option.value === value)
    const step = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : -1
    const next = options[(index + step + options.length) % options.length]
    if (!next) return
    onChange(next.value)
    requestAnimationFrame(() => document.getElementById(`${groupId}-${String(next.value)}`)?.focus())
  }
  return (
    <div role="radiogroup" onKeyDown={onKeyDown} className="flex flex-col gap-2" {...aria}>
      {options.map((option) => {
        const selected = option.value === value
        return (
          <button
            key={String(option.value)}
            id={`${groupId}-${String(option.value)}`}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(option.value)}
            className={cn(
              'flex min-h-14 w-full flex-col items-start justify-center rounded-xl border px-3.5 py-2 text-left outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/60',
              selected ? 'border-brand-ink bg-brand-soft ring-1 ring-brand-ink' : 'bg-card hover:bg-muted',
            )}
          >
            <span className={cn('text-base', selected ? 'font-bold' : 'font-semibold')}>{option.label}</span>
            {option.detail ? <span className="text-sm text-muted-foreground">{option.detail}</span> : null}
          </button>
        )
      })}
    </div>
  )
}

/** Label + description on the left, a switch on the right; the whole row is one 48 px target. */
export function SwitchRow({
  label,
  description,
  checked,
  onChange,
  disabled,
}: {
  label: string
  description?: ReactNode
  checked: boolean
  onChange(checked: boolean): void
  disabled?: boolean
}) {
  const id = useId()
  return (
    <div className="flex min-h-12 items-center justify-between gap-4 py-1">
      <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
        <span className="block text-base font-medium">{label}</span>
        {description ? <span className="block text-sm text-muted-foreground">{description}</span> : null}
      </label>
      {/* The base switch is 32 px wide; scaled up (and its hit area widened) for thumbs. */}
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} className="mr-1 origin-right scale-[1.35]" />
    </div>
  )
}

/**
 * A date that always shows what it holds. A bare <input type="date"> paints today's date when empty on
 * some WebKit builds, which reads as "a date is set"; here the visible chip says "Open" and the real
 * input sits invisibly on top, so a tap still opens the system picker.
 */
export function DateField({
  id,
  value,
  onChange,
  min,
  max,
  emptyLabel,
  format,
  ...aria
}: {
  id: string
  value: string
  onChange(value: string): void
  min?: string
  max?: string
  emptyLabel: string
  format(value: string): string
  'aria-describedby'?: string
  'aria-invalid'?: true
}) {
  return (
    <div className="relative inline-flex max-w-full rounded-xl focus-within:ring-3 focus-within:ring-ring/50">
      <span aria-hidden="true" className="flex min-h-12 min-w-0 items-center gap-2.5 rounded-xl border border-input bg-card px-3.5 text-base">
        <CalendarDays className="size-5 shrink-0 text-muted-foreground" />
        <span className={cn('min-w-0', value === '' && 'text-muted-foreground')}>{value === '' ? emptyLabel : format(value)}</span>
      </span>
      <input
        id={id}
        type="date"
        value={value}
        min={min}
        max={max}
        onChange={(event) => onChange(event.target.value)}
        className="absolute inset-0 size-full cursor-pointer opacity-0"
        {...aria}
      />
    </div>
  )
}
