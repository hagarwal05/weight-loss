import { Info } from 'lucide-react'
import { NumberField } from '@/components/NumberField'
import type { DayKey, UnitsPref } from '@/db/types'
import { DISCLAIMERS, addDaysKey, dayKeyToDate, formatWeight, isDayKey, targetWarningMessage, toDisplayWeight } from '@/domain'
import { unitLabel } from '@/features/weight/weighInMath'
import { DateField, Field } from './fields'
import type { GoalCheck, TargetPreview } from './goalForm'

interface GoalFieldsProps {
  units: UnitsPref
  goalText: string
  onGoalText(text: string): void
  targetDate: DayKey | ''
  onTargetDate(date: DayKey | ''): void
  today: DayKey
  check: GoalCheck
  preview: TargetPreview | null
  /** Where a first goal-weight guess starts, in kg (the user's current weight/trend). */
  currentKg: number | null
}

const kcal = (n: number): string => Math.round(n).toLocaleString('en-US')

/** Goal weight + optional date + the daily-target preview. Same validation wherever it is used. */
export function GoalFields({ units, goalText, onGoalText, targetDate, onTargetDate, today, check, preview, currentKg }: GoalFieldsProps) {
  const unit = unitLabel(units)
  const tomorrow = addDaysKey(today, 1)
  const target = preview?.target ?? null
  return (
    <div className="flex flex-col gap-5">
      <NumberField
        label="Goal weight"
        unit={unit}
        value={goalText}
        step={0.5}
        min={1}
        seed={currentKg === null ? undefined : Number(toDisplayWeight(currentKg, units).toFixed(1))}
        invalid={check.error !== null}
        hint={check.error ?? (currentKg !== null ? `You're at ${formatWeight(currentKg, units)} now.` : undefined)}
        onChange={onGoalText}
      />

      <Field
        label="Target date (optional)"
        hint="Leave it open for a steady pace. A date makes the daily target tighter or looser."
        error={check.dateError}
      >
        {(control) => (
          <div className="flex items-center gap-2">
            <DateField
              {...control}
              min={tomorrow}
              value={targetDate}
              onChange={(next) => onTargetDate(next as DayKey | '')}
              emptyLabel="Open (no date)"
              format={(value) => (isDayKey(value) ? dayKeyToDate(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : value)}
            />
            {targetDate ? (
              <button
                type="button"
                onClick={() => onTargetDate('')}
                className="min-h-11 rounded-full px-3 text-base font-medium underline underline-offset-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/60"
              >
                Clear
              </button>
            ) : null}
          </div>
        )}
      </Field>

      {preview?.tooFast ? (
        <p role="note" className="flex items-start gap-2 rounded-2xl bg-muted/60 p-3 text-sm">
          <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>{targetWarningMessage('rate-capped')}</span>
        </p>
      ) : null}

      {target ? (
        <div className="rounded-2xl border bg-card p-3.5" data-testid="target-preview">
          <p className="text-sm text-muted-foreground">Estimated daily target</p>
          <p className="metric font-display text-2xl font-extrabold">
            {kcal(target.kcal)} <span className="text-base font-semibold text-muted-foreground">kcal a day</span>
          </p>
          {target.warnings
            .filter((warning) => warning !== 'rate-capped')
            .map((warning) => (
              <p key={warning} className="mt-1.5 text-sm">
                {targetWarningMessage(warning)}
              </p>
            ))}
          <p className="mt-1.5 text-sm text-muted-foreground">{DISCLAIMERS.calorieTarget}</p>
        </div>
      ) : null}
    </div>
  )
}

/** The goal field's starting text: the current weight, nothing else (never a suggestion to lose more). */
export const goalSeedText = (kg: number, units: UnitsPref): string => toDisplayWeight(kg, units).toFixed(1)
