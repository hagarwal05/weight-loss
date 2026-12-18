import { useEffect, useId, useState } from 'react'
import { MessageSquareText, RotateCcw, Sparkles, X } from 'lucide-react'
import { SheetFrame } from '@/app/layout/SheetFrame'
import { closeSheet } from '@/app/sheets'
import { useAppState } from '@/app/state/useAppState'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import type { DayKey, MealSlot } from '@/db/types'
import { currentLogDate } from '@/features/diary/diaryStore'
import { defaultSlotFor } from '@/features/diary/nutrition'
import { useKeyboardInset } from '@/features/weight/useKeyboardInset'
import { AddFooter } from './AddFooter'
import { AiErrorPanel } from './AiErrorPanel'
import { Analyzing } from './Analyzing'
import { DraftEditor } from './DraftEditor'
import { errorAllowsRetry } from './errorCopy'
import { useKeepFieldVisible, useStageFocus } from './focus'
import { formatRange } from './format'
import { NoKeyPrompt } from './NoKeyPrompt'
import { Notice } from './Notice'
import { ResultOptions, SlotPicker, dayPhrase } from './MealOptions'
import { openManualEntry } from './manualEntry'
import { clearPending, loadPending, savePending } from './pending'
import { RestoredNote } from './RestoredNote'
import { estimate, goToAiSettings, useReadiness } from './runtime'
import { useAddToDay } from './useAddToDay'
import { useEstimateFlow } from './useEstimateFlow'

const TEXT_MAX = 600

