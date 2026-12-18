import { useState } from 'react'
import { useAppState } from '@/app/state/useAppState'
import { PageHeader } from '@/components/PageHeader'
import { DbErrorNotice } from '@/features/diary/bits'
import { WeightHistory } from '@/features/weight/WeightHistory'
import { MonthGrid } from './MonthGrid'
import { monthOf, type MonthKey } from './monthModel'
import { TrendCard } from './TrendCard'

/** Calendar (REPORT §8.1, §8.4): month grid with per-day ring and weigh-in dot, then the weight trend chart. */
export function CalendarScreen() {
  const { today, target, profile, weights } = useAppState()
  const [month, setMonth] = useState<MonthKey | null>(null)
  const shown = month ?? monthOf(today)

  return (
    <div>
      <PageHeader title="Calendar" />
      {/* Grid padding in px: at large text sizes the seven columns keep as much width as possible. */}
      <div className="flex flex-col gap-4 px-[16px]">
        <DbErrorNotice />
        <MonthGrid month={shown} onMonth={setMonth} today={today} target={target ? Math.round(target.kcal) : null} units={profile?.unitsPref ?? 'metric'} />
        <TrendCard />
        {/* Where a past weigh-in is fixed or removed: tap a row for Edit / Delete. The chart's empty state already covers "none yet". */}
        {weights.length > 0 ? (
          <section aria-labelledby="weigh-ins-title" className="flex flex-col gap-2">
            <h2 id="weigh-ins-title" className="font-display text-lg font-bold">
              Weigh-ins
            </h2>
            <WeightHistory />
          </section>
        ) : null}
      </div>
    </div>
  )
}
