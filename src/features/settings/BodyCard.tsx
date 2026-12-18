import { useState } from 'react'
import { Ruler } from 'lucide-react'
import { toast } from 'sonner'
import type { AppState } from '@/app/state/useAppState'
import { Button } from '@/components/ui/button'
import { profileRepo } from '@/db'
import type { Profile } from '@/db/types'
import { formatHeight } from '@/domain'
import { friendlyError } from '@/features/weight/friendlyError'
import { BodyFields } from './BodyFields'
import { checkBody, draftFromProfile, type BodyDraft, type BodyErrors } from './bodyForm'
import { Field, NativeSelect, SwitchRow } from './fields'
import { nearestActivity } from './activity'
import { SettingsCard, SummaryRow } from './SettingsCard'

const CUTOFF_HOURS = [0, 1, 2, 3, 4, 5, 6] as const
const hourLabel = (hour: number): string => (hour === 0 ? 'Midnight (no late-night rule)' : `${hour}:00 AM`)

function BodyEditor({ profile, today, onDone }: { profile: Profile; today: string; onDone(): void }) {
  const [draft, setDraft] = useState<BodyDraft>(() => draftFromProfile(profile))
  const [errors, setErrors] = useState<BodyErrors>({})
  const [saving, setSaving] = useState(false)

  const save = async () => {
    const checked = checkBody({ ...draft, adult: profile.adultConfirmed }, today, { requireAdult: false })
    if (!checked.ok) {
      setErrors(checked.errors)
      return
    }
    setSaving(true)
    try {
      // adultConfirmed is deliberately not part of this form: it is confirmed once, in onboarding.
      const { adultConfirmed: _kept, ...patch } = checked.patch
      await profileRepo.save(patch)
      toast.success('Saved')
      onDone()
    } catch (err) {
      toast.error(friendlyError(err))
      setSaving(false)
    }
  }

  return (
    <div className="flex flex-col gap-4 border-t pt-4">
      <BodyFields
        draft={draft}
        onChange={(next) => {
          setDraft(next)
          if (Object.keys(errors).length > 0) setErrors({})
        }}
        errors={errors}
      />
      <div className="flex gap-2">
        <Button size="lg" className="flex-1" onClick={save} disabled={saving}>
          {saving ? 'Saving…' : 'Save'}
        </Button>
        <Button size="lg" variant="outline" onClick={onDone} disabled={saving}>
          Cancel
        </Button>
      </div>
    </div>
  )
}

/** Body & units: height, units, sex, birth year, activity (edited together), then the quick switches. */
export function BodyCard({ app }: { app: AppState }) {
  const { profile, today } = app
  const [editing, setEditing] = useState(false)
  if (!profile) return null

  const patch = (change: Parameters<typeof profileRepo.save>[0]) => {
    profileRepo.save(change).catch((err: unknown) => toast.error(friendlyError(err)))
  }

  return (
    <SettingsCard id="body" icon={Ruler} title="Body & units">
      {editing ? (
        <BodyEditor profile={profile} today={today} onDone={() => setEditing(false)} />
      ) : (
        <>
          <dl>
            <SummaryRow label="Units">{profile.unitsPref === 'imperial' ? 'Imperial (lb, ft)' : 'Metric (kg, cm)'}</SummaryRow>
            <SummaryRow label="Height">{formatHeight(profile.heightCm, profile.unitsPref)}</SummaryRow>
            <SummaryRow label="Sex">{profile.sex === 'female' ? 'Female' : profile.sex === 'male' ? 'Male' : 'Not set'}</SummaryRow>
            <SummaryRow label="Birth year">{profile.birthYear ?? 'Not set'}</SummaryRow>
            <SummaryRow label="Activity">{nearestActivity(profile.pal).label}</SummaryRow>
          </dl>
          <div>
            <Button variant="outline" onClick={() => setEditing(true)}>
              Edit body details
            </Button>
          </div>
        </>
      )}

      <Field label="Day starts at" hint="Weigh-ins and meals logged before this hour count as the day before.">
        {(control) => (
          <NativeSelect {...control} value={String(profile.dayCutoffHour)} onChange={(event) => patch({ dayCutoffHour: Number(event.target.value) })}>
            {CUTOFF_HOURS.map((hour) => (
              <option key={hour} value={hour}>
                {hourLabel(hour)}
              </option>
            ))}
          </NativeSelect>
        )}
      </Field>

      <SwitchRow
        label="Asian BMI cut-offs"
        description="Uses 23 and 27.5 instead of 25 and 30, as the WHO suggests for some backgrounds."
        checked={profile.ethnicityCutoffs}
        onChange={(ethnicityCutoffs) => patch({ ethnicityCutoffs })}
      />
    </SettingsCard>
  )
}

