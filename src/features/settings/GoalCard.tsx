import { useState } from 'react'
import { History, Target } from 'lucide-react'
import { toast } from 'sonner'
import type { AppState } from '@/app/state/useAppState'
import { Button } from '@/components/ui/button'
import { goalRepo, useLiveState } from '@/db'
import type { DayKey, Goal } from '@/db/types'
import { dayKeyToDate, formatWeight, isDayKey, minGoalDisplayValue } from '@/domain'
import { friendlyError } from '@/features/weight/friendlyError'
import { draftKg, weightText, type WeightDraft } from '@/features/weight/weighInMath'
import { GoalFields } from './GoalFields'
import { checkGoal, previewTarget } from './goalForm'
import { SettingsCard, SummaryRow } from './SettingsCard'

const NO_GOALS: Goal[] = []

const shortDate = (date: DayKey): string => dayKeyToDate(date).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })

type GoalFacts = Pick<Goal, 'targetKg' | 'targetDate' | 'startKg' | 'startDate'>

const factsOf = ({ targetKg, targetDate, startKg, startDate }: Goal): GoalFacts => ({ targetKg, targetDate, startKg, startDate })

/** The same goal re-saved with a new date is one goal, not a second one in the history list. */
const sameGoal = (a: Goal, b: Goal): boolean => a.targetKg === b.targetKg && a.startDate === b.startDate && a.startKg === b.startKg

