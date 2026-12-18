/**
 * State machine shared by the Photo and Describe sheets: input -> analyzing -> draft | error, plus
 * the follow-ups that edit a draft in place (correction, "what did I miss?", re-analyze). One
 * AbortController at a time; closing the sheet or tapping Cancel aborts it. An error NEVER clears
 * the caller's photo/text (that state lives in the sheet), and a failed follow-up keeps the draft
 * and the correction the user typed. A sheet can start from saved work (see pending.ts).
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { applyEdits, type AiError, type DraftEdits, type MealDraft } from '@/ai'
import { estimate, toAiError, type EstimateOutcome } from './runtime'
import { formatRange } from './format'

export type FlowStage =
  | { kind: 'input' }
  | { kind: 'analyzing'; startedAt: number }
  | { kind: 'draft' }
  | { kind: 'error'; error: AiError }

export type FollowUp = 'refine' | 'missed' | 'reanalyze'

export interface FollowUpInputs {
  /** Photo flow only. */
  image?: Blob | null
  hint?: string
}

export interface EstimateFlowStart {
  outcome: EstimateOutcome
  edits?: DraftEdits
  correction?: string
}

export interface EstimateFlow {
  stage: FlowStage
  outcome: EstimateOutcome | null
  /** The draft the user is editing (outcome.draft), or null. */
  draft: MealDraft | null
  edits: DraftEdits
  setEdits(next: DraftEdits): void
  /** A correction typed but not sent yet. Kept through a failed send, cleared when one lands. */
  correction: string
  setCorrection(next: string): void
  /** Which follow-up is running, if any. */
  busy: FollowUp | null
  followUpError: AiError | null
  /** One-line result of the last follow-up ("Added 2 things it had missed."). */
  notice: string | null
  /** Run the first estimate. `run` gets the abort signal. */
  analyze(run: (signal: AbortSignal) => Promise<EstimateOutcome>): void
  /** Send a correction (the text, or the typed one when omitted). */
  refine(instruction?: string): void
  findMissed(inputs: Required<Pick<FollowUpInputs, 'image'>> & FollowUpInputs): void
  reanalyze(inputs: Required<Pick<FollowUpInputs, 'image'>> & FollowUpInputs): void
  /** Run the follow-up that just failed again, from the draft as it is now. */
  retryFollowUp(): void
  cancel(): void
  /** Back to the input stage (photo/text kept by the sheet), discarding the draft. */
  backToInput(): void
  clearFollowUpError(): void
}

type LastFollowUp =
  | { kind: 'refine'; instruction: string }
  | { kind: 'missed'; inputs: Required<Pick<FollowUpInputs, 'image'>> & FollowUpInputs }
  | { kind: 'reanalyze'; inputs: Required<Pick<FollowUpInputs, 'image'>> & FollowUpInputs }

const totalLine = (next: EstimateOutcome): string => `Now about ${formatRange(next.draft.totals.kcalLow, next.draft.totals.kcalHigh)} kcal.`

