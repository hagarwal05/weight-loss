/**
 * Ordered provider fallback (REPORT §5.2, §17.2; DECISIONS D6).
 *
 *  - buildChain() keeps only providers that are enabled, FREE, and have a stored key. A paid
 *    provider can therefore never be reached automatically, whatever the settings say.
 *  - runWithFallback() retries a retryable failure (429/5xx/network) on the same provider up to
 *    twice with jittered exponential backoff (honouring retryAfter when it is short), then moves to
 *    the next provider. 401/403 are surfaced immediately: the key is wrong, another provider
 *    wouldn't fix that, and silently skipping would hide it. A daily-quota 429 skips the retries
 *    (waiting hours is pointless) and goes straight to the next provider.
 */
import { AiError, isAiError, type AiErrorKind, type QuotaInfo } from './errors'
import { createEstimator } from './factory'
import type { AiProviderConfig, KeyGetter, MealEstimator } from './provider'

export interface ChainEntry {
  config: AiProviderConfig
  estimator: MealEstimator
}

export interface SkippedProvider {
  providerId: string
  label: string
  error: AiError
  quota?: QuotaInfo
}

export interface FallbackOutcome<T> {
  value: T
  providerId: string
  model: string
  /** Providers tried before this one that were limited or down. */
  skipped: SkippedProvider[]
  /** Total retries spent (all providers). */
  retries: number
}

export interface FallbackOptions {
  signal?: AbortSignal
  /** Injected for tests; default setTimeout-based, abortable. */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
  /** Injected for tests; default Math.random. Returns [0, 1). */
  random?: () => number
  /** Retries on the SAME provider after the first attempt. Default 2 (so up to 3 attempts). */
  maxRetries?: number
  baseDelayMs?: number
  maxDelayMs?: number
  /** A server-requested wait longer than this is not worth waiting out: move on. Default 15 s. */
  maxWaitMs?: number
  onAttempt?: (info: { providerId: string; attempt: number }) => void
}

export const FALLBACK_DEFAULTS = { maxRetries: 2, baseDelayMs: 800, maxDelayMs: 8000, maxWaitMs: 15_000 } as const

export type ProviderOp<T> = (estimator: MealEstimator, signal: AbortSignal | undefined) => Promise<T>

/** The slice of KeyVault the chain needs (so tests and UI glue can pass a vault or a stub). */
export interface KeySource {
  hasKey(providerId: string): Promise<boolean>
  getKey(providerId: string): Promise<string | null>
}

/**
 * Filter used for every automatic chain: enabled, NOT paid, and has a stored key. Keeps the
 * configured order. Estimators fetch the key per call, so nothing here holds it.
 */
export async function buildChain(
  configs: readonly AiProviderConfig[],
  keys: KeySource,
  options: { createEstimator?: (config: AiProviderConfig, getKey: KeyGetter) => MealEstimator } = {},
): Promise<ChainEntry[]> {
  const make = options.createEstimator ?? ((config, getKey) => createEstimator(config, getKey))
  const chain: ChainEntry[] = []
  for (const config of configs) {
    if (!isAutoEligible(config)) continue
    if (!(await keys.hasKey(config.id))) continue
    chain.push({ config, estimator: make(config, () => keys.getKey(config.id)) })
  }
  return chain
}

/** Provider ids that survive the automatic-chain filter (sync part, for UI badges and tests). */
export function isAutoEligible(config: AiProviderConfig): boolean {
  return config.enabled && !config.paid
}

