import { useMemo, useState } from 'react'
import { ChevronDown, Pencil, Scale, Trash2 } from 'lucide-react'
import { openSheet } from '@/app/sheets'
import { useAppState } from '@/app/state/useAppState'
import { EmptyState } from '@/components/EmptyState'
import { Button } from '@/components/ui/button'
import type { UnitsPref, WeightEntry } from '@/db/types'
import { dayKeyToDate, formatWeight, formatWeightDelta } from '@/domain'
import { cn } from '@/lib/utils'
import { friendlyError } from './friendlyError'
import { deleteWeighIn } from './weightActions'
import { toast } from 'sonner'

const PAGE = 8

function dateLabel(date: string): string {
  return dayKeyToDate(date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
}

function Row({ entry, trend, units, open, onToggle }: { entry: WeightEntry; trend: number | null; units: UnitsPref; open: boolean; onToggle(): void }) {
  const gap = trend === null ? null : entry.kg - trend
  return (
    <li className="border-t first:border-t-0">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left outline-none select-none focus-visible:bg-muted/60 active:bg-muted/60"
      >
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{dateLabel(entry.date)}</span>
          {entry.note ? <span className="block truncate text-sm text-muted-foreground">{entry.note}</span> : null}
        </span>
        <span className="metric text-right">
          <span className="block font-semibold">{formatWeight(entry.kg, units)}</span>
          {trend !== null ? (
            <span className="block text-sm text-muted-foreground">
              trend {formatWeight(trend, units)}
              {gap !== null && Math.abs(gap) >= 0.05 ? <span className="sr-only"> ({formatWeightDelta(gap, units)} from trend)</span> : null}
            </span>
          ) : null}
        </span>
        <ChevronDown aria-hidden="true" className={cn('size-5 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none', open && 'rotate-180')} />
      </button>
      {open ? (
        <div className="flex gap-2 px-4 pb-3">
          <Button variant="outline" className="flex-1" onClick={() => openSheet({ kind: 'weigh-in', date: entry.date })}>
            <Pencil aria-hidden="true" />
            Edit
          </Button>
          <Button
            variant="outline"
            className="flex-1"
            aria-label={`Delete weigh-in from ${dateLabel(entry.date)}`}
            onClick={() => {
              deleteWeighIn(entry.date).catch((err: unknown) => toast.error(friendlyError(err, "Couldn't delete that weigh-in.")))
            }}
          >
            <Trash2 aria-hidden="true" />
            Delete
          </Button>
        </div>
      ) : null}
    </li>
  )
}

/** Recent weigh-ins, newest first, with the raw reading beside the trend. Tap a row to edit or delete it. */
export function WeightHistory({ className }: { className?: string }) {
  const { weights, series, profile } = useAppState()
  const [shown, setShown] = useState(PAGE)
  const [openDate, setOpenDate] = useState<string | null>(null)
  const units = profile?.unitsPref ?? 'metric'
  const trendByDate = useMemo(() => new Map(series.map((point) => [point.date, point.trend])), [series])
  const recent = useMemo(() => [...weights].reverse(), [weights])

  if (recent.length === 0) {
    return (
      <EmptyState icon={Scale} title="No weigh-ins yet" className={className}>
        Tap + then Weigh in. A few readings and your trend starts to appear.
      </EmptyState>
    )
  }

  return (
    <div className={className}>
      <ul aria-label="Weigh-in history" className="overflow-hidden rounded-xl border bg-card">
        {recent.slice(0, shown).map((entry) => (
          <Row
            key={entry.date}
            entry={entry}
            trend={trendByDate.get(entry.date) ?? null}
            units={units}
            open={openDate === entry.date}
            onToggle={() => setOpenDate(openDate === entry.date ? null : entry.date)}
          />
        ))}
      </ul>
      {recent.length > shown ? (
        <Button variant="ghost" className="mt-2 w-full" onClick={() => setShown(shown + PAGE)}>
          Show older ({recent.length - shown} more)
        </Button>
      ) : null}
    </div>
  )
}
