import { useEffect, useId, useRef, useState, type ChangeEvent } from 'react'
import { Camera, Image as ImageIcon, Sparkles, X, RotateCcw } from 'lucide-react'
import { SheetFrame } from '@/app/layout/SheetFrame'
import { closeSheet } from '@/app/sheets'
import { useAppState } from '@/app/state/useAppState'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { DayKey, MealSlot } from '@/db/types'
import { currentLogDate } from '@/features/diary/diaryStore'
import { defaultSlotFor } from '@/features/diary/nutrition'
import { useKeyboardInset } from '@/features/weight/useKeyboardInset'
import { isMediaError, resizeForAi, type ResizedImage } from '@/media'
import { AddFooter } from './AddFooter'
import { AiErrorPanel } from './AiErrorPanel'
import { errorAllowsRetry } from './errorCopy'
import { Analyzing } from './Analyzing'
import { DraftEditor } from './DraftEditor'
import { useKeepFieldVisible, useStageFocus } from './focus'
import { formatRange } from './format'
import { NoKeyPrompt } from './NoKeyPrompt'
import { Notice } from './Notice'
import { ResultOptions, dayPhrase } from './MealOptions'
import { openManualEntry } from './manualEntry'
import { clearPending, loadPending, savePending } from './pending'
import { RestoredNote } from './RestoredNote'
import { estimate, goToAiSettings, useReadiness } from './runtime'
import { useAddToDay } from './useAddToDay'
import { useEstimateFlow } from './useEstimateFlow'
import { useObjectUrl } from './useObjectUrl'

const HINT_MAX = 120

interface PickedPhoto {
  /** The resized, metadata-free JPEG: what is sent, shown, and (if asked) shrunk into the thumbnail. */
  resized: ResizedImage
}

