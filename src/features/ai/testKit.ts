/**
 * Test-only helpers for the AI UI (never imported by app code): a fake estimator whose behaviour is
 * scripted per provider, an in-memory key vault over real WebCrypto, and a sample draft. No network:
 * the fake replaces the adapters, so these tests pin the UI and the wiring, not the HTTP layer.
 */
import {
  AiError,
  createKeyVault,
  modelFor,
  parseEstimate,
  toDraft,
  type AiProviderConfig,
  type ConnectionResult,
  type EstimateResult,
  type KeyGetter,
  type KeyVault,
  type MealDraft,
  type MealEstimator,
  type MissedItemsInput,
  type PhotoInput,
  type RefineInput,
  type TextInput,
} from '@/ai'
import { SAMPLE_TEXT } from '@/ai/testUtils'
import { createMemorySecretStore } from '@/lib/secretStore'

/** A made-up key that only exists in tests; screenshots never use any key. */
export const TEST_KEY = 'AIzaSyD-SENTINEL-KEY-0123456789abcdefg'
export const GROQ_TEST_KEY = 'gsk_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'

export function memoryVault(): KeyVault {
  return createKeyVault(createMemorySecretStore(), globalThis.crypto)
}

/** Chicken 130 g (165/100g) + rice 180 g (130/100g) + 90 kcal of oil: 215 + 234 + 90 = 539 kcal. */
export function sampleDraft(source: { provider: string; model: string } = { provider: 'gemini', model: 'gemini-3.5-flash-lite' }): MealDraft {
  const parsed = parseEstimate(SAMPLE_TEXT)
  if (!parsed.ok) throw new Error('the sample reply must parse')
  return toDraft(parsed.estimate, source)
}

export type Call = { provider: string; kind: 'photo' | 'text' | 'refine' | 'missed' | 'reanalyze'; input: unknown }

export interface Behaviors {
  photo?: (input: PhotoInput, signal?: AbortSignal) => Promise<EstimateResult>
  text?: (input: TextInput, signal?: AbortSignal) => Promise<EstimateResult>
  refine?: (input: RefineInput, signal?: AbortSignal) => Promise<EstimateResult>
  missed?: (input: MissedItemsInput, signal?: AbortSignal) => Promise<EstimateResult>
  reanalyze?: (input: PhotoInput, signal?: AbortSignal) => Promise<EstimateResult>
  test?: (signal?: AbortSignal) => Promise<ConnectionResult>
}

/** The reply a real adapter would give: the model follows the call kind (photo -> vision model), like modelFor(). */
export function resultFor(
  config: AiProviderConfig,
  draft: MealDraft = sampleDraft({ provider: config.id, model: modelFor(config, 'vision') }),
  extra: Partial<EstimateResult> = {},
): EstimateResult {
  return { draft, providerId: config.id, model: draft.source.model, usedFallbackModel: false, elapsedMs: 5, ...extra }
}

const textResult = (config: AiProviderConfig) => resultFor(config, sampleDraft({ provider: config.id, model: modelFor(config, 'text') }))

/** Resolves when the abort signal fires, rejecting like the real adapters do. */
export function waitForAbort<T>(signal?: AbortSignal): Promise<T> {
  return new Promise((_, reject) => {
    if (signal?.aborted) reject(new AiError('aborted', 'Cancelled.'))
    signal?.addEventListener('abort', () => reject(new AiError('aborted', 'Cancelled.')), { once: true })
  })
}

export function fakeEstimators(script: Record<string, Behaviors> = {}) {
  const calls: Call[] = []
  const create = (config: AiProviderConfig, _getKey: KeyGetter): MealEstimator => {
    const mine = script[config.id] ?? {}
    const note = (kind: Call['kind'], input: unknown) => calls.push({ provider: config.id, kind, input })
    const estimator: MealEstimator = {
      config,
      estimateFromPhoto: async (input, signal) => {
        note('photo', input)
        return mine.photo ? mine.photo(input, signal) : resultFor(config)
      },
      estimateFromText: async (input, signal) => {
        note('text', input)
        return mine.text ? mine.text(input, signal) : textResult(config)
      },
      refine: async (input, signal) => {
        note('refine', input)
        return mine.refine ? mine.refine(input, signal) : resultFor(config, input.previous)
      },
      findMissed: async (input, signal) => {
        note('missed', input)
        return mine.missed ? mine.missed(input, signal) : resultFor(config, input.previous, { addedIds: [] })
      },
      testConnection: async (signal) =>
        mine.test
          ? mine.test(signal)
          : { ok: true, providerId: config.id, model: config.model, latencyMs: 420, message: `Connected. Your ${config.label} key works.` },
    }
    if (config.betterModel) {
      estimator.reanalyze = async (input, signal) => {
        note('reanalyze', input)
        return mine.reanalyze ? mine.reanalyze(input, signal) : resultFor(config, sampleDraft({ provider: config.id, model: config.betterModel! }))
      }
    }
    return estimator
  }
  return { create, calls }
}

export const instantFallback = { sleep: async () => undefined, random: () => 0.5 }
