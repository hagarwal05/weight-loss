import { ArrowDown, ArrowRight, ArrowUp, Scale, type LucideIcon } from 'lucide-react'
import { Sparkline } from '@/components/Sparkline'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { openSheet } from '@/app/sheets'
import type { DayKey, UnitsPref } from '@/db/types'
import { dayKeyToDate, diffDays, formatWeight, type TrendPoint } from '@/domain'
import { STALE_WEIGH_IN_DAYS, deltaDirection, sparkPoints, sparkSummary, weekDelta, type DeltaDirection } from './trendSummary'

const DIRECTION: Record<DeltaDirection, { icon: LucideIcon; word: string }> = {
  down: { icon: ArrowDown, word: 'Down' },
  up: { icon: ArrowUp, word: 'Up' },
  steady: { icon: ArrowRight, word: 'Steady' },
}

export interface WeightCardProps {
  series: readonly TrendPoint[]
  trendKg: number | null
  units: UnitsPref
  today: DayKey
}

const shortDay = (date: DayKey): string => dayKeyToDate(date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

/**
 * Weight card: the trend (not the scale), a 14-point sparkline and the change over the week as an
 * arrow AND words. Direction is shown without a good/bad colour: that judgement belongs to the goal.
 * When the newest weigh-in is a few days old the change is labelled "as of <date>", not "vs 7 days ago".
 */
export function WeightCard({ series, trendKg, units, today }: WeightCardProps) {
  const points = sparkPoints(series)
  const delta = weekDelta(series)
  const direction = delta ? deltaDirection(delta.deltaKg, units) : null
  const shown = direction ? DIRECTION[direction] : null
  const stale = delta !== null && diffDays(delta.asOf, today) > STALE_WEIGH_IN_DAYS
  return (
    <Card size="sm" aria-labelledby="home-weight-title">
      <CardHeader>
        <CardTitle>
          <h2 id="home-weight-title" className="flex min-w-0 items-center gap-1.5 break-words">
            <Scale aria-hidden="true" className="size-4 shrink-0 text-brand-ink" strokeWidth={2.4} />
            Weight
          </h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-1.5">
        {trendKg === null ? (
          <>
            <p className="font-display text-lg leading-snug font-bold text-muted-foreground">No weigh-ins yet</p>
            <p className="text-sm text-muted-foreground">Your trend shows here after your first weigh-in.</p>
            <Button variant="outline" size="sm" className="mt-auto min-h-11 w-fit" onClick={() => openSheet({ kind: 'weigh-in' })}>
              <Scale aria-hidden="true" />
              Weigh in
            </Button>
          </>
        ) : (
          <>
            <p className="metric font-display text-[1.75rem] leading-none font-extrabold whitespace-nowrap">
              {formatWeight(trendKg, units)}
              <span className="sr-only"> trend weight</span>
            </p>
            <Sparkline points={points} summary={sparkSummary(points, units)} className="mt-auto" />
            {delta && shown ? (
              <div className="metric text-sm leading-snug">
                <p className="flex flex-wrap items-center gap-x-1.5 font-semibold">
                  <shown.icon aria-hidden="true" className="size-4 shrink-0" strokeWidth={2.4} />
                  <span>
                    {shown.word}
                    {direction !== 'steady' ? <> {formatWeight(Math.abs(delta.deltaKg), units)}</> : null}
                  </span>
                </p>
                <p className="text-muted-foreground">{stale ? `as of ${shortDay(delta.asOf)}` : delta.spanDays >= 7 ? 'vs 7 days ago' : 'per week, so far'}</p>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Change shows after a week of weigh-ins.</p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
