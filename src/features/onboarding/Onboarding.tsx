import { useEffect, useMemo, useRef, useState, type FocusEvent } from 'react'
import { ArrowLeft, KeyRound, Palette, Ruler, Upload } from 'lucide-react'
import { openSheet, type AvatarEditorTab } from '@/app/sheets'
import { AvatarView, DEFAULT_AVATAR_LOOK } from '@/avatar'
import { NumberField } from '@/components/NumberField'
import { Button } from '@/components/ui/button'
import { SETTING_KEYS, profileRepo, setSetting, useProfileState } from '@/db'
import type { DayKey, Profile } from '@/db/types'
import { CALIBRATING_HINT, DISCLAIMERS, UNDERWEIGHT_BMI, WEIGHT_KG_MAX, WEIGHT_KG_MIN, bmiOf, toDayKey, toDisplayWeight } from '@/domain'
import { BodyFields } from '@/features/settings/BodyFields'
import { checkBody, defaultUnitsForLocale, draftFromProfile, heightCmOf, type BodyDraft, type BodyErrors } from '@/features/settings/bodyForm'
import { Field, TextInput } from '@/features/settings/fields'
import { useRestoreBackup } from '@/features/settings/RestoreBackup'
import { GoalFields } from '@/features/settings/GoalFields'
import { checkGoal, previewTarget } from '@/features/settings/goalForm'
import { UnderweightPrompt } from '@/features/settings/UnderweightPrompt'
import { friendlyError } from '@/features/weight/friendlyError'
import { useKeyboardInset } from '@/features/weight/useKeyboardInset'
import { draftKg, switchUnits, unitLabel, weightText, type WeightDraft } from '@/features/weight/weighInMath'
import { isStandalone } from '@/lib/displayMode'
import { useDisplayMode } from '@/lib/useMedia'
import { useNow } from '@/lib/useNow'
import { cn } from '@/lib/utils'
import { InstallGate } from './InstallGate'
import { finishOnboarding } from './onboardingFlow'

const GATE_SKIPPED_KEY = 'mirror:install-gate-skipped'
const STEP_TITLES = ['About you', 'Your weight and goal', 'Meet your avatar'] as const

const readGateSkipped = (): boolean => {
  try {
    return sessionStorage.getItem(GATE_SKIPPED_KEY) === '1'
  } catch {
    return false
  }
}

function Progress({ step }: { step: number }) {
  return (
    <div className="flex items-center gap-3">
      <ol aria-label="Progress" className="flex items-center gap-2">
        {STEP_TITLES.map((title, index) => (
          <li
            key={title}
            aria-current={index === step ? 'step' : undefined}
            className={cn('h-2.5 rounded-full transition-all motion-reduce:transition-none', index === step ? 'w-8 bg-brand-ink' : index < step ? 'w-2.5 bg-brand-ink/60' : 'w-2.5 bg-muted-foreground/30')}
          >
            <span className="sr-only">
              {title}
              {index === step ? ' (current step)' : index < step ? ' (done)' : ''}
            </span>
          </li>
        ))}
      </ol>
      <p className="metric text-sm text-muted-foreground">
        Step {step + 1} of {STEP_TITLES.length}
      </p>
    </div>
  )
}

interface FlowProps {
  initial: Profile | null
}

