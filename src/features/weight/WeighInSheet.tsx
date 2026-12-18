import { useId, useState } from 'react'
import { CalendarDays, CircleHelp, StickyNote } from 'lucide-react'
import { SheetFrame } from '@/app/layout/SheetFrame'
import { closeSheet } from '@/app/sheets'
import { useAppState, type AppState } from '@/app/state/useAppState'
import { NumberField } from '@/components/NumberField'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import type { DayKey, Profile } from '@/db/types'
import {
  WEIGHT_KG_MAX,
  WEIGHT_KG_MIN,
  addDaysKey,
  dayKeyToDate,
  deviatesFromTrend,
  formatWeight,
  isDayKey,
  toDisplayWeight,
} from '@/domain'
import { Segmented } from '@/features/settings/Segmented'
import { friendlyError } from './friendlyError'
import { useKeyboardInset } from './useKeyboardInset'
import { saveWeighIn } from './weightActions'
import { draftKg, referenceTrend, switchUnits, unitLabel, weightText, type WeightDraft } from './weighInMath'
import type { UnitsPref } from '@/db/types'

const UNIT_OPTIONS = [
  { value: 'metric', label: 'kg' },
  { value: 'imperial', label: 'lb' },
] as const

function dayLabel(date: DayKey, today: DayKey): string {
  if (date === today) return 'Today'
  if (date === addDaysKey(today, -1)) return 'Yesterday'
  return dayKeyToDate(date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
}

/** A chip that shows the day and opens the system date picker; the real input sits invisibly on top of it. */
function DateChip({ date, today, onChange }: { date: DayKey; today: DayKey; onChange(date: DayKey): void }) {
  return (
    <label className="relative inline-flex min-h-11 items-center gap-2 rounded-full border bg-card px-4 text-base font-medium focus-within:ring-3 focus-within:ring-ring/60">
      <CalendarDays aria-hidden="true" className="size-4 text-muted-foreground" />
      <span>{dayLabel(date, today)}</span>
      <input
        type="date"
        aria-label="Date of weigh-in"
        value={date}
        max={today}
        min="2000-01-01"
        onChange={(event) => {
          const next = event.target.value
          // A cleared field or a future day is ignored: weigh-ins can't be in the future.
          if (isDayKey(next) && next <= today) onChange(next)
        }}
        className="absolute inset-0 size-full cursor-pointer opacity-0"
      />
    </label>
  )
}

function WeighInForm({ app, profile, requested }: { app: AppState; profile: Profile; requested: DayKey | undefined }) {
  const { today, weights, series } = app
  const noteId = useId()
  const inset = useKeyboardInset()

  const [date, setDate] = useState<DayKey>(requested && isDayKey(requested) && requested <= today ? requested : today)
  const [unitsState, setUnitsState] = useState<UnitsPref>(profile.unitsPref)
  // null = untouched: the field shows the prefill for the chosen day, and follows the day/unit if they change.
  const [draft, setDraft] = useState<WeightDraft | null>(null)
  const [noteText, setNoteText] = useState<string | null>(null)
  const [noteOpen, setNoteOpen] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const existing = weights.find((entry) => entry.date === date) ?? null
  const trendRef = referenceTrend(series, date)
  const prefillKg = existing?.kg ?? trendRef
  const units = draft?.units ?? unitsState
  const unit = unitLabel(units)
  // Untouched, the field carries the exact prefill: opening an entry and tapping Save must not round it to what is displayed.
  const shown: WeightDraft = draft ?? { text: prefillKg === null ? '' : weightText(prefillKg, units), units, exactKg: prefillKg }
  const note = noteText ?? existing?.note ?? ''
  const kg = draftKg(shown)
  const lo = Math.ceil(toDisplayWeight(WEIGHT_KG_MIN, units))
  const hi = Math.floor(toDisplayWeight(WEIGHT_KG_MAX, units))

  const edit = (patch: () => void) => {
    patch()
    setConfirming(false)
    setError(null)
  }

  const save = async () => {
    if (saving) return
    if (kg === null) {
      setError(`Enter a weight between ${lo} and ${hi} ${unit}.`)
      return
    }
    // An entry re-saved unchanged (say, to add a note) was already accepted once; don't ask again.
    if (!confirming && trendRef !== null && kg !== existing?.kg && deviatesFromTrend(kg, trendRef)) {
      setConfirming(true)
      return
    }
    setSaving(true)
    try {
      await saveWeighIn({ date, kg, note: note.trim() === '' ? null : note.trim(), units: profile.unitsPref })
      closeSheet()
    } catch (err) {
      setError(friendlyError(err))
      setSaving(false)
    }
  }

  const description =
    prefillKg === null ? 'Step on the scale and type what it says.' : existing ? 'Change the number and tap Save.' : 'Prefilled with your trend. Change it and tap Save.'

  const footer = confirming ? (
    <div className="flex flex-col gap-2" style={{ marginBottom: inset }}>
      <Button size="lg" className="w-full text-lg font-bold" onClick={save} disabled={saving}>
        Save anyway
      </Button>
      <Button size="lg" variant="outline" className="w-full" onClick={() => setConfirming(false)} disabled={saving}>
        Change it
      </Button>
    </div>
  ) : (
    <div style={{ marginBottom: inset }}>
      <Button size="lg" className="min-h-[56px] w-full text-lg font-bold" onClick={save} disabled={saving || shown.text.trim() === ''}>
        {saving ? 'Saving…' : 'Save'}
      </Button>
    </div>
  )

  return (
    <SheetFrame title="Weigh in" description={description} footer={footer}>
      <div className="flex flex-col gap-4 pt-2">
        <NumberField
          label="Weight"
          unit={unit}
          value={shown.text}
          min={lo}
          max={hi}
          step={0.1}
          autoFocus
          invalid={error !== null && kg === null}
          hint={error && kg === null ? error : undefined}
          onChange={(text) => edit(() => setDraft({ text, units, exactKg: null }))}
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <DateChip date={date} today={today} onChange={(next) => edit(() => setDate(next))} />
          <Segmented
            aria-label="Weight unit"
            value={units}
            options={UNIT_OPTIONS}
            onChange={(next) =>
              edit(() => {
                if (draft) setDraft(switchUnits(draft, next))
                else setUnitsState(next)
              })
            }
          />
        </div>

        {existing ? (
          <p className="text-sm text-muted-foreground">
            You already weighed in on this day ({formatWeight(existing.kg, units)}). Saving replaces it.
          </p>
        ) : null}

        {confirming && kg !== null && trendRef !== null ? (
          <div role="alert" className="flex items-start gap-3 rounded-2xl border bg-muted/60 p-3.5">
            <CircleHelp aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
            <div>
              <p className="font-semibold">Looks different from your trend. Save anyway?</p>
              <p className="mt-0.5 text-sm text-muted-foreground">
                Your trend is {formatWeight(trendRef, units)} and this is {formatWeight(kg, units)}. One reading won&apos;t move your trend much.
              </p>
            </div>
          </div>
        ) : null}

        {error && kg !== null ? (
          <p role="alert" className="text-sm font-medium">
            {error}
          </p>
        ) : null}

        {noteOpen || note !== '' ? (
          <div className="flex flex-col gap-1.5">
            <label htmlFor={noteId} className="text-base font-medium">
              Note (optional)
            </label>
            <Textarea
              id={noteId}
              rows={2}
              maxLength={200}
              value={note}
              onChange={(event) => setNoteText(event.target.value)}
              placeholder="After a run, travelling, a big dinner…"
              className="rounded-xl px-3.5 py-2.5 text-base md:text-base"
            />
          </div>
        ) : (
          <Button variant="ghost" className="-ml-5 self-start" onClick={() => setNoteOpen(true)}>
            <StickyNote aria-hidden="true" />
            Add a note
          </Button>
        )}
      </div>
    </SheetFrame>
  )
}

/** Weigh-in (REPORT §8.4): prefilled with the trend, three taps from the FAB. Rendered by SheetHost. */
export function WeighInSheet({ date }: { date?: DayKey }) {
  const app = useAppState()
  if (!app.ready || !app.profile) {
    return (
      <SheetFrame title="Weigh in">
        <p aria-busy="true" className="py-6 text-muted-foreground">
          Loading…
        </p>
      </SheetFrame>
    )
  }
  return <WeighInForm app={app} profile={app.profile} requested={date} />
}
