import { useMemo } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { openSheet } from '@/app/sheets'
import { useDaySummaries } from '@/db'
import type { DayKey, UnitsPref } from '@/db/types'
import { formatWeight } from '@/domain'
import { cn } from '@/lib/utils'
import { buildGrid, cellLabel, loggedDaysIn, monthLabel, ringFraction, sameMonth, shiftMonth, type MonthKey } from './monthModel'

const SIZE = 44
const STROKE = 3
const R = (SIZE - STROKE) / 2

/** Thin ring around the day number: how much of the daily budget was eaten (a full quiet ring when there's no target). */
function DayRing({ fraction }: { fraction: number | null }) {
  if (fraction === null) return null
  return (
    <svg aria-hidden="true" viewBox={`0 0 ${SIZE} ${SIZE}`} className="pointer-events-none absolute inset-0 size-full">
      <circle cx={SIZE / 2} cy={SIZE / 2} r={R} fill="none" stroke="currentColor" strokeWidth={STROKE} className="text-muted" />
      <circle
        cx={SIZE / 2}
        cy={SIZE / 2}
        r={R}
        fill="none"
        stroke="currentColor"
        strokeWidth={STROKE}
        strokeLinecap="round"
        pathLength={100}
        strokeDasharray="100 100"
        strokeDashoffset={100 - fraction * 100}
        transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}
        className="text-primary"
      />
    </svg>
  )
}

/**
 * Month view (REPORT §8.4): Sunday-first, 44 px day cells with a thin kcal ring and a 4 px dot on
 * weigh-in days. Today is outlined, future days are dimmed. Days of the adjacent months are blank.
 */
export function MonthGrid({
  month,
  onMonth,
  today,
  target,
  units,
}: {
  month: MonthKey
  onMonth(month: MonthKey): void
  today: DayKey
  target: number | null
  units: UnitsPref
}) {
  const grid = useMemo(() => buildGrid(month, today), [month, today])
  const summaries = useDaySummaries(grid.from, grid.to)
  const label = monthLabel(month)
  const todayMonth = useMemo(() => ({ y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) }), [today])
  const atToday = sameMonth(month, todayMonth)
  const loggedDays = loggedDaysIn(grid, summaries)

  return (
    <section aria-labelledby="month-title" className="rounded-xl border bg-card p-[12px]">
      <div className="mb-2 flex items-center justify-between gap-2">
        <button
          type="button"
          aria-label="Previous month"
          onClick={() => onMonth(shiftMonth(month, -1))}
          className="flex size-11 shrink-0 items-center justify-center rounded-full outline-none select-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/60 active:bg-muted"
        >
          <ChevronLeft aria-hidden="true" className="size-6" />
        </button>
        <h2 id="month-title" aria-live="polite" className="min-w-0 text-center font-display text-lg font-bold">
          {label}
        </h2>
        <button
          type="button"
          aria-label="Next month"
          onClick={() => onMonth(shiftMonth(month, 1))}
          disabled={atToday}
          className="flex size-11 shrink-0 items-center justify-center rounded-full outline-none select-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/60 active:bg-muted disabled:opacity-30"
        >
          <ChevronRight aria-hidden="true" className="size-6" />
        </button>
      </div>

      <table className="w-full table-fixed border-separate border-spacing-y-1 text-center">
        <caption className="sr-only">
          {label}. {loggedDays === 0 ? 'No food logged this month.' : `Food logged on ${loggedDays} ${loggedDays === 1 ? 'day' : 'days'}.`} Choose a day to open it.
        </caption>
        <thead>
          <tr>
            {grid.weeks[0]?.map(({ date }, index) => {
              const name = new Date(2023, 0, 1 + index, 12) // a Sunday-first reference week
              return (
                <th key={date} scope="col" className="pb-1 text-[min(0.75rem,20px)] font-semibold text-muted-foreground uppercase">
                  <abbr title={name.toLocaleDateString(undefined, { weekday: 'long' })} className="no-underline">
                    {name.toLocaleDateString(undefined, { weekday: 'narrow' })}
                  </abbr>
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody>
          {grid.weeks.map((week) => (
            <tr key={week[0]?.date}>
              {week.map((cell) => {
                if (!cell.inMonth) return <td key={cell.date} className="p-0" />
                const summary = summaries[cell.date]
                const weighed = summary?.hasWeight === true
                const weightText = weighed && summary?.weightKg != null ? formatWeight(summary.weightKg, units) : null
                return (
                  <td key={cell.date} className="p-0">
                    {/* 44px cell that may shrink to its column at large text sizes. */}
                    <button
                      type="button"
                      aria-label={cellLabel(cell, summary, target, weightText)}
                      aria-current={cell.isToday ? 'date' : undefined}
                      onClick={() => openSheet({ kind: 'day', date: cell.date })}
                      className={cn(
                        'relative mx-auto flex aspect-square w-full max-w-[44px] min-w-0 items-center justify-center rounded-full outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/60 active:bg-muted',
                        cell.isFuture && 'text-muted-foreground opacity-60',
                        cell.isToday && 'ring-2 ring-foreground/80 ring-inset',
                      )}
                    >
                      <DayRing fraction={ringFraction(summary, target)} />
                      <span className={cn('metric relative text-[min(0.9375rem,24px)]', cell.isToday && 'font-bold')} aria-hidden="true">
                        {cell.day}
                      </span>
                      {weighed ? <span aria-hidden="true" className="absolute bottom-[3px] left-1/2 size-1 -translate-x-1/2 rounded-full bg-foreground/70" /> : null}
                    </button>
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>

      <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span aria-hidden="true" className="size-3 rounded-full border-[3px] border-primary" />
          Calories eaten
        </span>
        <span className="flex items-center gap-1.5">
          <span aria-hidden="true" className="size-1.5 rounded-full bg-foreground/70" />
          Weigh-in
        </span>
      </p>
    </section>
  )
}
