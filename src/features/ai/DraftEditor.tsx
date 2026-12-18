import { useEffect, useId, useLayoutEffect, useRef } from 'react'
import { Check, Eye, Minus, PencilLine, Plus, RotateCcw, RotateCw, Send, Sparkles, TriangleAlert, Undo2, X } from 'lucide-react'
import { ESTIMATE_ACCURACY_COPY, applyEdits, type AiError, type DraftEdits, type DraftItem, type MealDraft } from '@/ai'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Slider as SliderPrimitive } from '@base-ui/react/slider'
import { cn } from '@/lib/utils'
import { draftIsEmpty } from './addMeal'
import { AiErrorPanel } from './AiErrorPanel'
import { Notice } from './Notice'
import { CONFIDENCE_DOTS, CONFIDENCE_LABEL, fmtGrams, formatKcal, formatRange, gramsStep, prettyModel, sliderMax } from './format'
import type { FollowUp } from './useEstimateFlow'
import type { EstimateOutcome } from './runtime'

const MAX_GRAMS = 5000
const CORRECTION_MAX = 300

function ConfidenceDots({ level }: { level: DraftItem['confidence'] }) {
  const filled = CONFIDENCE_DOTS[level]
  return (
    <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
      <span aria-hidden="true" className="inline-flex gap-1">
        {[1, 2, 3].map((n) => (
          <span key={n} className={cn('size-2.5 rounded-full border border-foreground/40', n <= filled && 'bg-foreground/70')} />
        ))}
      </span>
      {CONFIDENCE_LABEL[level]}
    </span>
  )
}

/**
 * The shared shadcn Slider labels only its group, so the range input inside has no name for
 * VoiceOver. Same Base UI parts and look, with the label on the thumb and a taller grab area.
 */
function GramsSlider({ name, grams, max, step, disabled, onChange }: { name: string; grams: number; max: number; step: number; disabled: boolean; onChange(grams: number): void }) {
  return (
    <SliderPrimitive.Root
      min={0}
      max={max}
      step={Math.max(1, step)}
      value={[Math.min(max, grams)]}
      disabled={disabled}
      thumbAlignment="edge"
      className="w-full"
      onValueChange={(value) => onChange(Array.isArray(value) ? (value[0] ?? grams) : value)}
    >
      <SliderPrimitive.Control className="relative flex h-11 w-full touch-none items-center select-none data-disabled:opacity-50">
        <SliderPrimitive.Track className="relative h-2 w-full grow overflow-hidden rounded-full bg-muted select-none">
          <SliderPrimitive.Indicator className="h-full bg-primary select-none" />
        </SliderPrimitive.Track>
        <SliderPrimitive.Thumb
          index={0}
          getAriaLabel={() => `Portion of ${name}`}
          getAriaValueText={(_formatted, value) => `${Math.round(value)} grams`}
          className="relative block size-6 shrink-0 rounded-full border-2 border-ring bg-white shadow-sm ring-ring/50 transition-[color,box-shadow] select-none after:absolute after:-inset-3 focus-within:ring-3 focus-visible:ring-3 focus-visible:outline-hidden active:ring-3 data-disabled:pointer-events-none"
        />
      </SliderPrimitive.Control>
    </SliderPrimitive.Root>
  )
}

/** A one-row name box that grows with its text, so a long name is never clipped mid-word. */
function NameField({ id, value, disabled, onChange, onBlur }: { id: string; value: string; disabled: boolean; onChange(value: string): void; onBlur(): void }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    if (el.scrollHeight > 0) el.style.height = `${el.scrollHeight}px`
  }, [value])
  return (
    <Textarea
      ref={ref}
      id={id}
      rows={1}
      value={value}
      maxLength={80}
      disabled={disabled}
      autoComplete="off"
      enterKeyHint="done"
      onChange={(event) => onChange(event.target.value.replace(/\s*\n\s*/g, ' '))}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          event.currentTarget.blur()
        }
      }}
      onBlur={onBlur}
      className="min-h-12 resize-none overflow-hidden rounded-xl px-3 py-[10px] font-display text-lg leading-snug font-bold"
    />
  )
}

interface ItemRowProps {
  /** 1-based position among the visible items, so each name field has its own label. */
  position: number
  base: DraftItem
  current: DraftItem
  nameValue: string
  isNew: boolean
  /** Take focus on mount (right after "Undo"), on a button so no keyboard pops up. */
  focusRemove: boolean
  onName(value: string): void
  onNameBlur(): void
  onGrams(grams: number): void
  onRemove(): void
  disabled: boolean
}

