import { Flag, Target } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import type { Goal, UnitsPref } from '@/db/types'
import {
  type GoalProjection,
  formatWeight,
  milestoneKgs,
  milestonesReached,
  projectionCaption,
} from '@/domain'
import { cn } from '@/lib/utils'
import { formatProjectionDate, goalProgress, goalSegments } from './goalBar'
import { GoalLink } from './goalLink'

export interface GoalCardProps {
  goal: Goal | null
  trendKg: number | null
  units: UnitsPref
  projection: GoalProjection | null
  today: string
  /** The goal implies a BMI the app refuses (e.g. an old backup); nothing is projected from it. */
  refused: boolean
  /** Underweight: only a real date or "reached" is shown; "heading away" style captions stay out of it. */
  quiet?: boolean
}

const EMPTY_BAR = (
  <div aria-hidden="true" className="grid h-2.5 grid-cols-5 gap-1">
    {Array.from({ length: 5 }, (_, index) => (
      <span key={index} className="rounded-full bg-muted" />
    ))}
  </div>
)

/** Milestone-segmented goal bar (REPORT §8.3): one segment per 2 kg / 5 lb step, then the stretch to the goal. */
export function GoalCard({ goal, trendKg, units, projection, today, refused, quiet = false }: GoalCardProps) {
  if (!goal || refused) {
    return (
      <Card size="sm">
        <CardContent className="flex flex-col gap-2.5">
          <GoalTitle />
          {EMPTY_BAR}
          <div>
            <p className="text-sm text-muted-foreground">
              {refused ? "That goal can't be used, so milestones are paused." : 'Set a goal to see milestones and an "at your current pace" date.'}
            </p>
            <GoalLink>{refused ? 'Pick a new goal' : 'Set a goal'}</GoalLink>
          </div>
        </CardContent>
      </Card>
    )
  }

  // A loss goal while the trend is in the low range: the trend is already past it, so a "complete"
  // bar and "9 of 9 milestones" would be cheering on further loss (D2). Show it paused instead.
  if (quiet && goal.targetKg < goal.startKg) {
    return (
      <Card size="sm">
        <CardContent className="flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <GoalTitle />
            <GoalValue goal={goal} units={units} />
          </div>
          {EMPTY_BAR}
          <div>
            <p className="text-sm text-muted-foreground">Your goal is paused while your trend is in the low range.</p>
            <GoalLink>Review your goal</GoalLink>
          </div>
        </CardContent>
      </Card>
    )
  }

  const trend = trendKg ?? goal.startKg
  const segments = goalSegments(goal.startKg, goal.targetKg, trend, units)
  const all = milestoneKgs(goal.startKg, goal.targetKg, units)
  const reached = trendKg === null ? 0 : milestonesReached(goal.startKg, goal.targetKg, trend, units)
  const showCaption = projection !== null && (!quiet || projection.status === 'ok' || projection.status === 'reached')
  const caption = projection && showCaption ? projectionCaption(projection) : null
  const date = projection?.status === 'ok' ? formatProjectionDate(projection.date, today) : null
  const summary =
    all.length > 0
      ? `${reached} of ${all.length} milestones reached. Goal ${formatWeight(goal.targetKg, units)}.`
      : `Goal ${formatWeight(goal.targetKg, units)}.`
  // Nothing to say under the bar must not look broken: in the low range, say what is being held back.
  const quietNote = quiet && !caption && all.length === 0 ? 'Dates and pace are paused for now.' : null

  return (
    <Card size="sm">
      <CardContent className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <GoalTitle />
          <GoalValue goal={goal} units={units} />
        </div>
        <div
          role="progressbar"
          aria-label="Progress toward your goal"
          aria-valuetext={summary}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(goalProgress(goal.startKg, goal.targetKg, trend) * 100)}
          className="flex h-3 gap-1"
        >
          {segments.map((fill, index) => (
            <span key={index} className="relative min-w-0 flex-1 overflow-hidden rounded-full bg-muted">
              <span
                className={cn('absolute inset-y-0 left-0 rounded-full bg-primary transition-[width] duration-[400ms] ease-out motion-reduce:transition-none', fill >= 1 && 'bg-brand-ink')}
                style={{ width: `${Math.round(fill * 100)}%` }}
              />
            </span>
          ))}
        </div>
        <p className="metric text-sm text-muted-foreground">
          {all.length > 0 ? (
            <>
              <span className="font-semibold text-foreground">{reached}</span> of {all.length} milestone{all.length === 1 ? '' : 's'}
              {caption ? <> · </> : null}
            </>
          ) : null}
          {caption ? (
            <>
              {caption}
              {date ? <>: <span className="font-semibold whitespace-nowrap text-foreground">{date}</span></> : null}
            </>
          ) : null}
          {quietNote}
        </p>
      </CardContent>
    </Card>
  )
}

function GoalValue({ goal, units }: { goal: Goal; units: UnitsPref }) {
  return (
    <p className="metric flex items-center gap-1 text-sm whitespace-nowrap text-muted-foreground">
      <Flag aria-hidden="true" className="size-4 shrink-0" />
      <span>
        Goal <span className="font-semibold text-foreground">{formatWeight(goal.targetKg, units)}</span>
      </span>
    </p>
  )
}

function GoalTitle() {
  return (
    <h2 className="flex items-center gap-2 font-display text-lg font-bold">
      <Target aria-hidden="true" className="size-5 text-brand-ink" />
      Goal
    </h2>
  )
}
