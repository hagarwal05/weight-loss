import { useNavigate } from '@tanstack/react-router'
import { NotebookPen, Scale } from 'lucide-react'
import { SheetFrame } from '@/app/layout/SheetFrame'
import { closeSheet, openSheet } from '@/app/sheets'
import { useAppState } from '@/app/state/useAppState'
import { Button } from '@/components/ui/button'
import { useWeightOn } from '@/db'
import type { DayKey } from '@/db/types'
import { formatWeight } from '@/domain'
import { EstimateBadge, KcalCell, Skeleton } from '@/features/diary/bits'
import { dayLabel, fmtInt, longDayLabel } from '@/features/diary/dayLabel'
import { selectDiaryDay } from '@/features/diary/diaryStore'
import { SLOTS, itemDetail, mealsTotals, rowsOf } from '@/features/diary/nutrition'
import { useDayMeals } from '@/features/diary/useDiary'

/** One day, read-only: meals with kcal and estimate flags, the weigh-in (raw and trend), and the two ways on. */
export function DaySheet({ date }: { date: DayKey }) {
  const { today, series, profile, target } = useAppState()
  const navigate = useNavigate()
  const units = profile?.unitsPref ?? 'metric'
  const { meals, loading } = useDayMeals(date)
  const weight = useWeightOn(date)
  const point = series.find((p) => p.date === date && !p.interpolated)
  const totals = mealsTotals(meals)
  const rows = rowsOf(meals)
  const future = date > today
  const targetKcal = target ? Math.round(target.kcal) : null

  const openInLog = () => {
    selectDiaryDay(date, today)
    closeSheet()
    void navigate({ to: '/log' })
  }

  const weighIn = () => {
    // One sheet at a time: the host swaps this one for the weigh-in sheet.
    openSheet({ kind: 'weigh-in', date })
  }

  return (
    <SheetFrame
      title={dayLabel(date, today)}
      description={longDayLabel(date)}
      footer={
        <div className="flex flex-col gap-2">
          {future ? null : (
            <Button size="lg" onClick={openInLog}>
              <NotebookPen aria-hidden="true" />
              Open in Log
            </Button>
          )}
          {future ? null : (
            <Button size="lg" variant="outline" onClick={weighIn}>
              <Scale aria-hidden="true" />
              Weigh in for this day
            </Button>
          )}
          <Button size="lg" variant="ghost" onClick={closeSheet}>
            Close
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <section aria-labelledby="day-weight" className="rounded-xl border bg-card p-4">
          <h3 id="day-weight" className="mb-2 font-display text-lg font-bold">
            Weight
          </h3>
          {weight ? (
            <dl className="grid grid-cols-2 gap-3">
              <div>
                <dt className="text-sm text-muted-foreground">Weigh-in</dt>
                <dd className="metric font-display text-[1.5rem] leading-tight font-extrabold">{formatWeight(weight.kg, units)}</dd>
              </div>
              <div>
                <dt className="text-sm text-muted-foreground">Trend</dt>
                <dd className="metric font-display text-[1.5rem] leading-tight font-extrabold">{point ? formatWeight(point.trend, units) : '-'}</dd>
              </div>
            </dl>
          ) : (
            <p className="text-muted-foreground">{future ? 'This day has not happened yet.' : 'No weigh-in this day.'}</p>
          )}
        </section>

        <section aria-labelledby="day-food" className="rounded-xl border bg-card p-4">
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3">
            <h3 id="day-food" className="font-display text-lg font-bold">
              Food
            </h3>
            {rows.length > 0 ? (
              <p className="metric text-base text-muted-foreground">
                <span className="font-semibold text-foreground">{fmtInt(totals.kcal)} kcal</span>
                {targetKcal ? ` of ${fmtInt(targetKcal)}` : ''}
              </p>
            ) : null}
          </div>
          {loading ? (
            <Skeleton className="h-16" />
          ) : rows.length === 0 ? (
            <p className="text-muted-foreground">{future ? 'Nothing planned here.' : 'Nothing logged this day.'}</p>
          ) : (
            <div className="flex flex-col gap-3">
              {SLOTS.map(({ slot, label }) => {
                const slotRows = rows.filter((row) => row.meal.slot === slot)
                if (slotRows.length === 0) return null
                return (
                  <div key={slot}>
                    <h4 className="mb-1 text-sm font-semibold text-muted-foreground uppercase">{label}</h4>
                    <ul aria-label={label} className="flex flex-col">
                      {slotRows.map((row) => (
                        <li key={row.key} className="flex min-h-12 items-center gap-3 border-t py-2 first:border-t-0">
                          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                            <span className="font-medium break-words">{row.item.name}</span>
                            <span className="metric flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
                              {itemDetail(row.item)}
                              {row.item.estimate ? <EstimateBadge /> : null}
                            </span>
                          </span>
                          <KcalCell item={row.item} />
                        </li>
                      ))}
                    </ul>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      </div>
    </SheetFrame>
  )
}