function ItemRow({ position, base, current, nameValue, isNew, focusRemove, onName, onNameBlur, onGrams, onRemove, disabled }: ItemRowProps) {
  const id = useId()
  const step = gramsStep(base.grams)
  const max = sliderMax(base.grams, current.grams)
  const nudge = (direction: 1 | -1) => onGrams(Math.max(step, Math.min(MAX_GRAMS, Math.round(current.grams / step) * step + direction * step)))
  const removeRef = useRef<HTMLButtonElement>(null)

  // After "Undo" the row is back; keep focus on it instead of dropping to the page.
  useEffect(() => {
    if (focusRemove) removeRef.current?.focus({ preventScroll: true })
  }, [focusRemove])

  return (
    <li className={cn('flex flex-col gap-2.5 rounded-2xl border bg-card p-[16px]', isNew && 'border-brand-ink/50 ring-2 ring-brand-ink/20')} data-testid="draft-item">
      {isNew ? (
        <Badge variant="outline" className="h-auto min-h-6 self-start bg-brand-soft px-2.5 py-0.5 text-sm font-semibold">
          New: added by the second look
        </Badge>
      ) : null}
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <label htmlFor={`${id}-name`} className="sr-only">
            Food name {position}
          </label>
          <NameField id={`${id}-name`} value={nameValue} disabled={disabled} onChange={onName} onBlur={onNameBlur} />
          {base.portionDesc ? <p className="mt-1 px-1 text-sm text-muted-foreground">{base.portionDesc}</p> : null}
        </div>
        <button
          ref={removeRef}
          type="button"
          aria-label={`Remove ${current.name}`}
          onClick={onRemove}
          disabled={disabled}
          className="flex size-[44px] shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none select-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/60 disabled:opacity-40"
        >
          <X aria-hidden="true" className="size-5" />
        </button>
      </div>

      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="metric font-display text-xl font-extrabold whitespace-nowrap">
          {formatRange(current.kcalLow, current.kcalHigh)} <span className="text-base font-semibold text-muted-foreground">kcal</span>
        </p>
        <p className="metric text-sm whitespace-nowrap text-muted-foreground">best guess {formatKcal(current.kcal)}</p>
      </div>
      <ConfidenceDots level={current.confidence} />

      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label={`Less ${current.name}`}
          onClick={() => nudge(-1)}
          disabled={disabled || current.grams <= step}
          className="flex size-[48px] shrink-0 items-center justify-center rounded-full border bg-card outline-none select-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/60 active:bg-muted disabled:opacity-40"
        >
          <Minus aria-hidden="true" className="size-5" />
        </button>
        <label className="flex min-h-12 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl border bg-background px-3 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
          <span className="sr-only">Grams of {current.name}</span>
          <input
            inputMode="numeric"
            autoComplete="off"
            value={String(Math.round(current.grams))}
            disabled={disabled}
            onChange={(event) => {
              const digits = event.target.value.replace(/\D/g, '').slice(0, 4)
              onGrams(digits === '' ? 0 : Math.min(MAX_GRAMS, Number(digits)))
            }}
            onFocus={(event) => event.currentTarget.select()}
            className="metric w-full min-w-0 bg-transparent text-center text-lg font-bold outline-none"
          />
          <span aria-hidden="true" className="text-base font-medium text-muted-foreground">
            g
          </span>
        </label>
        <button
          type="button"
          aria-label={`More ${current.name}`}
          onClick={() => nudge(1)}
          disabled={disabled || current.grams >= MAX_GRAMS}
          className="flex size-[48px] shrink-0 items-center justify-center rounded-full border bg-card outline-none select-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/60 active:bg-muted disabled:opacity-40"
        >
          <Plus aria-hidden="true" className="size-5" />
        </button>
      </div>
      {/* Horizontal drags belong to the slider, not to the sheet's swipe-down-to-close. */}
      <div data-base-ui-swipe-ignore="x" className="px-1">
        <GramsSlider name={current.name} grams={current.grams} max={max} step={step} disabled={disabled} onChange={onGrams} />
      </div>
    </li>
  )
}

