import { useLayoutEffect, useRef } from 'react'
import { Coffee, Cookie, NotebookPen, Sandwich, Search, UtensilsCrossed, type LucideIcon } from 'lucide-react'
import { EmptyState } from '@/components/EmptyState'
import { MilestoneBadge } from '@/components/MilestoneBadge'
import { PageHeader } from '@/components/PageHeader'
import { EmptyRing } from '@/components/placeholders'
import { isSameDay, lastNDays } from '@/lib/dates'
import { useNow } from '@/lib/useNow'
import { cn } from '@/lib/utils'
import { announcePlaceholder, getLogAction } from '../logActions'

const MEALS: readonly { name: string; icon: LucideIcon }[] = [
  { name: 'Breakfast', icon: Coffee },
  { name: 'Lunch', icon: Sandwich },
  { name: 'Dinner', icon: UtensilsCrossed },
  { name: 'Snacks', icon: Cookie },
]

const SHORTCUTS = ['Recent', 'Favorites', 'My foods', 'Saved meals'] as const

const SEARCH_ACTION = getLogAction('search')

/** Log (REPORT §8.1): 7-day scroll-snap date strip, compact ring, meal sections. Empty until M4. */
export function LogScreen() {
  const today = useNow()
  const days = lastNDays(today, 7)
  const stripRef = useRef<HTMLOListElement>(null)

  // Today is the last day: keep it in view when the strip is wider than the screen (large text),
  // including after a text-size change, until the user scrolls the strip themselves.
  useLayoutEffect(() => {
    const strip = stripRef.current
    if (!strip) return
    let userScrolled = false
    const toToday = () => {
      if (!userScrolled) strip.scrollLeft = strip.scrollWidth
    }
    const onUser = () => {
      userScrolled = true
    }
    toToday()
    strip.addEventListener('pointerdown', onUser, { passive: true })
    strip.addEventListener('wheel', onUser, { passive: true })
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(toToday) : null
    observer?.observe(strip)
    for (const child of strip.children) observer?.observe(child)
    return () => {
      observer?.disconnect()
      strip.removeEventListener('pointerdown', onUser)
      strip.removeEventListener('wheel', onUser)
    }
  }, [today])

  return (
    <div>
      <PageHeader
        title="Log"
        subtitle="Today"
        aside={<EmptyRing size={52} stroke={6} label="Today’s calories: nothing logged yet" />}
      />

      {/* A plain group, not a landmark (<nav>/<section>): the days become tappable in M4. */}
      <div role="group" aria-label="Last 7 days">
        <ol
          ref={stripRef}
          // `relative` keeps the absolutely positioned sr-only labels inside the scroller.
          className="relative flex snap-x snap-mandatory scroll-px-4 gap-1 overflow-x-auto overscroll-x-contain px-4 [scrollbar-width:none]"
        >
          {days.map((day) => {
            const isToday = isSameDay(day, today)
            return (
              <li key={day.toISOString()} className="min-w-11 flex-1 shrink-0 snap-end">
                <span
                  aria-current={isToday ? 'date' : undefined}
                  className={cn(
                    'flex min-h-16 flex-col items-center justify-center gap-0.5 rounded-2xl border px-1.5 py-2 text-center',
                    isToday ? 'border-foreground/70 bg-card font-bold' : 'border-transparent text-muted-foreground',
                  )}
                >
                  <span className="text-xs font-semibold uppercase">
                    <span aria-hidden="true">{day.toLocaleDateString(undefined, { weekday: 'narrow' })}</span>
                    <span className="sr-only">{day.toLocaleDateString(undefined, { weekday: 'long' })}</span>
                  </span>
                  <span className="metric text-lg leading-none">{day.getDate()}</span>
                </span>
              </li>
            )
          })}
        </ol>
      </div>

      <div className="mt-4 flex flex-col gap-3 px-4">
        {/* flex-wrap + flex-auto: when the label and badge don't fit on one line (large text),
            the badge drops below instead of overlapping the label. */}
        <button
          type="button"
          onClick={() => announcePlaceholder(SEARCH_ACTION)}
          className="flex min-h-12 w-full flex-wrap items-center gap-x-2.5 gap-y-1 rounded-[24px] border bg-card px-4 py-2 text-left text-muted-foreground outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/60 active:bg-muted"
        >
          <Search aria-hidden="true" className="size-5 shrink-0" />
          <span className="min-w-0 flex-auto">Search foods</span>
          <MilestoneBadge milestone={SEARCH_ACTION.milestone} />
        </button>
        <ul className="flex flex-wrap gap-2" aria-label="Food shortcuts (coming in M4)">
          {SHORTCUTS.map((label) => (
            <li key={label} className="rounded-full border border-dashed border-foreground/20 px-3.5 py-1.5 text-sm text-muted-foreground">
              {label}
            </li>
          ))}
        </ul>

        <ul className="flex flex-col overflow-hidden rounded-xl border bg-card" aria-label="Meals">
          {MEALS.map(({ name, icon: Icon }, index) => (
            <li key={name} className={cn('flex min-h-14 items-center gap-3 px-4', index > 0 && 'border-t')}>
              <Icon aria-hidden="true" className="size-5 text-brand-ink" />
              <span className="font-semibold">{name}</span>
              <span className="ml-auto text-sm text-muted-foreground">Nothing yet</span>
            </li>
          ))}
        </ul>

        <EmptyState icon={NotebookPen} title="Your food diary lives here" milestone="M4">
          Meals, quick-add calories and saved meals. Photo and text estimates follow in M5.
        </EmptyState>
      </div>
    </div>
  )
}