function GoalEditor({ app, onDone }: { app: AppState; onDone(): void }) {
  const { profile, goal, today, trendKg, latestWeight } = app
  const units = profile?.unitsPref ?? 'metric'
  const heightCm = profile?.heightCm ?? Number.NaN
  const currentKg = trendKg ?? latestWeight?.kg ?? null
  // The exact stored kg rides along until the first keystroke, so re-saving never rounds it through the 1-decimal text.
  const [draft, setDraft] = useState<WeightDraft>(() => ({ text: goal ? weightText(goal.targetKg, units) : '', units, exactKg: goal?.targetKg ?? null }))
  const [targetDate, setTargetDate] = useState<DayKey | ''>(goal?.targetDate && isDayKey(goal.targetDate) ? goal.targetDate : '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const text = draft.text
  const check = checkGoal({ goal: draft, heightCm, targetDate, today })
  const goalKg = draftKg(draft) !== null && check.targetKg !== null ? check.targetKg : null
  const preview =
    goalKg !== null && currentKg !== null && profile && !check.dateError
      ? previewTarget({ currentKg, goalKg, targetDate, today, adult: app.adult, heightCm, sex: profile.sex, birthYear: profile.birthYear, pal: profile.pal })
      : null
  const dateWithoutGoal = targetDate !== '' && text.trim() === ''

  // A date in the past is refused by the domain; the field shows why, and saving must not slip past it.
  const blocked = check.targetKg === null || check.dateError !== null || currentKg === null

  const save = async () => {
    if (check.targetKg === null || check.dateError !== null || currentKg === null || saving) return
    const nextDate = targetDate || null
    // Same target weight (to the digit shown): keep the stored goal's kg and start, so moving only the date
    // doesn't reset progress, milestones or the avatar's mood. A genuinely new target starts from now.
    const keep = goal && weightText(check.targetKg, units) === weightText(goal.targetKg, units) ? goal : null
    if (keep && nextDate === keep.targetDate) {
      onDone() // nothing changed: no new row for an identical goal
      return
    }
    setSaving(true)
    setError(null)
    try {
      await goalRepo.setActiveGoal(
        keep
          ? { targetKg: keep.targetKg, targetDate: nextDate, startKg: keep.startKg, startDate: keep.startDate }
          : { targetKg: check.targetKg, targetDate: nextDate, startKg: currentKg, startDate: today },
      )
      toast.success('Goal saved')
      onDone()
    } catch (err) {
      setError(friendlyError(err))
      setSaving(false)
    }
  }

  return (
    <div className="flex flex-col gap-4 border-t pt-4">
      <GoalFields
        units={units}
        goalText={text}
        onGoalText={(next) => setDraft({ text: next, units, exactKg: null })}
        targetDate={targetDate}
        onTargetDate={setTargetDate}
        today={today}
        check={dateWithoutGoal ? { ...check, error: 'Add a goal weight to go with that date.' } : check}
        preview={preview}
        currentKg={currentKg}
      />
      {currentKg === null ? <p className="text-sm text-muted-foreground">Log a weigh-in first, so your goal has a starting point.</p> : null}
      {error ? (
        <p role="alert" className="text-sm font-medium">
          {error}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button size="lg" className="flex-1" onClick={save} disabled={saving || blocked}>
          {saving ? 'Saving…' : 'Save goal'}
        </Button>
        <Button size="lg" variant="outline" onClick={onDone} disabled={saving}>
          Cancel
        </Button>
      </div>
    </div>
  )
}

/** Goal: the active goal, an inline editor with the onboarding validation, and past goals. */
export function GoalCard({ app }: { app: AppState }) {
  const { goal, profile, params, trendKg } = app
  const units = profile?.unitsPref ?? 'metric'
  const [editing, setEditing] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const history = useLiveState(() => goalRepo.history(), [], NO_GOALS).data
  const past = history.filter((entry) => entry.id !== goal?.id && !(goal && sameGoal(entry, goal)))

  const clear = () => {
    if (!goal) return
    const cleared = factsOf(goal)
    goalRepo.deactivate().then(
      () =>
        toast('Goal cleared', {
          duration: 6000,
          action: {
            label: 'Undo',
            // Same start and date, so the goal comes back with its progress, not as a fresh one.
            onClick: () => {
              goalRepo
                .getActiveGoal()
                // A goal set since then wins: Undo must not silently replace it.
                .then((active) => (active ? undefined : goalRepo.setActiveGoal(cleared)))
                .catch((err: unknown) => toast.error(friendlyError(err, "Couldn't undo that.")))
            },
          },
        }),
      (err: unknown) => toast.error(friendlyError(err)),
    )
  }

  return (
    <SettingsCard id="goal" icon={Target} title="Goal">
      {goal ? (
        <dl>
          <SummaryRow label="Goal weight">{formatWeight(goal.targetKg, units)}</SummaryRow>
          <SummaryRow label="Started at">{formatWeight(goal.startKg, units)}</SummaryRow>
          {trendKg !== null ? <SummaryRow label="Trend now">{formatWeight(trendKg, units)}</SummaryRow> : null}
          <SummaryRow label="Target date">{goal.targetDate && isDayKey(goal.targetDate) ? shortDate(goal.targetDate) : 'Open'}</SummaryRow>
        </dl>
      ) : (
        <p className="text-base text-muted-foreground">No goal yet. Pick one to see milestones and an estimated daily target.</p>
      )}

      {goal && params.goalRefused ? (
        <p role="note" className="rounded-2xl bg-muted/60 p-3 text-sm">
          This goal is below the healthy range for your height, so Mirror isn&apos;t using it. The lowest it will set is{' '}
          {minGoalDisplayValue(profile?.heightCm ?? 170, units).toFixed(1)} {units === 'imperial' ? 'lb' : 'kg'}.
        </p>
      ) : null}

      {editing ? (
        <GoalEditor app={app} onDone={() => setEditing(false)} />
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setEditing(true)}>
            {goal ? 'Change goal' : 'Set a goal'}
          </Button>
          {goal ? (
            <Button variant="ghost" onClick={clear}>
              Clear goal
            </Button>
          ) : null}
        </div>
      )}

      {past.length > 0 ? (
        <div>
          <Button variant="ghost" size="sm" aria-expanded={showHistory} onClick={() => setShowHistory(!showHistory)} className="-ml-3.5 min-h-11">
            <History aria-hidden="true" />
            Past goals ({past.length})
          </Button>
          {showHistory ? (
            <ul aria-label="Past goals" className="mt-1 divide-y rounded-xl border">
              {past.map((entry) => (
                <li key={entry.id} className="flex flex-wrap items-baseline justify-between gap-x-3 px-3 py-2">
                  <span className="metric font-semibold">{formatWeight(entry.targetKg, units)}</span>
                  <span className="text-sm text-muted-foreground">
                    from {formatWeight(entry.startKg, units)}, set {shortDate(entry.startDate)}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </SettingsCard>
  )
}