/** Photo flow (REPORT §8.4): take or choose -> preview + hint -> analyze -> editable draft -> add. */
export function PhotoSheet({ date, slot }: { date?: DayKey; slot?: MealSlot }) {
  const app = useAppState()
  const readiness = useReadiness()
  const inset = useKeyboardInset()
  const keepVisible = useKeepFieldVisible(inset)
  const takeId = useId()
  const pickId = useId()
  const hintId = useId()
  // Work left behind by an earlier visit (a trip to AI settings, a dismissed sheet) comes back.
  const [restored] = useState(() => loadPending('photo'))
  const flow = useEstimateFlow(restored?.outcome ? { outcome: restored.outcome, edits: restored.edits ?? {}, correction: restored.correction ?? '' } : null)
  const [photo, setPhoto] = useState<PickedPhoto | null>(restored?.photo ?? null)
  const [mediaError, setMediaError] = useState<string | null>(null)
  const [preparing, setPreparing] = useState(false)
  const [hint, setHint] = useState(restored?.hint ?? '')
  const [showRestored, setShowRestored] = useState(restored !== null)
  const alive = useRef(true)
  const pickSeq = useRef(0)
  const photoUrl = useObjectUrl(photo?.resized.blob)

  // Opened from the FAB while the Log tab is on another day: add to the day on screen (SearchSheet does the same).
  const [day] = useState<DayKey | undefined>(() => date ?? currentLogDate())
  const targetDate = day ?? app.today
  const add = useAddToDay({
    draft: flow.draft,
    edits: flow.edits,
    date: targetDate,
    initialSlot: slot ?? restored?.slot ?? defaultSlotFor(new Date()),
    photo: photo?.resized.blob ?? null,
    onAdded: () => clearPending('photo', { final: true }),
  })

  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  useEffect(() => {
    savePending('photo', {
      ...(photo ? { photo: { resized: photo.resized } } : {}),
      ...(hint ? { hint } : {}),
      slot: add.slot,
      ...(flow.outcome ? { outcome: flow.outcome, edits: flow.edits } : {}),
      ...(flow.correction ? { correction: flow.correction } : {}),
    })
  }, [photo, hint, add.slot, flow.outcome, flow.edits, flow.correction])

  const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = '' // so choosing the same photo again still fires
    if (!file) return
    const mine = ++pickSeq.current
    setMediaError(null)
    setPreparing(true)
    try {
      const resized = await resizeForAi(file)
      // The sheet closed, or a newer pick replaced this one, while the photo was being resized.
      if (!alive.current || mine !== pickSeq.current) return
      setPhoto({ resized })
      setShowRestored(false)
      // A different photo makes the old estimate (if we came back to the input) meaningless.
      flow.backToInput()
    } catch (error) {
      if (!alive.current || mine !== pickSeq.current) return
      // HEIC and friends carry their own plain-language message (src/media/errors.ts).
      setMediaError(isMediaError(error) ? error.message : "That photo couldn't be opened. Try taking it again.")
    } finally {
      if (alive.current && mine === pickSeq.current) setPreparing(false)
    }
  }

  const analyze = () => {
    if (!photo) return
    const image = photo.resized.blob
    const trimmed = hint.trim()
    setShowRestored(false)
    flow.analyze((signal) => estimate('photo', { image, ...(trimmed ? { hint: trimmed } : {}) }, signal))
  }

  const startFresh = () => {
    clearPending('photo')
    flow.backToInput()
    setPhoto(null)
    setHint('')
    setShowRestored(false)
  }
  const tryAnotherPhoto = () => {
    flow.backToInput()
    setPhoto(null)
    setShowRestored(false)
  }
  const manual = () => openManualEntry({ date: day, slot: add.slot })
  const settings = () => goToAiSettings(closeSheet)
  const stage = flow.stage.kind
  const stageRef = useStageFocus<HTMLDivElement>(stage)

  const restoredWhat = flow.outcome ? 'your estimate' : photo ? 'your photo' : 'what you entered'

  const preview = photoUrl ? (
    <div className="flex items-center gap-3">
      <img src={photoUrl} alt="Your meal photo" className="size-[96px] shrink-0 rounded-2xl object-cover" />
      <div className="min-w-0 text-sm text-muted-foreground">
        <p className="font-medium text-foreground">Photo ready</p>
        <p>Resized on this phone. Location and camera details are removed before it is sent.</p>
      </div>
    </div>
  ) : null

  const fileInputs = (
    <>
      <input id={takeId} type="file" accept="image/*" capture="environment" className="sr-only" data-testid="photo-take-input" onChange={(event) => void onFile(event)} />
      <input id={pickId} type="file" accept="image/*" className="sr-only" data-testid="photo-pick-input" onChange={(event) => void onFile(event)} />
    </>
  )

  // ---- states ----

  if (readiness.loading || app.profile === null) {
    return (
      <SheetFrame title="Photo estimate">
        <div className="flex flex-col gap-3 py-2" aria-busy="true" aria-label="Loading">
          <div className="h-14 animate-pulse rounded-full bg-muted" />
          <div className="h-14 animate-pulse rounded-full bg-muted" />
        </div>
      </SheetFrame>
    )
  }

  if (readiness.providers.length === 0) {
    return (
      <SheetFrame title="Photo estimate" description="Snap a meal and get an editable estimate.">
        {restored?.photo || restored?.outcome ? (
          <div className="pt-2">
            <Notice icon={Camera}>Your photo is kept while you set this up. Turn a provider on and come back.</Notice>
          </div>
        ) : null}
        <NoKeyPrompt mode="photo" idleWithKey={readiness.idleWithKey} {...(day ? { date: day } : {})} {...(slot ? { slot } : {})} />
      </SheetFrame>
    )
  }

  if (stage === 'analyzing') {
    return (
      <SheetFrame
        title="Reading your photo"
        description="This usually takes a few seconds."
        footer={
          <Button variant="outline" size="lg" className="w-full" onClick={flow.cancel}>
            <X aria-hidden="true" />
            Cancel
          </Button>
        }
      >
        <Analyzing ref={stageRef} preview={preview} label="Working out what is on the plate…" />
      </SheetFrame>
    )
  }

  if (stage === 'draft' && flow.outcome) {
    const range = flow.draft ? formatRange(flow.outcome.draft.totals.kcalLow, flow.outcome.draft.totals.kcalHigh) : ''
    const footer = (
      <AddFooter add={add} busy={flow.busy !== null} inset={inset} unsentCorrection={flow.correction.trim() !== '' && flow.busy === null} onUpdateCorrection={() => flow.refine()} />
    )
    return (
      <SheetFrame title="Your meal" description={`For ${dayPhrase(targetDate, app.today)}. Adjust anything that looks off.`} footer={footer}>
        <div className="flex flex-col gap-5 pt-2 pb-2" onFocusCapture={keepVisible.onFocusCapture}>
          <div ref={stageRef} tabIndex={-1} className="sr-only" data-testid="draft-ready">
            Your estimate is ready: about {range} kcal. Review the items below.
          </div>
          {showRestored ? <RestoredNote what={restoredWhat} onStartFresh={startFresh} /> : null}
          <DraftEditor
            outcome={flow.outcome}
            edits={flow.edits}
            onEdits={flow.setEdits}
            photo
            photoUrl={photoUrl}
            busy={flow.busy}
            followUpError={flow.followUpError}
            onDismissFollowUpError={flow.clearFollowUpError}
            onRetryFollowUp={flow.retryFollowUp}
            notice={flow.notice}
            correction={flow.correction}
            onCorrection={flow.setCorrection}
            onRefine={() => flow.refine()}
            onFindMissed={() => photo && flow.findMissed({ image: photo.resized.blob, hint: hint.trim() })}
            onReanalyze={() => photo && flow.reanalyze({ image: photo.resized.blob, hint: hint.trim() })}
            readyCount={readiness.providers.length}
            onOpenSettings={settings}
            onManual={manual}
            onStartOver={tryAnotherPhoto}
            startOverLabel="Try another photo"
          />
          <ResultOptions
            slot={add.slot}
            onSlot={add.setSlot}
            thumb={{ checked: add.keepThumb, onChange: add.setKeepThumb }}
            saveMeal={{ checked: add.saveMeal, onChange: add.setSaveMeal, name: add.mealName, onName: add.setMealName }}
            disabled={add.adding}
          />
          <Button
            variant="ghost"
            className="justify-start text-left"
            onClick={() => {
              flow.backToInput()
              setShowRestored(false)
            }}
          >
            <RotateCcw aria-hidden="true" />
            Start over with this photo
          </Button>
        </div>
      </SheetFrame>
    )
  }

  // input + error: the photo and hint stay put through any failure.
  const failure = flow.stage.kind === 'error' ? flow.stage.error : null
  const retryHelps = failure ? errorAllowsRetry(failure) : true
  const analyzeFooter = photo ? (
    <div className="flex flex-col gap-2" style={{ marginBottom: inset }}>
      {/* When trying again cannot help (a used-up day, a rejected key), the panel's next step is the main one. */}
      <Button size="lg" variant={retryHelps ? 'default' : 'outline'} className="min-h-[56px] w-full text-lg font-bold" onClick={analyze} disabled={preparing}>
        <Sparkles aria-hidden="true" />
        {stage === 'error' ? 'Analyze again' : 'Analyze'}
      </Button>
    </div>
  ) : undefined

  return (
    <SheetFrame title="Photo estimate" description="Snap or choose a meal. You can fix anything before it is added." footer={analyzeFooter}>
      {fileInputs}
      <div className="flex flex-col gap-5 pt-2 pb-2" onFocusCapture={keepVisible.onFocusCapture}>
        {stage !== 'error' ? (
          <div ref={stageRef} tabIndex={-1} className="sr-only">
            {photo ? 'Photo ready. Add a hint if you like, then choose Analyze.' : 'Choose a photo, or enter the meal yourself.'}
          </div>
        ) : null}

        {showRestored && (photo || hint) ? <RestoredNote what={restoredWhat} onStartFresh={startFresh} /> : null}

        {mediaError ? <Notice icon={ImageIcon} tone="warm" alert>{mediaError}</Notice> : null}

        {stage === 'error' && failure ? (
          <AiErrorPanel
            ref={stageRef}
            error={failure}
            readyCount={readiness.providers.length}
            customLabel={readiness.customLabel}
            onRetry={analyze}
            onOpenSettings={settings}
            onManual={manual}
            retryLabel="Try again"
          />
        ) : null}

        {photo ? (
          <>
            <div className="flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-[12px]">
              {photoUrl ? <img src={photoUrl} alt="Your meal photo" className="size-[96px] shrink-0 rounded-xl object-cover" /> : <div className="size-[96px] shrink-0 rounded-xl bg-muted" />}
              <div className="flex min-w-0 flex-col gap-1.5">
                <label
                  htmlFor={takeId}
                  className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border bg-card px-[16px] text-base font-medium outline-none select-none has-focus-visible:ring-3 has-focus-visible:ring-ring/60 active:bg-muted"
                >
                  <Camera aria-hidden="true" className="size-5" />
                  Retake
                </label>
                <label
                  htmlFor={pickId}
                  className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border bg-card px-[16px] text-base font-medium outline-none select-none has-focus-visible:ring-3 has-focus-visible:ring-ring/60 active:bg-muted"
                >
                  <ImageIcon aria-hidden="true" className="size-5" />
                  Choose another
                </label>
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor={hintId} className="text-base font-medium">
                A hint, if it helps <span className="font-normal text-muted-foreground">(optional)</span>
              </label>
              <Input
                id={hintId}
                value={hint}
                maxLength={HINT_MAX}
                placeholder="small side plate, Thai, no rice"
                enterKeyHint="done"
                autoComplete="off"
                onChange={(event) => setHint(event.target.value)}
                className="h-12 rounded-xl px-3"
              />
              <p className="text-sm text-muted-foreground">Cuisine and portion words make the guess noticeably better.</p>
            </div>
          </>
        ) : (
          <div className="flex flex-col gap-3">
            <label
              htmlFor={takeId}
              className="flex min-h-16 cursor-pointer items-center justify-center gap-3 rounded-full bg-primary px-6 text-lg font-bold text-primary-foreground outline-none select-none has-focus-visible:ring-3 has-focus-visible:ring-ring/60 active:translate-y-px"
            >
              <Camera aria-hidden="true" className="size-6" />
              {preparing ? 'Preparing photo…' : 'Take photo'}
            </label>
            <label
              htmlFor={pickId}
              className="flex min-h-16 cursor-pointer items-center justify-center gap-3 rounded-full border bg-card px-6 text-lg font-bold outline-none select-none has-focus-visible:ring-3 has-focus-visible:ring-ring/60 active:bg-muted"
            >
              <ImageIcon aria-hidden="true" className="size-6" />
              Choose from library
            </label>
            <p className="px-1 text-sm text-muted-foreground">
              Only the resized photo is sent to the AI service you set up, nothing else. Your weight, goals and avatar stay on this phone.
            </p>
            <Button variant="ghost" className="self-start" onClick={manual}>
              Enter it myself instead
            </Button>
          </div>
        )}
      </div>
    </SheetFrame>
  )
}
