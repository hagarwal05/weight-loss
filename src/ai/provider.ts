/**
 * Public types for the AI layer: provider configuration, the MealEstimator interface every adapter
 * implements, and the result shapes. Errors live in errors.ts and are re-exported here.
 */
import type { MealDraft } from './draft'
import type { AiError, QuotaInfo } from './errors'

export { AiError, isAiError } from './errors'
export type { AiErrorKind, QuotaBucket, QuotaInfo } from './errors'

export type ProviderKind = 'gemini' | 'openai-compatible'

export interface AiProviderConfig {
  /** Stable id: 'gemini' | 'groq' | 'openrouter' | 'custom'. Also keys the stored secret. */
  id: string
  kind: ProviderKind
  label: string
  /** Gemini: origin only. OpenAI-compatible: base URL up to and including /v1. */
  baseUrl: string
  /** Default model (user-editable string; vision models rotate every few months). */
  model: string
  /** Overrides `model` for photo calls. */
  visionModel?: string
  /** Overrides `model` for text-only calls (text meals, refine). */
  textModel?: string
  enabled: boolean
  /** Costs money. Paid providers are NEVER part of an automatic chain (DECISIONS D6). */
  paid: boolean
  /** Browser (CORS) access unverified: failures get a CORS probe and the UI shows an "experimental" tag. */
  experimental?: boolean
  /** Gemini only: a second FREE model tried automatically after a rate limit on `model`. */
  fallbackModel?: string
  /** Gemini only: the stronger free model behind the explicit "re-analyze" button. Never automatic. */
  betterModel?: string
  /** Gemini only: endpoint to use. Default 'interactions' (REPORT §17.1); 'generateContent' is the legacy fallback. */
  apiVariant?: 'interactions' | 'generateContent'
  /** Refuse any model id that isn't a free one (OpenRouter ':free'). */
  freeModelsOnly?: boolean
}

export interface PhotoInput {
  /** Already resized JPEG (media/resizeForAi). Sent as base64; never stored by this layer. */
  image: Blob
  /** One-line cuisine/context hint, e.g. "Thai takeaway, small portion". */
  hint?: string
}

export interface TextInput {
  text: string
}

export interface RefineInput {
  previous: MealDraft
  /** e.g. "actually two slices" */
  instruction: string
}

export interface MissedItemsInput {
  image: Blob
  previous: MealDraft
  hint?: string
}

export interface EstimateResult {
  draft: MealDraft
  providerId: string
  model: string
  /** A different (free) model than the configured primary answered because the primary was limited. */
  usedFallbackModel: boolean
  quota?: QuotaInfo
  elapsedMs: number
  /** findMissed only: ids of the items/hidden additions the second pass added to `draft`. */
  addedIds?: string[]
}

export type ConnectionResult =
  | { ok: true; providerId: string; model: string; latencyMs: number; quota?: QuotaInfo; message: string }
  | {
      ok: false
      providerId: string
      /** Same kinds as AiError: 'cors-suspected' / 'network' mean the browser could not talk to the host; the rest are HTTP-level. */
      kind: AiError['kind']
      message: string
      httpStatus?: number
      error: AiError
    }

export interface MealEstimator {
  readonly config: AiProviderConfig
  estimateFromPhoto(input: PhotoInput, signal?: AbortSignal): Promise<EstimateResult>
  estimateFromText(input: TextInput, signal?: AbortSignal): Promise<EstimateResult>
  /** Text follow-up on an existing draft ("actually two slices"). */
  refine(input: RefineInput, signal?: AbortSignal): Promise<EstimateResult>
  /** "What did I miss?" pass: `draft` is the previous draft with the additions merged in; `addedIds` lists them. */
  findMissed(input: MissedItemsInput, signal?: AbortSignal): Promise<EstimateResult>
  /** Gemini only: same photo on the stronger free model. Explicit user action, never part of a chain. */
  reanalyze?(input: PhotoInput, signal?: AbortSignal): Promise<EstimateResult>
  testConnection(signal?: AbortSignal): Promise<ConnectionResult>
}

/** Returns the stored key at call time, so estimators never hold it between calls. */
export type KeyGetter = () => Promise<string | null>

export function modelFor(config: AiProviderConfig, kind: 'vision' | 'text'): string {
  const specific = kind === 'vision' ? config.visionModel : config.textModel
  return (specific && specific.trim()) || config.model.trim()
}

/** OpenRouter: ':free' variants and the free router only. */
export function isFreeModelId(id: string): boolean {
  const trimmed = id.trim()
  return /:free$/.test(trimmed) || trimmed === 'openrouter/free'
}
