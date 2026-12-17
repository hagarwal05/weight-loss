/**
 * Typed errors for the AI layer. Messages are written for the user and never contain an API key:
 * provider text is passed through redactSecrets() (http.ts) before it gets near a message.
 */

export type AiErrorKind =
  | 'no-key'
  | 'auth' // 401/403, or Gemini's 400 API_KEY_INVALID: the key (or its project) is wrong
  | 'rate-limit' // 429
  | 'server' // 5xx
  | 'network' // fetch TypeError (Safari: "Load failed"): offline, blocked or CORS
  | 'cors-suspected' // network failure on a provider whose browser access is unverified
  | 'schema' // model output unusable after repair
  | 'blocked' // safety filter
  | 'aborted'
  | 'request' // other 4xx: wrong model id, bad payload, payment required...

export interface QuotaBucket {
  limit?: number
  remaining?: number
  used?: number
  resetAfterMs?: number
}

/** Free-tier quota, from a 429 body, x-ratelimit-* headers or a key-info endpoint. Advisory only. */
export interface QuotaInfo {
  source: 'headers' | 'error-body' | 'key-endpoint'
  scope?: 'minute' | 'day' | 'unknown'
  model?: string
  requests?: QuotaBucket
  tokens?: QuotaBucket
  /** Provider's quota id or metric, for display ("GenerateRequestsPerDayPerProjectPerModel-FreeTier"). */
  metric?: string
}

export interface AiErrorInit {
  status?: number
  retryAfterMs?: number
  quota?: QuotaInfo
  /** Machine-readable sub-reason, e.g. 'free-tier-verification', 'key-leaked', 'model-not-found'. */
  code?: string
  providerId?: string
  model?: string
  /** Gemini 403 FREE_TIER_VERIFICATION_REQUIRED: the QR-verification page for this project. */
  verifyUrl?: string
  /** A secondary failure kept for diagnostics, e.g. the free fallback model failing after a 429. */
  cause?: AiError
}

export class AiError extends Error {
  readonly kind: AiErrorKind
  readonly status?: number
  readonly retryAfterMs?: number
  readonly quota?: QuotaInfo
  readonly code?: string
  readonly providerId?: string
  readonly model?: string
  readonly verifyUrl?: string

  constructor(kind: AiErrorKind, message: string, init: AiErrorInit = {}) {
    super(message, init.cause ? { cause: init.cause } : undefined)
    this.name = 'AiError'
    this.kind = kind
    if (init.status !== undefined) this.status = init.status
    if (init.retryAfterMs !== undefined) this.retryAfterMs = init.retryAfterMs
    if (init.quota !== undefined) this.quota = init.quota
    if (init.code !== undefined) this.code = init.code
    if (init.providerId !== undefined) this.providerId = init.providerId
    if (init.model !== undefined) this.model = init.model
    if (init.verifyUrl !== undefined) this.verifyUrl = init.verifyUrl
  }

  /** Worth another attempt on the same provider after a pause (the fallback chain decides how often). */
  get transient(): boolean {
    return this.kind === 'rate-limit' || this.kind === 'server' || this.kind === 'network'
  }

  toJSON() {
    return {
      name: this.name,
      kind: this.kind,
      message: this.message,
      status: this.status,
      retryAfterMs: this.retryAfterMs,
      code: this.code,
      providerId: this.providerId,
      model: this.model,
    }
  }
}

export function isAiError(value: unknown): value is AiError {
  return value instanceof AiError || (value instanceof Error && value.name === 'AiError')
}

/** Same error with provider/model filled in (adapters build errors before they know the model). */
export function withContext(error: AiError, ctx: { providerId?: string; model?: string }): AiError {
  if (error.providerId && error.model) return error
  const init: AiErrorInit = {}
  const copy = (key: keyof AiErrorInit, value: unknown) => {
    if (value !== undefined) (init as Record<string, unknown>)[key] = value
  }
  copy('status', error.status)
  copy('retryAfterMs', error.retryAfterMs)
  copy('quota', error.quota)
  copy('code', error.code)
  copy('verifyUrl', error.verifyUrl)
  copy('cause', isAiError(error.cause) ? error.cause : undefined)
  copy('providerId', error.providerId ?? ctx.providerId)
  copy('model', error.model ?? ctx.model)
  return new AiError(error.kind, error.message, init)
}
