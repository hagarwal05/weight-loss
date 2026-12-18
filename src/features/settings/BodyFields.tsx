import { useId } from 'react'
import { Checkbox } from '@/components/ui/checkbox'
import { DISCLAIMERS } from '@/domain'
import { sanitizeDecimal } from '@/components/NumberField'
import { ACTIVITY_LEVELS } from './activity'
import { switchBodyUnits, type BodyDraft, type BodyErrors, type SexChoice } from './bodyForm'
import { ChoiceList, Field, TextInput } from './fields'
import { Segmented } from './Segmented'

const UNIT_OPTIONS = [
  { value: 'metric', label: 'Metric (kg, cm)' },
  { value: 'imperial', label: 'Imperial (lb, ft)' },
] as const

const SEX_OPTIONS: readonly { value: SexChoice; label: string }[] = [
  { value: 'female', label: 'Female' },
  { value: 'male', label: 'Male' },
  { value: 'none', label: 'Prefer not to say' },
]

const ACTIVITY_OPTIONS = ACTIVITY_LEVELS.map((level) => ({ value: level.pal, label: level.label, detail: level.detail }))

interface BodyFieldsProps {
  draft: BodyDraft
  onChange(draft: BodyDraft): void
  errors?: BodyErrors
  /** Onboarding shows the 18+ confirmation here; You > Body & units keeps it on the profile only. */
  showAdult?: boolean
  /** Hide the units picker where it is managed elsewhere. */
  showUnits?: boolean
}

/** Units, height, sex, birth year, activity and (onboarding) the 18+ / not-pregnant confirmation. */
export function BodyFields({ draft, onChange, errors = {}, showAdult = false, showUnits = true }: BodyFieldsProps) {
  const sexId = useId()
  const activityId = useId()
  const unitsId = useId()
  const adultId = useId()
  const set = (patch: Partial<BodyDraft>) => onChange({ ...draft, ...patch })
  // Typing in a height box means the typed text, not the exact converted value, is the truth now.
  const setHeight = (patch: Partial<BodyDraft>) => set({ ...patch, exactCm: null })

  return (
    <div className="flex flex-col gap-5">
      {showUnits ? (
        <div className="flex flex-col gap-1.5">
          <span id={unitsId} className="text-base font-medium">
            Units
          </span>
          <Segmented aria-labelledby={unitsId} value={draft.units} options={UNIT_OPTIONS} onChange={(units) => onChange(switchBodyUnits(draft, units))} />
        </div>
      ) : null}

      {draft.units === 'metric' ? (
        <Field label="Height" hint="In centimetres, for example 170." error={errors.height}>
          {(control) => (
            <div className="flex items-center gap-2">
              <TextInput
                {...control}
                inputMode="decimal"
                autoComplete="off"
                value={draft.cm}
                onChange={(event) => setHeight({ cm: sanitizeDecimal(event.target.value) })}
                className="max-w-40"
              />
              <span aria-hidden="true" className="text-base font-medium text-muted-foreground">
                cm
              </span>
            </div>
          )}
        </Field>
      ) : (
        <Field label="Height" hint="Feet and inches, for example 5 ft 7 in." error={errors.height}>
          {(control) => (
            <div className="flex items-center gap-2">
              <TextInput
                {...control}
                inputMode="numeric"
                autoComplete="off"
                aria-label="Height, feet"
                value={draft.ft}
                onChange={(event) => setHeight({ ft: event.target.value.replace(/\D/g, '').slice(0, 1) })}
                className="max-w-20"
              />
              <span aria-hidden="true" className="text-base font-medium text-muted-foreground">
                ft
              </span>
              <TextInput
                inputMode="decimal"
                autoComplete="off"
                aria-label="Height, inches"
                aria-invalid={control['aria-invalid']}
                value={draft.inch}
                onChange={(event) => setHeight({ inch: sanitizeDecimal(event.target.value) })}
                className="max-w-24"
              />
              <span aria-hidden="true" className="text-base font-medium text-muted-foreground">
                in
              </span>
            </div>
          )}
        </Field>
      )}

      <div className="flex flex-col gap-1.5">
        <span id={sexId} className="text-base font-medium">
          Sex (optional)
        </span>
        <Segmented aria-labelledby={sexId} wrap="row" value={draft.sex} options={SEX_OPTIONS} onChange={(sex) => set({ sex })} />
        <p className="text-sm text-muted-foreground">Only used for the calorie estimate. Without it, Mirror uses a middle value and a higher minimum.</p>
      </div>

      <Field label="Birth year (optional)" hint="Only used for the calorie estimate." error={errors.birthYear}>
        {(control) => (
          <TextInput
            {...control}
            inputMode="numeric"
            autoComplete="off"
            maxLength={4}
            placeholder="1990"
            value={draft.birthYear}
            onChange={(event) => set({ birthYear: event.target.value.replace(/\D/g, '').slice(0, 4) })}
            className="max-w-32"
          />
        )}
      </Field>

      <div className="flex flex-col gap-1.5">
        <span id={activityId} className="text-base font-medium">
          How active are you?
        </span>
        <ChoiceList aria-labelledby={activityId} value={draft.pal} options={ACTIVITY_OPTIONS} onChange={(pal) => set({ pal })} />
      </div>

      {showAdult ? (
        <div className="flex flex-col gap-2 rounded-2xl border bg-muted/50 p-3.5">
          <label htmlFor={adultId} className="flex min-h-12 cursor-pointer items-start gap-3">
            <Checkbox id={adultId} checked={draft.adult} onCheckedChange={(adult) => set({ adult: adult === true })} className="mt-0.5 size-6 rounded-[6px] border-2 border-muted-foreground" />
            <span className="text-base font-semibold">I&apos;m 18 or older and not pregnant or breastfeeding</span>
          </label>
          {errors.adult ? (
            <p role="alert" className="text-sm font-medium">
              {errors.adult}
            </p>
          ) : null}
          <p className="text-sm text-muted-foreground">{DISCLAIMERS.wellness}</p>
        </div>
      ) : null}
    </div>
  )
}