export function useEstimateFlow(start?: EstimateFlowStart | null): EstimateFlow {
  const [stage, setStage] = useState<FlowStage>(() => (start ? { kind: 'draft' } : { kind: 'input' }))
  const [outcome, setOutcome] = useState<EstimateOutcome | null>(start?.outcome ?? null)
  const [edits, setEdits] = useState<DraftEdits>(start?.edits ?? {})
  const [correction, setCorrection] = useState(start?.correction ?? '')
  const [busy, setBusy] = useState<FollowUp | null>(null)
  const [followUpError, setFollowUpError] = useState<AiError | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const controller = useRef<AbortController | null>(null)
  const last = useRef<LastFollowUp | null>(null)

  useEffect(
    () => () => {
      controller.current?.abort()
    },
    [],
  )

  /** Start a new request, aborting any earlier one. Returns the controller to compare against later. */
  const begin = () => {
    controller.current?.abort()
    const mine = new AbortController()
    controller.current = mine
    return mine
  }
  const isCurrent = (mine: AbortController) => controller.current === mine && !mine.signal.aborted

  const analyze = useCallback((run: (signal: AbortSignal) => Promise<EstimateOutcome>) => {
    const mine = begin()
    setNotice(null)
    setFollowUpError(null)
    setStage({ kind: 'analyzing', startedAt: Date.now() })
    run(mine.signal).then(
      (result) => {
        if (!isCurrent(mine)) return
        setOutcome(result)
        setEdits({})
        setCorrection('')
        setStage({ kind: 'draft' })
      },
      (error: unknown) => {
        if (controller.current !== mine) return
        const typed = toAiError(error)
        // A cancel goes quietly back to the input; the sheet already knows (cancel() set the stage).
        if (typed.kind === 'aborted') return
        setStage({ kind: 'error', error: typed })
      },
    )
  }, [])

  const followUp = useCallback(
    (kind: FollowUp, run: (signal: AbortSignal, previousDraft: MealDraft, provider: string) => Promise<EstimateOutcome>, doneNotice: (next: EstimateOutcome) => string) => {
      if (!outcome) return
      const mine = begin()
      setBusy(kind)
      setNotice(null)
      setFollowUpError(null)
      const previous = applyEdits(outcome.draft, edits)
      run(mine.signal, previous, outcome.provider).then(
        (next) => {
          if (!isCurrent(mine)) return
          setOutcome(next)
          setEdits({})
          if (kind === 'refine') setCorrection('')
          setBusy(null)
          setNotice(doneNotice(next))
        },
        (error: unknown) => {
          if (controller.current !== mine) return
          const typed = toAiError(error)
          setBusy(null)
          if (typed.kind !== 'aborted') setFollowUpError(typed)
        },
      )
    },
    [outcome, edits],
  )

  const refine = useCallback(
    (instruction?: string) => {
      const text = (instruction ?? correction).trim()
      if (!text) return
      last.current = { kind: 'refine', instruction: text }
      followUp(
        'refine',
        (signal, previous, provider) => estimate('refine', { previous, instruction: text }, signal, { prefer: provider }),
        (next) => `Updated with your correction. ${totalLine(next)}`,
      )
    },
    [followUp, correction],
  )

  const findMissed = useCallback(
    (inputs: Required<Pick<FollowUpInputs, 'image'>> & FollowUpInputs) => {
      const { image, hint } = inputs
      if (!image) return
      last.current = { kind: 'missed', inputs }
      followUp(
        'missed',
        (signal, previous, provider) => estimate('missed', { image, previous, ...(hint ? { hint } : {}) }, signal, { prefer: provider }),
        (next) =>
          next.addedIds.length === 0
            ? 'Nothing else spotted. It looks complete to the AI.'
            : `Added ${next.addedIds.length} thing${next.addedIds.length === 1 ? '' : 's'} it had missed. ${totalLine(next)} Untick anything that isn't right.`,
      )
    },
    [followUp],
  )

  const reanalyze = useCallback(
    (inputs: Required<Pick<FollowUpInputs, 'image'>> & FollowUpInputs) => {
      const { image, hint } = inputs
      if (!image) return
      last.current = { kind: 'reanalyze', inputs }
      followUp(
        'reanalyze',
        (signal) => estimate('reanalyze', { image, ...(hint ? { hint } : {}) }, signal),
        (next) => `Re-analyzed with the stronger model. ${totalLine(next)}`,
      )
    },
    [followUp],
  )

  const retryFollowUp = useCallback(() => {
    const again = last.current
    if (!again) return
    if (again.kind === 'refine') refine(again.instruction)
    else if (again.kind === 'missed') findMissed(again.inputs)
    else reanalyze(again.inputs)
  }, [refine, findMissed, reanalyze])

  const cancel = useCallback(() => {
    controller.current?.abort()
    controller.current = null
    setBusy(null)
    setStage((current) => (current.kind === 'analyzing' ? { kind: 'input' } : current))
  }, [])

  const backToInput = useCallback(() => {
    controller.current?.abort()
    controller.current = null
    last.current = null
    setBusy(null)
    setOutcome(null)
    setEdits({})
    setCorrection('')
    setNotice(null)
    setFollowUpError(null)
    setStage({ kind: 'input' })
  }, [])

  return {
    stage,
    outcome,
    draft: outcome?.draft ?? null,
    edits,
    setEdits,
    correction,
    setCorrection,
    busy,
    followUpError,
    notice,
    analyze,
    refine,
    findMissed,
    reanalyze,
    retryFollowUp,
    cancel,
    backToInput,
    clearFollowUpError: () => setFollowUpError(null),
  }
}
