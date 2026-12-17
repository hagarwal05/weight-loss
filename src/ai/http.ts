/**
 * Shared transport helpers for the provider adapters: fetch with timeout + abort, error
 * classification, rate-limit header parsing and secret redaction. Keys only ever travel in a
 * request header, and everything that can end up in a message goes through redactSecrets().
 */
import { AiError, type AiErrorInit, type AiErrorKind, type QuotaBucket, type QuotaInfo } from './errors'

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

/** Late-bound so tests can stub globalThis.fetch and so `this` is never lost. */
export const defaultFetch: FetchLike = (input, init) => globalThis.fetch(input, init)

export const DEFAULT_TIMEOUT_MS = 60_000
const MAX_RETRY_AFTER_MS = 24 * 60 * 60 * 1000

// ---------- secrets ----------

const KEY_SHAPES: RegExp[] = [
  /AIza[0-9A-Za-z_-]{20,}/g, // Google
  /gsk_[0-9A-Za-z]{20,}/g, // Groq
  /sk-or-v1-[0-9a-fA-F]{16,}/g, // OpenRouter
  /sk-[A-Za-z0-9_-]{20,}/g, // OpenAI-style (DashScope keys are sk-... too)
  /Bearer\s+[A-Za-z0-9._~+/=-]{12,}/gi,
  /([?&](?:api[_-]?)?key=)[^&\s"']+/gi,
  /(x-goog-api-key["']?\s*[:=]\s*["']?)[^\s"',}]+/gi,
]

/** Remove the known secret(s) and anything that looks like an API key from provider-supplied text. */
export function redactSecrets(text: string, secrets: readonly string[] = []): string {
  let out = text
  for (const secret of secrets) {
    if (secret.length >= 6) out = out.split(secret).join('[redacted]')
  }
  for (const shape of KEY_SHAPES) {
    out = out.replace(shape, (...args: unknown[]) => (typeof args[1] === 'string' ? `${args[1]}[redacted]` : '[redacted]'))
  }
  return out
}

export function truncate(text: string, max = 240): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

// ---------- durations / headers ----------

/** '4h58m5.4s', '17885s', '59s', '250ms', '2m59.56s'; a bare number means seconds. */
export function parseDurationMs(text: string | null | undefined): number | undefined {
  if (!text) return undefined
  const trimmed = text.trim()
  if (/^\d+(\.\d+)?$/.test(trimmed)) return clampMs(Number(trimmed) * 1000)
  let total = 0
  let matched = false
  for (const m of trimmed.matchAll(/(\d+(?:\.\d+)?)(ms|h|m|s)/g)) {
    matched = true
    const value = Number(m[1])
    total += m[2] === 'ms' ? value : m[2] === 's' ? value * 1000 : m[2] === 'm' ? value * 60_000 : value * 3_600_000
  }
  return matched ? clampMs(total) : undefined
}

function clampMs(ms: number): number | undefined {
  if (!Number.isFinite(ms) || ms < 0) return undefined
  return Math.min(Math.round(ms), MAX_RETRY_AFTER_MS)
}

export function parseRetryAfter(headers: Headers, now: number = Date.now()): number | undefined {
  const ms = headers.get('retry-after-ms')
  if (ms && /^\d+(\.\d+)?$/.test(ms.trim())) return clampMs(Number(ms))
  const value = headers.get('retry-after')
  if (!value) return undefined
  if (/^\d+(\.\d+)?$/.test(value.trim())) return clampMs(Number(value) * 1000)
  const date = Date.parse(value)
  return Number.isNaN(date) ? undefined : clampMs(date - now)
}

function num(value: string | null): number | undefined {
  if (value === null || value.trim() === '') return undefined
  const n = Number(value)
  return Number.isFinite(n) ? n : undefined
}

/**
 * x-ratelimit-* headers (Groq: requests are per DAY, tokens per MINUTE; OpenAI-style elsewhere).
 * Returns undefined when the provider sent none.
 */
export function parseRateLimitHeaders(headers: Headers): QuotaInfo | undefined {
  const requests: QuotaBucket = {}
  const tokens: QuotaBucket = {}
  const set = <K extends keyof QuotaBucket>(bucket: QuotaBucket, key: K, value: QuotaBucket[K]) => {
    if (value !== undefined) bucket[key] = value
  }
  set(requests, 'limit', num(headers.get('x-ratelimit-limit-requests')))
  set(requests, 'remaining', num(headers.get('x-ratelimit-remaining-requests')))
  set(requests, 'resetAfterMs', parseDurationMs(headers.get('x-ratelimit-reset-requests')))
  set(tokens, 'limit', num(headers.get('x-ratelimit-limit-tokens')))
  set(tokens, 'remaining', num(headers.get('x-ratelimit-remaining-tokens')))
  set(tokens, 'resetAfterMs', parseDurationMs(headers.get('x-ratelimit-reset-tokens')))
  const hasRequests = Object.keys(requests).length > 0
  const hasTokens = Object.keys(tokens).length > 0
  if (!hasRequests && !hasTokens) return undefined
  const info: QuotaInfo = { source: 'headers' }
  if (hasRequests) info.requests = requests
  if (hasTokens) info.tokens = tokens
  return info
}

// ---------- request execution ----------

export interface TransportContext {
  providerId: string
  label: string
  /** Pasted key(s) to scrub from any text that could reach a message. */
  secrets: readonly string[]
  fetchImpl: FetchLike
  /** Browser access not verified (OpenRouter, custom hosts): network failures get a CORS probe. */
  corsUnverified?: boolean
  timeoutMs?: number
  /** Overridable for tests. */
  isOnline?: () => boolean
}

export interface RequestSpec {
  url: string
  method: 'GET' | 'POST'
  headers: Record<string, string>
  body?: unknown
  signal?: AbortSignal
}

function browserOnline(): boolean {
  return typeof navigator === 'undefined' || navigator.onLine !== false
}

/** Merge a caller signal with a timeout; `timedOut()` tells the two apart afterwards. */
function withTimeout(signal: AbortSignal | undefined, ms: number) {
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, ms)
  const onAbort = () => controller.abort()
  if (signal?.aborted) controller.abort()
  else signal?.addEventListener('abort', onAbort, { once: true })
  return {
    signal: controller.signal,
    timedOut: () => timedOut,
    done: () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
    },
  }
}

