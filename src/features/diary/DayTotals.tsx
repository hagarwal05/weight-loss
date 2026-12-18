import { Ring } from '@/components/Ring'
import { MacroTiles } from './bits'
import { fmtInt } from './dayLabel'
import type { Totals } from './nutrition'

/** Header ring: the number in the middle is what is left, or "+N" past the budget (neutral ink, never red). */
export function DayRing({ kcal, target }: { kcal: number; target: number | null }) {
  const hasTarget = target !== null && target > 0
  const diff = hasTarget ? Math.round(target) - Math.round(kcal) : 0
  return (
    <Ring value={kcal} target={target} size={60} stroke={7}>
      <span className="metric font-display text-[13px] leading-none font-extrabold">{hasTarget ? (diff >= 0 ? fmtInt(diff) : `+${fmtInt(-diff)}`) : fmtInt(kcal)}</span>
    </Ring>
  )
}

/** kcal, then protein / carbs / fat, for the selected day. */
export function DayTotals({ totals, target }: { totals: Totals; target: number | null }) {
  const hasTarget = target !== null && target > 0
  const over = hasTarget ? Math.round(totals.kcal) - Math.round(target) : 0
  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p className="metric font-display text-[1.75rem] leading-none font-extrabold">
          {fmtInt(totals.kcal)} <span className="text-base font-semibold text-muted-foreground">kcal</span>
        </p>
        {hasTarget ? (
          <p className="metric text-base text-muted-foreground">
            {over > 0 ? (
              <>
                <span aria-hidden="true" className="font-semibold text-foreground">
                  +{fmtInt(over)}
                </span>
                <span className="sr-only">{fmtInt(over)} calories past your daily budget</span> past {fmtInt(target)}
              </>
            ) : (
              <>
                {fmtInt(-over)} left of {fmtInt(target)}
              </>
            )}
          </p>
        ) : null}
      </div>
      <MacroTiles className="mt-3" protein={totals.protein} carbs={totals.carbs} fat={totals.fat} />
    </div>
  )
}