/** Describe flow: type what you ate -> analyze -> the same editable draft as the photo flow -> add. */
export function DescribeSheet({ date, slot }: { date?: DayKey; slot?: MealSlot }) {
  const app = useAppState()
  const readiness = useReadiness()
  const inset = useKeyboardInset()
  const keepVisible = useKeepFieldVisible(inset)
  const textId = useId()
  // What was typed (and any estimate) survives a trip to AI settings or an accidental dismiss.
  const [restored] = useState(() => loadPending('describe'))
  const flow = useEstimateFlow(restored?.outcome ? { outcome: restored.outcome, edits: restored.edits ?? {}, correction: restored.correction ?? '' } : null)
  const [text, setText] = useState(restored?.text ?? '')
  const [showRestored, setShowRestored] = useState(restored !== null)

  // Opened from the FAB while the Log tab is on another day: add to the day on screen (SearchSheet does the same).
  const [day] = useState<DayKey | undefined>(() => date ?? currentLogDate())
  const targetDate = day ?? app.today
  const add = useAddToDay({
    draft: flow.draft,
    edits: flow.edits,
    date: targetDate,
    initialSlot: slot ?? restored?.slot ?? defaultSlotFor(new Date()),
    onAdded: () => clearPending('describe', { final: true }),
  })
  const stage = flow.stage.kind
  const trimmed = text.trim()
  const stageRef = useStageFocus<HTMLDivElement>(stage)

  useEffect(() => {
    savePending('describe', {
      ...(text ? { text } : {}),
      slot: add.slot,
      ...(flow.outcome ? { outcome: flow.outcome, edits: flow.edits } : {}),
      ...(flow.correction ? { correction: flow.correction } : {}),
    })
  }, [text, add.slot, flow.outcome, flow.edits, flow.correction])

  const analyze = () => {
    if (!trimmed) return
    setShowRestored(false)
    flow.analyze((signal) => estimate('text', { text: trimmed }, signal))
  }
  const startFresh = () => {
    clearPending('describe')
    flow.backToInput()
    setText('')
    setShowRestored(false)
  }
  const manual = () => openManualEntry({ date: day, slot: add.slot })
  const settings = () => goToAiSettings(closeSheet)

  if (readiness.loading || app.profile === null) {
    return (
      <SheetFrame title="Describe a meal">
        <div className="flex flex-col gap-3 py-2" aria-busy="true" aria-label="Loading">
          <div className="h-28 animate-pulse rounded-2xl bg-muted" />
          <div className="h-14 animate-pulse rounded-full bg-muted" />
        </div>
      </SheetFrame>
    )
  }

  if (readiness.providers.length === 0) {
    return (
      <SheetFrame title="Describe a meal" description="Type what you ate and get an editable estimate.">
        {restored?.text || restored?.outcome ? (
          <div className="pt-2">
            <Notice icon={MessageSquareText}>What you typed is kept while you set this up. Turn a provider on and come back.</Notice>
          </div>
        ) : null}
        <NoKeyPrompt mode="describe" idleWithKey={readiness.idleWithKey} {...(day ? { date: day } : {})} {...(slot ? { slot } : {})} />
      </SheetFrame>
    )
  }

  if (stage === 'analyzing') {
    return (
      <SheetFrame
        title="Working it out"
        description="This usually takes a few seconds."
        footer={
          <Button variant="outline" size="lg" className="w-full" onClick={flow.cancel}>
            <X aria-hidden="true" />
            Cancel
          </Button>
        }
      >
        <Analyzing
          ref={stageRef}
          label="Estimating what you described…"
          preview={<p className="rounded-2xl border bg-card p-[16px] text-base whitespace-pre-wrap">{trimmed}</p>}
        />
      </SheetFrame>
    )
  }

  if (stage === 'draft' && flow.outcome) {
    const range = formatRange(flow.outcome.draft.totals.kcalLow, flow.outcome.draft.totals.kcalHigh)
    const footer = (
      <AddFooter add={add} busy={flow.busy !== null} inset={inset} unsentCorrection={flow.correction.trim() !== '' && flow.busy === null} onUpdateCorrection={() => flow.refine()} />
    )
    return (
      <SheetFrame title="Your meal" description={`For ${dayPhrase(targetDate, app.today)}. Adjust anything that looks off.`} footer={footer}>
        <div className="flex flex-col gap-5 pt-2 pb-2" onFocusCapture={keepVisible.onFocusCapture}>
          <div ref={stageRef} tabIndex={-1} className="sr-only" data-testid="draft-ready">
            Your estimate is ready: about {range} kcal. Review the items below.
          </div>
          {showRestored ? <RestoredNote what="your estimate" onStartFresh={startFresh} /> : null}
          <p className="rounded-2xl border bg-card p-[16px] text-base text-muted-foreground whitespace-pre-wrap">&ldquo;{trimmed}&rdquo;</p>
          <DraftEditor
            outcome={flow.outcome}
            edits={flow.edits}
            onEdits={flow.setEdits}
            busy={flow.busy}
            followUpError={flow.followUpError}
            onDismissFollowUpError={flow.clearFollowUpError}
            onRetryFollowUp={flow.retryFollowUp}
            notice={flow.notice}
            correction={flow.correction}
            onCorrection={flow.setCorrection}
            onRefine={() => flow.refine()}
            onFindMissed={() => undefined}
            onReanalyze={() => undefined}
            readyCount={readiness.providers.length}
            onOpenSettings={settings}
            onManual={manual}
            onStartOver={flow.backToInput}
            startOverLabel="Edit my description"
          />
          <ResultOptions
            slot={add.slot}
            onSlot={add.setSlot}
            saveMeal={{ checked: add.saveMeal, onChange: add.setSaveMeal, name: add.mealName, onName: add.setMealName }}
            disabled={add.adding}
          />
          <Button variant="ghost" className="justify-start text-left" onClick={flow.backToInput}>
            <RotateCcw aria-hidden="true" />
            Edit my description
          </Button>
        </div>
      </SheetFrame>
    )
  }

  const failure = flow.stage.kind === 'error' ? flow.stage.error : null
  const retryHelps = failure ? errorAllowsRetry(failure) : true
  const footer = (
    <div className="flex flex-col gap-2" style={{ marginBottom: inset }}>
      <Button size="lg" variant={retryHelps ? 'default' : 'outline'} className="min-h-[56px] w-full text-lg font-bold" onClick={analyze} disabled={!trimmed}>
        <Sparkles aria-hidden="true" />
        {stage === 'error' ? 'Analyze again' : 'Analyze'}
      </Button>
    </div>
  )

  return (
    <SheetFrame title="Describe a meal" description="Type what you ate. You can fix anything before it is added." footer={footer}>
      <div className="flex flex-col gap-5 pt-2 pb-2" onFocusCapture={keepVisible.onFocusCapture}>
        {stage !== 'error' ? (
          <div ref={stageRef} tabIndex={-1} className="sr-only">
            {trimmed ? 'Ready to analyze.' : 'Type what you ate, or enter the meal yourself.'}
          </div>
        ) : null}
        {showRestored && text ? <RestoredNote what="what you typed" onStartFresh={startFresh} /> : null}
        {stage === 'error' && failure ? (
          <AiErrorPanel
            ref={stageRef}
            error={failure}
            readyCount={readiness.providers.length}
            customLabel={readiness.customLabel}
            onRetry={analyze}
            onOpenSettings={settings}
            onManual={manual}
          />
        ) : null}
        <div className="flex flex-col gap-1.5">
          <label htmlFor={textId} className="flex items-center gap-2 text-base font-medium">
            <MessageSquareText aria-hidden="true" className="size-5 text-muted-foreground" />
            What did you eat?
          </label>
          <Textarea
            id={textId}
            value={text}
            maxLength={TEXT_MAX}
            rows={4}
            placeholder="2 eggs, toast with butter, a latte"
            autoComplete="off"
            onChange={(event) => setText(event.target.value)}
            className="min-h-28 rounded-2xl px-3 py-[12px] text-base"
          />
          <p className="text-sm text-muted-foreground">Amounts help: &ldquo;two slices&rdquo;, &ldquo;a small bowl&rdquo;, &ldquo;250 ml&rdquo;. Only this text is sent to the AI service.</p>
        </div>
        <SlotPicker value={add.slot} onChange={add.setSlot} />
        <Button variant="ghost" className="self-start" onClick={manual}>
          Enter it myself instead
        </Button>
      </div>
    </SheetFrame>
  )
}