function abortedOrTimedOut(ctx: TransportContext, spec: RequestSpec, timedOut: boolean): AiError | undefined {
  if (spec.signal?.aborted) return new AiError('aborted', 'Cancelled.', { providerId: ctx.providerId })
  if (timedOut) {
    return new AiError('network', `${ctx.label} did not answer in time. Check your connection and try again.`, { providerId: ctx.providerId })
  }
  return undefined
}

function buildInit(spec: RequestSpec, signal: AbortSignal): RequestInit {
  const init: RequestInit = {
    method: spec.method,
    headers: spec.headers,
    signal,
    // No cookies. Origin-only referrer (never a path): referrer-restricted Google keys still work.
    credentials: 'omit',
    referrerPolicy: 'strict-origin',
    // Deliberately NO `cache` option: no-store/no-cache/reload make browsers add Cache-Control and
    // Pragma request headers, which Google's strict CORS preflight rejects (REPORT §17.1 C). POSTs
    // are never cached anyway.
  }
  if (spec.body !== undefined) init.body = JSON.stringify(spec.body)
  return init
}

export interface JsonResponse extends ParsedBody {
  response: Response
}

/**
 * Perform the request AND read its body under one timeout/abort scope. Resolves with ANY HTTP
 * response (adapters map statuses); throws AiError only for transport failures: 'aborted',
 * 'network' (incl. timeouts) or 'cors-suspected'.
 */