function OnboardingFlow({ initial }: FlowProps) {
  const now = useNow()
  const today: DayKey = toDayKey(now)
  const standalone = isStandalone()
  const inset = useKeyboardInset()
  const headingRef = useRef<HTMLHeadingElement>(null)

  const [step, setStep] = useState(0)
  const [body, setBody] = useState<BodyDraft>(() => draftFromProfile(initial, defaultUnitsForLocale(typeof navigator === 'undefined' ? undefined : navigator.language)))
  const [name, setName] = useState(initial?.displayName ?? '')
  const [errors, setErrors] = useState<BodyErrors>({})
  const [weight, setWeight] = useState<WeightDraft>({ text: '', units: body.units, exactKg: null })
  const [goal, setGoal] = useState<WeightDraft>({ text: '', units: body.units, exactKg: null })
  const [targetDate, setTargetDate] = useState<DayKey | ''>('')
  const [attempted, setAttempted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  // A new phone starts here: restoring a backup skips the questions the backup already answers.
  const restore = useRestoreBackup({
    onRestored: async () => {
      // A backup made before setup finished has no done flag; with a profile in it, the app is ready to open.
      if (await profileRepo.get()) await setSetting(SETTING_KEYS.onboardingDone, true)
    },
  })

  // New step = new page for a screen reader: scroll to the top and put focus on the heading.
  useEffect(() => {
    window.scrollTo?.(0, 0)
    headingRef.current?.focus({ preventScroll: true })
  }, [step])

  // iOS leaves a focused field under the keyboard; once the keyboard has animated in, bring it back.
  const keepFieldVisible = (event: FocusEvent<HTMLDivElement>) => {
    const el = event.target
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement)) return
    window.setTimeout(() => {
      if (el.isConnected) el.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
    }, 320)
  }

  const heightCm = heightCmOf(body)
  const currentKg = draftKg(weight)
  const goalCheck = useMemo(
    () => (heightCm === null ? { targetKg: null, error: null, dateError: null } : checkGoal({ goal, heightCm, targetDate, today })),
    [goal, heightCm, targetDate, today],
  )
  const goalTyped = goal.text.trim() !== ''
  const dateWithoutGoal = targetDate !== '' && !goalTyped
  const preview = useMemo(() => {
    if (currentKg === null || goalCheck.targetKg === null || heightCm === null || goalCheck.dateError) return null
    const checked = checkBody(body, today, { requireAdult: true })
    if (!checked.ok) return null
    return previewTarget({ currentKg, goalKg: goalCheck.targetKg, targetDate, today, adult: true, heightCm, sex: checked.patch.sex, birthYear: checked.patch.birthYear, pal: checked.patch.pal })
  }, [body, currentKg, goalCheck, heightCm, targetDate, today])

  const lowBmi = currentKg !== null && heightCm !== null && bmiOf(currentKg, heightCm) < UNDERWEIGHT_BMI
  const weightRange = `${Math.ceil(toDisplayWeight(WEIGHT_KG_MIN, weight.units))} and ${Math.floor(toDisplayWeight(WEIGHT_KG_MAX, weight.units))} ${unitLabel(weight.units)}`

  const next = () => {
    if (step === 0) {
      const checked = checkBody(body, today, { requireAdult: true })
      if (!checked.ok) {
        setErrors(checked.errors)
        return
      }
      setErrors({})
      // The units may have changed since the weight and goal were typed; keep what they mean.
      setWeight((w) => switchUnits(w, body.units))
      setGoal((g) => switchUnits(g, body.units))
      setStep(1)
      return
    }
    if (step === 1) {
      setAttempted(true)
      if (currentKg === null) return
      if (goalCheck.error || goalCheck.dateError || dateWithoutGoal) return
      setStep(2)
    }
  }

  /** Finishes setup; with `editor` it then opens the avatar editor on that tab (the editor needs the saved profile). */
  const finish = async (editor: false | AvatarEditorTab) => {
    const checked = checkBody(body, today, { requireAdult: true })
    if (!checked.ok || currentKg === null || saving) return
    setSaving(true)
    setSaveError(null)
    try {
      await finishOnboarding(
        {
          profile: checked.patch,
          displayName: name.trim() === '' ? null : name.trim(),
          today,
          currentKg,
          goal: goalCheck.targetKg === null ? null : { targetKg: goalCheck.targetKg, targetDate: targetDate || null },
        },
        { standalone },
      )
      if (editor) openSheet({ kind: 'avatar-editor', tab: editor })
    } catch (err) {
      setSaveError(friendlyError(err))
      setSaving(false)
    }
  }

  const previewBmi = currentKg !== null && heightCm !== null ? bmiOf(currentKg, heightCm) : Number.NaN
  const units = body.units
  const weightError = attempted && currentKg === null ? `Enter a weight between ${weightRange}.` : undefined

  return (
    <div onFocusCapture={keepFieldVisible} className="mx-auto flex min-h-dvh w-full max-w-lg flex-col px-[20px] pt-[calc(var(--safe-top)+1.25rem)]">
      <header className="flex flex-col gap-3">
        <Progress step={step} />
        <h1 ref={headingRef} tabIndex={-1} className="font-display text-[2rem] leading-tight font-extrabold tracking-tight outline-none">
          {step === 0 ? 'A little about you' : step === 1 ? 'Your weight and goal' : 'Meet your avatar'}
        </h1>
        <p className="text-lg text-muted-foreground">
          {step === 0
            ? 'This sets up your estimates. It all stays on this phone.'
            : step === 1
              ? 'Your first weigh-in starts your trend. A goal is optional, and you can add one any time.'
              : 'It starts out neutral and slowly follows your trend.'}
        </p>
        {step === 0 ? (
          <div>
            <Button variant="outline" size="lg" onClick={restore.choose} disabled={restore.restoring} className="min-h-12">
              <Upload aria-hidden="true" />
              Restore from a backup
            </Button>
            <p className="mt-1.5 text-sm text-muted-foreground">Moving to this phone? Pick the backup file you saved and skip setup.</p>
          </div>
        ) : null}
        {restore.portals}
      </header>

      <div className="flex-1 py-6">
        {step === 0 ? (
          <div className="flex flex-col gap-5">
            <Field label="What should we call you? (optional)">
              {(control) => <TextInput {...control} autoComplete="given-name" maxLength={40} value={name} onChange={(event) => setName(event.target.value)} />}
            </Field>
            <BodyFields
              draft={body}
              onChange={(draft) => {
                setBody(draft)
                if (Object.keys(errors).length > 0) setErrors({})
              }}
              errors={errors}
              showAdult
            />
          </div>
        ) : null}

        {step === 1 ? (
          <div className="flex flex-col gap-6">
            <NumberField
              label="Your weight today"
              unit={unitLabel(units)}
              value={weight.text}
              step={0.1}
              seed={units === 'imperial' ? 150 : 70}
              min={Math.ceil(toDisplayWeight(WEIGHT_KG_MIN, units))}
              max={Math.floor(toDisplayWeight(WEIGHT_KG_MAX, units))}
              invalid={weightError !== undefined}
              hint={weightError ?? 'Weigh yourself, then type it in. This is your first entry.'}
              onChange={(text) => setWeight({ text, units, exactKg: null })}
            />
            {lowBmi ? <UnderweightPrompt /> : null}
            <GoalFields
              units={units}
              goalText={goal.text}
              onGoalText={(text) => setGoal({ text, units, exactKg: null })}
              targetDate={targetDate}
              onTargetDate={setTargetDate}
              today={today}
              check={dateWithoutGoal && attempted ? { ...goalCheck, error: 'Add a goal weight to go with that date, or clear the date.' } : goalCheck}
              preview={preview}
              currentKg={currentKg}
            />
          </div>
        ) : null}

        {step === 2 ? (
          <div className="flex flex-col items-center gap-5 text-center">
            <div className="flex h-[min(46dvh,22rem)] w-full items-end justify-center rounded-3xl bg-[linear-gradient(to_bottom,var(--hero-from),var(--hero-via)_55%,var(--hero-to))] p-4">
              <AvatarView bmi={previewBmi} m={0} look={DEFAULT_AVATAR_LOOK} height="100%" title="Your avatar, standing neutral" />
            </div>
            <p className="text-lg font-semibold">You can change the look any time.</p>
            <div className="flex flex-col items-center gap-1">
              <Button variant="outline" size="lg" onClick={() => finish('body')} disabled={saving} className="min-h-12">
                <Ruler aria-hidden="true" />
                Adjust body shape
              </Button>
              <p className="text-sm text-muted-foreground">Height, shoulders, hips. Finishes setup, then opens the editor.</p>
            </div>
            <p className="text-base text-muted-foreground">{CALIBRATING_HINT(1)}</p>
            <ul className="flex w-full flex-col gap-2 text-left" aria-label="Good to know">
              <li className="flex items-start gap-3 rounded-2xl border bg-card p-3.5">
                <KeyRound aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-brand-ink" />
                <span className="text-base">
                  <span className="font-semibold">Photo logging is optional.</span> You can add a free AI key later in <span className="font-semibold">You</span>.
                </span>
              </li>
              <li className="flex items-start gap-3 rounded-2xl border bg-card p-3.5">
                <Palette aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-brand-ink" />
                <span className="text-base">{DISCLAIMERS.avatar}</span>
              </li>
            </ul>
            {saveError ? (
              <p role="alert" className="w-full rounded-2xl border bg-muted/60 p-3 text-left text-base font-medium">
                {saveError}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>

      <div
        className="sticky bottom-0 -mx-[20px] flex flex-col gap-2 border-t bg-background px-[20px] pt-3 pb-[calc(var(--safe-bottom)+0.75rem)]"
        style={{ bottom: inset }}
      >
        {step < 2 ? (
          <div className="flex gap-2">
            {step > 0 ? (
              <Button variant="outline" size="lg" onClick={() => setStep(step - 1)} className="min-h-[56px] px-5">
                <ArrowLeft aria-hidden="true" />
                Back
              </Button>
            ) : null}
            <Button size="lg" className="min-h-[56px] flex-1 text-lg font-bold" onClick={next}>
              Next
            </Button>
          </div>
        ) : (
          <>
            <Button size="lg" className="min-h-[56px] w-full text-lg font-bold" onClick={() => finish(false)} disabled={saving}>
              {saving ? 'Setting up…' : saveError ? 'Try again' : 'Start tracking'}
            </Button>
            <div className="flex gap-2">
              <Button variant="outline" size="lg" onClick={() => setStep(1)} disabled={saving} className="min-h-[48px] px-5">
                <ArrowLeft aria-hidden="true" />
                Back
              </Button>
              <Button variant="ghost" size="lg" onClick={() => finish('look')} disabled={saving} className="min-h-[48px] flex-1">
                Start and edit my look
              </Button>
            </div>
          </>
        )}
        {step === 1 && currentKg !== null ? <span className="sr-only">Your weight is {weightText(currentKg, units)} {unitLabel(units)}</span> : null}
      </div>
    </div>
  )
}

/** First run (REPORT §8.1, §17.4 D3): install gate in a browser tab, then three short steps. */
export function Onboarding() {
  const mode = useDisplayMode()
  const profile = useProfileState()
  const [gateSkipped, setGateSkipped] = useState(readGateSkipped)

  if (mode === 'browser' && !gateSkipped) {
    return (
      <InstallGate
        onContinue={() => {
          try {
            sessionStorage.setItem(GATE_SKIPPED_KEY, '1')
          } catch {
            // Private mode: the choice just isn't remembered across a reload.
          }
          setGateSkipped(true)
        }}
      />
    )
  }
  if (profile.loading) return <div className="min-h-dvh" aria-busy="true" />
  return <OnboardingFlow initial={profile.data} />
}
