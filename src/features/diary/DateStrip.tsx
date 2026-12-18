import { useLayoutEffect, useMemo, useRef } from 'react'
import { CalendarCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useDaySummaries } from '@/db'
import type { DayKey } from '@/db/types'
import { addDaysKey, dayKeyToDate, dayKeysBetween, diffDays } from '@/domain'
import { cn } from '@/lib/utils'

/** Four weeks back by default, so the strip scrolls a little but opens on the last seven days. */
const DEFAULT_SPAN = 27
/** Days per strip page. */
const PAGE = DEFAULT_SPAN + 1

/**
 * The days the strip draws. Normally the last four weeks. A day from further back (opened from the
 * calendar) gets the four-week page that holds it, counted back from today in fixed pages so the
 * strip doesn't shift under the finger while you tap around inside it. Pure, for tests.
 */
export function stripRange(today: DayKey, selected: DayKey): { start: DayKey; end: DayKey } {
  const ago = Math.max(0, diffDays(selected, today))
  const end = addDaysKey(today, -Math.floor(ago / PAGE) * PAGE)
  return { start: addDaysKey(end, -DEFAULT_SPAN), end }
}

/**
 * Scroll-snap day strip (REPORT §8.1): the last 7 days are visible, earlier weeks are a swipe away,
 * and a day picked from the calendar is always included (its four-week page, with a "Back to
 * today" button when today is out of view). Today stays in view until the user
 * scrolls (and again after a text-size change).
 */
export function DateStrip({ today, selected, onSelect }: { today: DayKey; selected: DayKey; onSelect(date: DayKey): void }) {
  const stripRef = useRef<HTMLOListElement>(null)
  const { start, end } = stripRange(today, selected)
  const days = useMemo(() => dayKeysBetween(start, end), [start, end])
  const summaries = useDaySummaries(start, end)
  // Two locale formatters per day per render add up; the labels only change with the window.
  const labels = useMemo(
    () =>
      new Map(
        days.map((day) => {
          const date = dayKeyToDate(day)
          return [
            day,
            {
              initial: date.toLocaleDateString(undefined, { weekday: 'narrow' }),
              spoken: date.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }),
              num: date.getDate(),
            },
          ] as const
        }),
      ),
    [days],
  )

  useLayoutEffect(() => {
    const strip = stripRef.current
    if (!strip) return
    let userScrolled = false
    const reveal = () => {
      if (userScrolled) return
      const chosen = strip.querySelector<HTMLElement>('[data-selected="true"]')
      if (selected === today || !chosen) strip.scrollLeft = strip.scrollWidth
      else strip.scrollLeft = chosen.offsetLeft - (strip.clientWidth - chosen.offsetWidth) / 2
    }
    const onUser = () => {
      userScrolled = true
    }
    reveal()
    strip.addEventListener('pointerdown', onUser, { passive: true })
    strip.addEventListener('wheel', onUser, { passive: true })
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(reveal) : null
    observer?.observe(strip)
    return () => {
      observer?.disconnect()
      strip.removeEventListener('pointerdown', onUser)
      strip.removeEventListener('wheel', onUser)
    }
  }, [selected, today])

  return (
    <div role="group" aria-label="Pick a day">
      <ol
        ref={stripRef}
        // `relative` keeps the absolutely positioned sr-only labels inside the scroller.
        className="relative flex snap-x snap-mandatory scroll-px-4 gap-1 overflow-x-auto overscroll-x-contain px-4 [scrollbar-width:none]"
      >
        {days.map((day) => {
          const isToday = day === today
          const isSelected = day === selected
          const label = labels.get(day)
          const logged = (summaries[day]?.mealCount ?? 0) > 0
          return (
            // Seven columns fill the row; at large text min-w-11 (rem) wins and the strip scrolls.
            <li key={day} className="min-w-11 flex-[0_0_calc((100%-24px)/7)] snap-end">
              <button
                type="button"
                data-selected={isSelected}
                aria-pressed={isSelected}
                aria-current={isToday ? 'date' : undefined}
                onClick={() => onSelect(day)}
                className={cn(
                  'flex min-h-16 w-full flex-col items-center justify-center gap-0.5 rounded-2xl border px-1.5 py-2 text-center outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/60',
                  isSelected ? 'border-foreground/60 bg-brand-soft font-bold text-foreground' : 'border-transparent text-muted-foreground active:bg-muted',
                )}
              >
                <span className="text-xs font-semibold uppercase">
                  <span aria-hidden="true">{label?.initial}</span>
                  <span className="sr-only">
                    {label?.spoken}
                    {isToday ? ', today' : ''}
                  </span>
                </span>
                <span className={cn('metric text-lg leading-none', isToday && !isSelected && 'underline decoration-2 underline-offset-4')}>{label?.num}</span>
                {/* A dot for days with food logged; days without are simply left plain. */}
                <span aria-hidden="true" className={cn('size-1 rounded-full', logged ? 'bg-brand-ink' : 'bg-transparent')} />
                {logged ? <span className="sr-only">, food logged</span> : null}
              </button>
            </li>
          )
        })}
      </ol>
      {end < today ? (
        <div className="mt-1 flex justify-center">
          <Button variant="ghost" onClick={() => onSelect(today)} className="min-h-11">
            <CalendarCheck aria-hidden="true" />
            Back to today
          </Button>
        </div>
      ) : null}
    </div>
  )
}