export async function sendJson(ctx: TransportContext, spec: RequestSpec): Promise<JsonResponse> {
  const timeout = withTimeout(spec.signal, ctx.timeoutMs ?? DEFAULT_TIMEOUT_MS)
  let response: Response
  try {
    response = await ctx.fetchImpl(spec.url, buildInit(spec, timeout.signal))
  } catch (error) {
    const stopped = abortedOrTimedOut(ctx, spec, timeout.timedOut())
    timeout.done()
    throw stopped ?? (await classifyNetworkFailure(ctx, spec.url, error))
  }
  try {
    const body = await readBody(response)
    // A body cut short by abort/timeout reads as empty; report the real cause, not "empty answer".
    const stopped = abortedOrTimedOut(ctx, spec, timeout.timedOut())
    if (stopped) throw stopped
    return { response, ...body }
  } finally {
    timeout.done()
  }
}

/** Fire-and-forget style request (the no-cors reachability probe, GET /key): headers only, no body parsing. */
export async function sendRequest(ctx: TransportContext, spec: RequestSpec): Promise<Response> {
  const timeout = withTimeout(spec.signal, ctx.timeoutMs ?? DEFAULT_TIMEOUT_MS)
  try {
    return await ctx.fetchImpl(spec.url, buildInit(spec, timeout.signal))
  } catch (error) {
    throw abortedOrTimedOut(ctx, spec, timeout.timedOut()) ?? (await classifyNetworkFailure(ctx, spec.url, error))
  } finally {
    timeout.done()
  }
}

/** Safari reports every blocked/failed fetch as TypeError "Load failed", so say what it usually means. */
export async function classifyNetworkFailure(ctx: TransportContext, url: string, error: unknown): Promise<AiError> {
  const online = (ctx.isOnline ?? browserOnline)()
  const detail = error instanceof Error ? truncate(redactSecrets(error.message, ctx.secrets), 80) : ''
  const shown = detail ? ` ("${detail}")` : ''
  if (!online) {
    return new AiError('network', `You appear to be offline, so ${ctx.label} can't be reached.`, { providerId: ctx.providerId })
  }
  if (ctx.corsUnverified && (await reachableWithoutCors(ctx, url))) {
    return new AiError(
      'cors-suspected',
      `${ctx.label} is reachable but the browser blocked the reply${shown}. This provider probably doesn't allow requests from web apps (CORS), so it can't be used here.`,
      { providerId: ctx.providerId },
    )
  }
  return new AiError(
    'network',
    `Couldn't reach ${ctx.label}${shown}. On iPhone "Load failed" usually means you're offline, on a network that blocks the provider, or the provider doesn't allow browser requests (CORS).`,
    { providerId: ctx.providerId },
  )
}

/** An opaque no-cors GET succeeds when the host is up even if CORS would block reading it. */
async function reachableWithoutCors(ctx: TransportContext, url: string): Promise<boolean> {
  try {
    const origin = new URL(url).origin
    await ctx.fetchImpl(`${origin}/`, { method: 'GET', mode: 'no-cors', credentials: 'omit' })
    return true
  } catch {
    return false
  }
}

export interface ParsedBody {
  text: string
  json: unknown
}

/** Never throws: a non-JSON body (captive portal, wrong base URL) yields json undefined. */
export async function readBody(response: Response): Promise<ParsedBody> {
  let text = ''
  try {
    text = await response.text()
  } catch {
    // body already consumed or stream error
  }
  let json: unknown
  try {
    json = text ? JSON.parse(text) : undefined
  } catch {
    json = undefined
  }
  return { text, json }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function pick(value: unknown, ...path: Array<string | number>): unknown {
  let current: unknown = value
  for (const step of path) {
    if (typeof step === 'number') {
      if (!Array.isArray(current)) return undefined
      current = current[step]
    } else {
      if (!isRecord(current)) return undefined
      current = current[step]
    }
  }
  return current
}

export function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

/** Generic status -> kind mapping; adapters refine it with provider-specific bodies first. */
export function kindForStatus(status: number): AiErrorKind {
  if (status === 401 || status === 403) return 'auth'
  if (status === 429) return 'rate-limit'
  if (status >= 500) return 'server'
  return 'request'
}

export function httpError(
  ctx: Pick<TransportContext, 'providerId' | 'label' | 'secrets'>,
  kind: AiErrorKind,
  message: string,
  init: AiErrorInit = {},
): AiError {
  return new AiError(kind, truncate(redactSecrets(message, ctx.secrets), 400), { providerId: ctx.providerId, ...init })
}