/** Where a removed item was: one calm line with Undo, so a slip of the thumb costs nothing. */
function RemovedRow({ name, autoFocus, disabled, onUndo }: { name: string; autoFocus: boolean; disabled: boolean; onUndo(): void }) {
  const ref = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (autoFocus) ref.current?.focus({ preventScroll: true })
  }, [autoFocus])
  return (
    <li className="flex items-center justify-between gap-3 rounded-2xl border border-dashed px-[16px] py-[8px]" data-testid="removed-item">
      <span className="min-w-0 text-base text-muted-foreground [overflow-wrap:anywhere]">Removed {name}</span>
      <Button ref={ref} variant="outline" className="shrink-0" aria-label={`Undo removing ${name}`} disabled={disabled} onClick={onUndo}>
        <Undo2 aria-hidden="true" />
        Undo
      </Button>
    </li>
  )
}

export interface DraftEditorProps {
  outcome: EstimateOutcome
  edits: DraftEdits
  onEdits(next: DraftEdits): void
  /** Photo flow only: enables "What did I miss?" and "Re-analyze". */
  photo?: boolean
  photoUrl?: string | null
  busy: FollowUp | null
  followUpError: AiError | null
  onDismissFollowUpError(): void
  onRetryFollowUp(): void
  notice: string | null
  /** The correction box is controlled by the flow, so it survives a failed send and the Add button can see it. */
  correction: string
  onCorrection(next: string): void
  onRefine(): void
  onFindMissed(): void
  onReanalyze(): void
  readyCount: number
  online?: boolean
  onOpenSettings(): void
  /** Log the meal by hand instead. */
  onManual(): void
  /** Back to the photo/description (the empty draft's second way out). */
  onStartOver(): void
  startOverLabel: string
}

/**
 * The editable draft (REPORT §5.4, §8.4), shared by Photo and Describe: "Estimate" badge, kcal
 * RANGE totals, per-item name/grams/confidence, hidden additions as toggles, a free-text correction,
 * and (photo only) "What did I miss?". Every edit goes into `edits`; the base draft is never mutated.
 */
