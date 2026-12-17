import { Activity } from 'lucide-react'
import { EmptyState } from '@/components/EmptyState'
import { PageHeader } from '@/components/PageHeader'
import { isSameDay, monthGrid, startOfDay } from '@/lib/dates'
import { useNow } from '@/lib/useNow'
import { cn } from '@/lib/utils'

const RANGES = ['1M', '3M', '6M', '1Y', 'All'] as const

/** Calendar (REPORT §8.1, §8.4): month grid + trend chart. Rings/dots and the chart arrive in M4. */
export function CalendarScreen() {
  const today = startOfDay(useNow())
  const weeks = monthGrid(today)
  const monthLabel = today.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
  const firstWeek = weeks[0] ?? []

  return (
    <div>
      <PageHeader title="Calendar" subtitle={monthLabel} />

      {/* Grid padding in px: at large text sizes the seven columns keep as much width as possible. */}
      <div className="px-[16px]">
        <div className="overflow-x-clip rounded-xl border bg-card p-[12px]">
          <table className="w-full table-fixed border-separate border-spacing-y-1 text-center">
            <caption className="sr-only">{monthLabel}. No entries yet.</caption>
            <thead>
              <tr>
                {firstWeek.map(({ date }) => (
                  <th key={date.getDay()} scope="col" className="pb-1 text-[min(0.75rem,20px)] font-semibold text-muted-foreground uppercase">
                    <abbr title={date.toLocaleDateString(undefined, { weekday: 'long' })} className="no-underline">
                      {date.toLocaleDateString(undefined, { weekday: 'narrow' })}
                    </abbr>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {weeks.map((week) => (
                <tr key={week[0]?.date.toISOString()}>
                  {week.map(({ date, inMonth }) => {
                    // Days of the adjacent months are left blank (as in the iOS month view).
                    if (!inMonth) return <td key={date.toISOString()} className="p-0" />
                    const isToday = isSameDay(date, today)
                    const isFuture = date > today
                    return (
                      <td key={date.toISOString()} className="p-0">
                        {/* 44px cell (§8.4) that may shrink to its column at large text sizes. */}
                        <span
                          aria-current={isToday ? 'date' : undefined}
                          className={cn(
                            // Day numbers scale with text size up to 24px (160%): beyond that two-digit
                            // days in seven columns would touch on a 390px-wide phone.
                            'metric mx-auto flex aspect-square w-full max-w-[44px] min-w-0 items-center justify-center rounded-2xl text-[min(0.9375rem,24px)]',
                            isFuture && 'text-muted-foreground',
                            isToday && 'border-2 border-foreground/80 font-bold',
                          )}
                        >
                          {date.getDate()}
                        </span>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <section aria-labelledby="trend-title" className="mt-4 flex flex-col gap-3 rounded-xl border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <h2 id="trend-title" className="font-display text-lg font-bold">
              Weight trend
            </h2>
            <ul className="flex flex-wrap justify-end gap-1" aria-label="Range (available in M4)">
              {RANGES.map((range) => (
                <li key={range} className="rounded-full px-2 py-1 text-xs font-semibold text-muted-foreground">
                  {range}
                </li>
              ))}
            </ul>
          </div>
          <EmptyState icon={Activity} title="No weigh-ins yet" milestone="M4" className="border-foreground/10">
            Daily rings, weigh-in dots and your smoothed trend line show up as you log.
          </EmptyState>
        </section>
      </div>
    </div>
  )
}
