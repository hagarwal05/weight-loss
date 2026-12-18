import { useId, type KeyboardEvent, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

export interface SegmentedOption<T extends string> {
  value: T
  label: ReactNode
  /** Plain-text name for assistive tech when `label` is an icon or abbreviation. */
  ariaLabel?: string
}

interface SegmentedProps<T extends string> {
  value: T
  onChange(value: T): void
  options: readonly SegmentedOption<T>[]
  /** Names the group for assistive tech; a visible caption should also exist nearby. */
  'aria-label'?: string
  'aria-labelledby'?: string
  className?: string
  /**
   * 'text' (default): equal columns, long labels wrap inside their pill.
   * 'row': every label stays on one line and a pill that does not fit drops to its own row.
   */
  wrap?: 'text' | 'row'
}

/**
 * Single-choice pill group: a radiogroup with real radio semantics (arrow keys move and select).
 * The selected pill is raised, outlined and bold, so the choice never depends on colour alone.
 * Every pill is at least 44 x 44 px (REPORT §8.7), including a short one beside other controls.
 */
export function Segmented<T extends string>({ value, onChange, options, className, wrap = 'text', ...aria }: SegmentedProps<T>) {
  const groupId = useId()

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const keys = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp']
    if (!keys.includes(event.key)) return
    event.preventDefault()
    const index = options.findIndex((option) => option.value === value)
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1
    const next = options[(index + step + options.length) % options.length]
    if (!next) return
    onChange(next.value)
    // Move focus with the selection (roving tabindex), once React has re-rendered the new radio.
    requestAnimationFrame(() => document.getElementById(`${groupId}-${next.value}`)?.focus())
  }

  return (
    <div
      role="radiogroup"
      onKeyDown={onKeyDown}
      className={cn('inline-flex max-w-full flex-wrap gap-1 rounded-3xl bg-muted p-1', className)}
      {...aria}
    >
      {options.map((option) => {
        const selected = option.value === value
        return (
          <button
            key={option.value}
            id={`${groupId}-${option.value}`}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={option.ariaLabel}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(option.value)}
            className={cn(
              'min-h-11 min-w-11 rounded-full px-3 text-center text-base transition-colors outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/60',
              wrap === 'row' ? 'flex-auto whitespace-nowrap' : 'flex-1',
              selected ? 'bg-card font-bold text-foreground shadow-sm ring-1 ring-foreground/15' : 'font-medium text-muted-foreground hover:text-foreground',
            )}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}
