import { Component, Suspense, lazy, useId, useMemo, useState, type ReactNode } from 'react'
import { Activity, ChevronDown, Table2 } from 'lucide-react'
import { EmptyState } from '@/components/EmptyState'
import { useAppState } from '@/app/state/useAppState'
import { DISCLAIMERS, formatWeight, projectionCaption } from '@/domain'
import { cn } from '@/lib/utils'
import { Skeleton } from '@/features/diary/bits'
import { dayLabel } from '@/features/diary/dayLabel'
import { RANGES, RANGE_LABELS, pointsInRange, staleAnchor, summarizeTrend, tableRows, type Range } from './trendRange'

// Chart.js and react-chartjs-2 are only reachable through this dynamic import, so they ship as their
// own chunk that loads when the Calendar tab shows a chart (never in the main bundle).
const TrendChartCanvas = lazy(() => import('./TrendChartCanvas'))

/** A chunk that fails to load (offline on first visit after an update) must not blank the tab. */
class ChartBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  override render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

const EXPLAINER =
  "Your scale moves with water, salt and timing, so single weigh-ins bounce around. The bold line is a smoothed trend that reacts a little to each weigh-in, so it shows where you're really heading. It's what your avatar and this chart follow."

/** Weight trend (REPORT §8.1): raw dots, bold smoothed line, dashed goal and maintenance band, with a text summary and table. */
export function TrendCard() {
  const { series, usableGoal: goal, profile, today, projection } = useAppState()
  const units = profile?.unitsPref ?? 'metric'
  const [range, setRange] = useState<Range>('3M')
  const [asTable, setAsTable] = useState(false)
  const [open, setOpen] = useState(false)
  const tableId = useId()
  const whyId = useId()

  const points = useMemo(() => pointsInRange(series, range, today), [series, range, today])
  const summary = useMemo(() => summarizeTrend(points, units), [points, units])
  const rows = useMemo(() => tableRows(points, units), [points, units])
  const lastWeighIn = useMemo(() => staleAnchor(series, range, today), [series, range, today])
  const caption = projection ? projectionCaption(projection) : null
  const hasChart = points.length >= 2

  return (
    <section aria-labelledby="trend-title" className="flex flex-col gap-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h2 id="trend-title" className="font-display text-lg font-bold">
          Weight trend
        </h2>
        <div role="group" aria-label="Range" className="flex flex-wrap justify-end gap-1">
          {RANGES.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={range === value}
              aria-label={RANGE_LABELS[value]}
              onClick={() => setRange(value)}
              className={cn(
                'min-h-11 min-w-11 rounded-full border px-3 text-sm outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/60',
                range === value ? 'border-foreground/50 bg-brand-soft font-bold text-brand-ink' : 'border-transparent font-medium text-muted-foreground hover:bg-muted',
              )}
            >
              {value}
            </button>
          ))}
        </div>
      </div>

      {series.length === 0 ? (
        <EmptyState icon={Activity} title="No weigh-ins yet" className="border-foreground/10">
          Weigh in and your smoothed trend line shows up here.
        </EmptyState>
      ) : !hasChart ? (
        <EmptyState icon={Activity} title="Just getting started" className="border-foreground/10">
          One more weigh-in in this range and the trend line appears.
        </EmptyState>
      ) : (
        <>
          <p className="metric text-base font-medium" aria-live="polite">
            {summary.text}
            {lastWeighIn ? <span className="block text-sm font-normal text-muted-foreground">Your last weigh-in was {dayLabel(lastWeighIn, today)}, so this is the stretch before it.</span> : null}
          </p>

          {asTable ? (
            <div id={tableId} className="max-h-72 overflow-auto rounded-xl border">
              <table className="w-full text-left text-base">
                <caption className="sr-only">
                  Weigh-ins and trend for {lastWeighIn ? `the ${RANGE_LABELS[range]} up to ${dayLabel(lastWeighIn, today)}` : `the last ${RANGE_LABELS[range]}`}, newest first
                </caption>
                <thead className="sticky top-0 bg-card text-sm text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-3 py-2 font-medium">
                      Date
                    </th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">
                      Weight
                    </th>
                    <th scope="col" className="px-3 py-2 text-right font-medium">
                      Trend
                    </th>
                  </tr>
                </thead>
                <tbody className="metric">
                  {rows.map((row) => (
                    <tr key={row.date} className="border-t">
                      <th scope="row" className="px-3 py-2 font-medium">
                        {dayLabel(row.date, today)}
                      </th>
                      <td className="px-3 py-2 text-right">{row.weight}</td>
                      <td className="px-3 py-2 text-right">
                        {row.trend}
                        {row.change ? <span className="block text-sm text-muted-foreground">{row.change}</span> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <ChartBoundary fallback={<p className="rounded-xl border border-dashed p-4 text-muted-foreground">The chart couldn't load. Use "Show as table" below to see your numbers.</p>}>
              <Suspense fallback={<Skeleton className="h-[240px]" />}>
                <TrendChartCanvas points={points} goalKg={goal?.targetKg ?? null} units={units} summary={summary.text} />
              </Suspense>
            </ChartBoundary>
          )}

          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground" aria-label="Chart key">
            <li className="flex items-center gap-1.5">
              <span aria-hidden="true" className="h-1 w-5 rounded-full bg-brand-ink" />
              Trend
            </li>
            <li className="flex items-center gap-1.5">
              <span aria-hidden="true" className="size-2 rounded-full bg-foreground/35" />
              Weigh-ins
            </li>
            {goal ? (
              <>
                <li className="flex items-center gap-1.5">
                  <span aria-hidden="true" className="w-5 border-t-2 border-dashed border-foreground/75" />
                  Goal {formatWeight(goal.targetKg, units)}
                </li>
                <li className="flex items-center gap-1.5">
                  <span aria-hidden="true" className="h-3 w-5 rounded-sm bg-primary/20" />
                  Maintenance range
                </li>
              </>
            ) : null}
          </ul>

          <button
            type="button"
            aria-pressed={asTable}
            aria-controls={asTable ? tableId : undefined}
            onClick={() => setAsTable((v) => !v)}
            className="flex min-h-11 items-center gap-2 self-start rounded-full border px-4 text-base font-medium outline-none select-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/60"
          >
            <Table2 aria-hidden="true" className="size-4" />
            {asTable ? 'Show as chart' : 'Show as table'}
          </button>
        </>
      )}

      {caption && goal ? (
        <p className="text-base">
          <span className="font-medium">{caption}</span>
          {projection?.status === 'ok' ? <span className="metric">: goal on {dayLabel(projection.date, today)}</span> : null}
        </p>
      ) : null}
      {projection?.status === 'ok' ? <p className="-mt-2 text-sm text-muted-foreground">{DISCLAIMERS.projection}</p> : null}

      <div className="border-t pt-1">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={whyId}
          onClick={() => setOpen((v) => !v)}
          className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg text-left text-base font-medium outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/60"
        >
          How we got here
          <ChevronDown aria-hidden="true" className={cn('size-5 shrink-0 transition-transform motion-reduce:transition-none', open && 'rotate-180')} />
        </button>
        <p id={whyId} hidden={!open} className="pb-2 text-base text-muted-foreground">
          {EXPLAINER}
        </p>
      </div>
    </section>
  )
}