export function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new AiError('aborted', 'Cancelled.'))
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(new AiError('aborted', 'Cancelled.'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/** Exponential backoff with +/-50% jitter: base * 2^(attempt-1), capped. */
export function backoffDelay(attempt: number, random: () => number, baseMs: number, maxMs: number): number {
  const exponential = Math.min(maxMs, baseMs * 2 ** Math.max(0, attempt - 1))
  return Math.round(exponential * (0.5 + random()))
}

const RETRYABLE: ReadonlySet<AiErrorKind> = new Set(['rate-limit', 'server', 'network'])
/** After these the next provider can still help. 'schema' and 'blocked' are about the content, not the provider. */
const MOVE_ON: ReadonlySet<AiErrorKind> = new Set(['rate-limit', 'server', 'network', 'cors-suspected'])

export async function runWithFallback<T>(
  chain: readonly ChainEntry[],
  op: ProviderOp<T>,
  options: FallbackOptions = {},
): Promise<FallbackOutcome<T>> {
  // Defence in depth: buildChain filters these, but a hand-built chain must not bypass D6.
  const eligible = chain.filter((entry) => isAutoEligible(entry.config))
  if (eligible.length === 0) {
    throw new AiError('no-key', 'No AI provider is ready. Add a free key in Settings to use AI estimates.', { code: 'empty-chain' })
  }
  const sleep = options.sleep ?? abortableSleep
  const random = options.random ?? Math.random
  const maxRetries = options.maxRetries ?? FALLBACK_DEFAULTS.maxRetries
  const baseDelay = options.baseDelayMs ?? FALLBACK_DEFAULTS.baseDelayMs
  const maxDelay = options.maxDelayMs ?? FALLBACK_DEFAULTS.maxDelayMs
  const maxWait = options.maxWaitMs ?? FALLBACK_DEFAULTS.maxWaitMs
  const skipped: SkippedProvider[] = []
  let retries = 0
  let lastError: AiError | undefined

  for (const entry of eligible) {
    for (let attempt = 1; ; attempt++) {
      if (options.signal?.aborted) throw new AiError('aborted', 'Cancelled.')
      options.onAttempt?.({ providerId: entry.config.id, attempt })
      try {
        const value = await op(entry.estimator, options.signal)
        const model = isEstimateLike(value) ? value.model : entry.estimator.config.model
        return { value, providerId: entry.config.id, model, skipped, retries }
      } catch (raw) {
        if (!isAiError(raw)) throw raw
        const error = raw.providerId ? raw : new AiError(raw.kind, raw.message, { ...extract(raw), providerId: entry.config.id })
        if (error.kind === 'aborted') throw error
        // Wrong key, content problems and bad requests are not fixed by another provider (or another try).
        if (!MOVE_ON.has(error.kind)) throw error
        lastError = error

        const dailyQuota = error.kind === 'rate-limit' && error.quota?.scope === 'day'
        const tooLong = error.retryAfterMs !== undefined && error.retryAfterMs > maxWait
        const canRetry = RETRYABLE.has(error.kind) && !dailyQuota && !tooLong && attempt <= maxRetries
        if (!canRetry) {
          skipped.push(skippedFrom(entry, error))
          break
        }
        retries += 1
        const wait = Math.max(
          error.retryAfterMs ?? 0,
          backoffDelay(attempt, random, baseDelay, maxDelay),
        )
        await sleep(wait, options.signal)
      }
    }
  }

  const finalError = lastError ?? new AiError('request', 'No AI provider could be used.')
  const detail = skipped.map((s) => s.label).join(', ')
  throw new AiError(
    finalError.kind,
    skipped.length > 1 ? `${detail} are all unavailable right now. ${finalError.message}` : finalError.message,
    { ...extract(finalError), ...(finalError.providerId ? { providerId: finalError.providerId } : {}) },
  )
}

function skippedFrom(entry: ChainEntry, error: AiError): SkippedProvider {
  const out: SkippedProvider = { providerId: entry.config.id, label: entry.config.label, error }
  if (error.quota) out.quota = error.quota
  return out
}

function extract(error: AiError) {
  return {
    ...(error.status !== undefined ? { status: error.status } : {}),
    ...(error.retryAfterMs !== undefined ? { retryAfterMs: error.retryAfterMs } : {}),
    ...(error.quota ? { quota: error.quota } : {}),
    ...(error.code ? { code: error.code } : {}),
    ...(error.model ? { model: error.model } : {}),
    ...(error.verifyUrl ? { verifyUrl: error.verifyUrl } : {}),
  }
}

function isEstimateLike(value: unknown): value is { model: string } {
  return typeof value === 'object' && value !== null && typeof (value as { model?: unknown }).model === 'string'
}