export function DraftEditor({
  outcome,
  edits,
  onEdits,
  photo = false,
  photoUrl,
  busy,
  followUpError,
  onDismissFollowUpError,
  onRetryFollowUp,
  notice,
  correction,
  onCorrection,
  onRefine,
  onFindMissed,
  onReanalyze,
  readyCount,
  online,
  onOpenSettings,
  onManual,
  onStartOver,
  startOverLabel,
}: DraftEditorProps) {
  const base: MealDraft = outcome.draft
  const current = applyEdits(base, edits)
  const correctionId = useId()
  const busyNow = busy !== null
  const currentById = new Map(current.items.map((item) => [item.id, item]))
  const removedIds = new Set(edits.removed ?? [])
  const removedCount = base.items.length - current.items.length
  const nothingToAdd = draftIsEmpty(base, edits)
  const addedIds = new Set(outcome.addedIds)
  const noticeRef = useRef<HTMLDivElement>(null)
  const errorRef = useRef<HTMLDivElement>(null)
  /** The row whose Undo (or whose name field) should take focus right after a remove/undo. */
  const focusRef = useRef<{ id: string; kind: 'undo' | 'name' } | null>(null)

  // The result of a follow-up lands under the buttons that were tapped; move focus there so it is seen and read.
  useEffect(() => {
    if (notice) noticeRef.current?.focus()
  }, [notice])
  useEffect(() => {
    if (followUpError) errorRef.current?.focus()
  }, [followUpError])

  const setGrams = (id: string, grams: number) => onEdits({ ...edits, grams: { ...edits.grams, [id]: grams } })
  const setName = (id: string, name: string) => onEdits({ ...edits, names: { ...edits.names, [id]: name } })
  const commitName = (id: string) => {
    const typed = edits.names?.[id]
    // An emptied name falls back to the AI's name rather than saving a blank row.
    if (typed !== undefined && typed.trim() === '') {
      const { [id]: _dropped, ...rest } = edits.names ?? {}
      onEdits({ ...edits, names: rest })
    }
  }
  const remove = (id: string) => {
    focusRef.current = { id, kind: 'undo' }
    onEdits({ ...edits, removed: [...(edits.removed ?? []), id] })
  }
  const putBack = (id: string) => {
    focusRef.current = { id, kind: 'name' }
    onEdits({ ...edits, removed: (edits.removed ?? []).filter((removed) => removed !== id) })
  }
  const toggleHidden = (id: string, included: boolean) => onEdits({ ...edits, hidden: { ...edits.hidden, [id]: { ...edits.hidden?.[id], included } } })

  const submitCorrection = () => {
    if (correction.trim() === '' || busyNow) return
    onRefine()
  }

  const via =
    outcome.skipped.length > 0
      ? `${outcome.providerLabel} answered after ${outcome.skipped.map((s) => s.label).join(' and ')} ${outcome.skipped.length === 1 ? 'was' : 'were'} busy.`
      : null

  let visiblePosition = 0

  return (
    <div className="flex flex-col gap-4">
      {nothingToAdd ? (
        <section aria-label="Estimate summary" className="flex flex-col gap-3 rounded-2xl bg-brand-soft p-[16px]" data-testid="draft-empty">
          <p className="font-display text-xl font-extrabold">Nothing to add yet</p>
          <p className="text-base">{removedCount > 0 ? 'You removed every item. Tap Undo below to put one back.' : 'The AI did not find any food in this one.'}</p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={onManual}>
              <PencilLine aria-hidden="true" />
              Enter it myself
            </Button>
            <Button variant="outline" onClick={onStartOver}>
              <RotateCcw aria-hidden="true" />
              {startOverLabel}
            </Button>
          </div>
        </section>
      ) : (
        <section aria-label="Estimate summary" className="flex flex-col gap-3 rounded-2xl bg-brand-soft p-[16px]">
          <div className="flex flex-wrap items-start gap-3">
            {photoUrl ? <img src={photoUrl} alt="Your meal" className="size-[64px] shrink-0 rounded-xl object-cover" /> : null}
            <div className="min-w-[11rem] flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline" className="h-auto min-h-6 gap-1 bg-card px-2.5 py-0.5 text-sm font-semibold">
                  <Sparkles aria-hidden="true" className="size-3.5!" />
                  Estimate
                </Badge>
                <span className="text-sm text-muted-foreground">Estimated by {prettyModel(outcome.model)}</span>
              </div>
              <p className="metric mt-1.5 font-display text-[1.75rem] leading-tight font-extrabold" data-testid="draft-total">
                {formatRange(current.totals.kcalLow, current.totals.kcalHigh)} <span className="text-lg font-semibold">kcal</span>
              </p>
              <p className="metric text-sm text-foreground/75">
                <span className="whitespace-nowrap">best guess {formatKcal(current.totals.kcal)}</span>
                {' · '}
                <span className="whitespace-nowrap">protein {fmtGrams(current.totals.protein)}</span>
                {' · '}
                <span className="whitespace-nowrap">carbs {fmtGrams(current.totals.carbs)}</span>
                {' · '}
                <span className="whitespace-nowrap">fat {fmtGrams(current.totals.fat)}</span>
              </p>
            </div>
          </div>
          <p className="text-sm text-foreground/80">{ESTIMATE_ACCURACY_COPY}</p>
          {via ? <p className="text-sm text-foreground/80">{via}</p> : null}
          {outcome.usedFallbackModel ? <p className="text-sm text-foreground/80">The backup free model answered because the main one was busy.</p> : null}
        </section>
      )}

      {current.warnings.length > 0 ? (
        <Notice icon={TriangleAlert} tone="warm">
          {current.warnings.map((warning) => (
            <p key={warning}>{warning}</p>
          ))}
        </Notice>
      ) : null}

      {base.items.length > 0 ? (
        <section aria-label="Items" className="flex flex-col gap-3">
          <h3 className="font-display text-lg font-bold">What the AI saw</h3>
          <ul className="flex flex-col gap-3">
            {base.items.map((baseItem) => {
              const item = currentById.get(baseItem.id)
              if (!item || removedIds.has(baseItem.id)) {
                return (
                  <RemovedRow
                    key={baseItem.id}
                    name={edits.names?.[baseItem.id]?.trim() || baseItem.name}
                    autoFocus={focusRef.current?.id === baseItem.id && focusRef.current.kind === 'undo'}
                    disabled={busyNow}
                    onUndo={() => putBack(baseItem.id)}
                  />
                )
              }
              visiblePosition += 1
              return (
                <ItemRow
                  key={baseItem.id}
                  position={visiblePosition}
                  base={baseItem}
                  current={item}
                  nameValue={edits.names?.[item.id] ?? item.name}
                  isNew={addedIds.has(item.id)}
                  focusRemove={focusRef.current?.id === item.id && focusRef.current.kind === 'name'}
                  onName={(value) => setName(item.id, value)}
                  onNameBlur={() => commitName(item.id)}
                  onGrams={(grams) => setGrams(item.id, grams)}
                  onRemove={() => remove(item.id)}
                  disabled={busyNow}
                />
              )
            })}
          </ul>
        </section>
      ) : null}

      {base.hidden.length > 0 ? (
        <section aria-label="Easy to miss" className="flex flex-col gap-2">
          <h3 className="font-display text-lg font-bold">Easy to miss</h3>
          <p className="text-muted-foreground">Oils, dressings and drinks the AI thinks may be in there. Tap to count or skip.</p>
          <ul className="flex flex-col items-start gap-2">
            {current.hidden.map((hidden) => (
              <li key={hidden.id} className="max-w-full">
                <button
                  type="button"
                  aria-pressed={hidden.included}
                  disabled={busyNow}
                  onClick={() => toggleHidden(hidden.id, !hidden.included)}
                  className={cn(
                    'inline-flex min-h-11 max-w-full items-center gap-2 rounded-2xl border px-[16px] py-2 text-left text-base outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/60 disabled:opacity-50',
                    hidden.included ? 'border-brand-ink/40 bg-brand-soft font-semibold' : 'bg-card text-muted-foreground',
                    addedIds.has(hidden.id) && 'ring-2 ring-brand-ink/20',
                  )}
                >
                  {hidden.included ? <Check aria-hidden="true" className="size-4 shrink-0" /> : <Plus aria-hidden="true" className="size-4 shrink-0" />}
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    {addedIds.has(hidden.id) ? <span className="mr-1.5 font-semibold">New:</span> : null}
                    {hidden.name}
                  </span>
                  <span className="metric shrink-0 whitespace-nowrap">+{formatKcal(hidden.kcal)}&nbsp;kcal</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-label="Fix or add" className="flex flex-col gap-3 border-t pt-4">
        <h3 className="font-display text-lg font-bold">Not quite right?</h3>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={correctionId} className="text-base font-medium">
            Tell the AI what to change
          </label>
          <div className="flex items-center gap-2">
            <Input
              id={correctionId}
              value={correction}
              maxLength={CORRECTION_MAX}
              placeholder="actually two slices"
              enterKeyHint="send"
              autoComplete="off"
              disabled={busyNow}
              onChange={(event) => onCorrection(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  submitCorrection()
                }
              }}
              className="h-12 flex-1 rounded-xl px-3"
            />
            <Button size="icon-lg" aria-label="Update the estimate" onClick={submitCorrection} disabled={busyNow || correction.trim() === ''}>
              {busy === 'refine' ? <RotateCw aria-hidden="true" className="animate-spin" /> : <Send aria-hidden="true" />}
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">A quick text re-check. Your own changes above are kept.</p>
        </div>

        {photo ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={onFindMissed} disabled={busyNow}>
              {busy === 'missed' ? <RotateCw aria-hidden="true" className="animate-spin" /> : <Eye aria-hidden="true" />}
              {busy === 'missed' ? 'Looking again…' : 'What did I miss?'}
            </Button>
            {outcome.canReanalyze ? (
              <Button variant="outline" onClick={onReanalyze} disabled={busyNow}>
                {busy === 'reanalyze' ? <RotateCw aria-hidden="true" className="animate-spin" /> : <Sparkles aria-hidden="true" />}
                {busy === 'reanalyze' ? 'Re-analyzing…' : 'Re-analyze with a better model'}
              </Button>
            ) : null}
          </div>
        ) : null}
        {photo && outcome.canReanalyze ? (
          <p className="text-sm text-muted-foreground">The better model is also free, but its daily limit is small (about 20 a day), so it only runs when you tap.</p>
        ) : null}

        {/* Right under the buttons that were tapped, so the result is where the eyes already are. */}
        {notice ? (
          <Notice ref={noticeRef} icon={Check}>
            {notice}
          </Notice>
        ) : null}

        {followUpError ? (
          <AiErrorPanel
            ref={errorRef}
            error={followUpError}
            readyCount={readyCount}
            {...(online !== undefined ? { online } : {})}
            onRetry={onRetryFollowUp}
            onOpenSettings={onOpenSettings}
            onManual={onManual}
            onDismiss={onDismissFollowUpError}
          />
        ) : null}
      </section>

      {base.reasoning || base.notes ? (
        <details className="rounded-2xl border bg-card px-[16px] py-[12px]">
          <summary className="min-h-11 cursor-pointer py-2 text-base font-medium select-none">How the AI got here</summary>
          <div className="flex flex-col gap-2 pb-2 text-base text-muted-foreground">
            {base.reasoning ? <p>{base.reasoning}</p> : null}
            {base.notes ? <p>{base.notes}</p> : null}
          </div>
        </details>
      ) : null}
    </div>
  )
}
