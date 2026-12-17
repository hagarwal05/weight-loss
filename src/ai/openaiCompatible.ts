/**
 * OpenAI-compatible /chat/completions adapter for Groq, OpenRouter (:free only), and custom
 * endpoints (Qwen/DashScope, Ollama on a LAN, ...). Raw fetch, `Authorization: Bearer`, and ONLY the
 * headers content-type + authorization: Gemini-style preflights allow nothing else, and the official
 * openai SDK adds x-stainless-* headers that fail preflight on some hosts (REPORT §17.1 C).
 *
 * Structured output ladder: response_format json_schema (strict) -> json_object -> plain text with
 * the schema in the prompt. A 400 that complains about response_format steps down one rung, and the
 * rung that worked is remembered per endpoint+model for the session. parseEstimate handles whatever
 * comes back.
 */
import { createFetchContext, type AdapterOptions } from './adapterContext'
import { AiError, type QuotaBucket, type QuotaInfo } from './errors'
import { buildEstimator, type BackendCall, type BackendReply, type ProviderBackend } from './estimator'
import {
  asString,
  httpError,
  isRecord,
  kindForStatus,
  parseDurationMs,
  parseRateLimitHeaders,
  parseRetryAfter,
  pick,
  readBody,
  sendJson,
  sendRequest,
  truncate,
  type TransportContext,
} from './http'
import { CONNECTION_TEST_PROMPT, schemaInstruction, type PromptBundle } from './prompts'
import type { AiProviderConfig, MealEstimator } from './provider'
import { ESTIMATE_JSON_SCHEMA } from './schema'

export type ResponseFormatMode = 'json_schema' | 'json_object' | 'text'
const LADDER: ResponseFormatMode[] = ['json_schema', 'json_object', 'text']
const MAX_TOKENS = 4096

/** Worth stepping down for: the endpoint objecting to the response_format field itself. */
const FORMAT_REJECTED = /response[_ ]?format|json[_ ]?schema|json[_ ]?object|structured|schema|grammar|not supported|unsupported|invalid parameter/i

const sessionFormats = new Map<string, ResponseFormatMode>()
export function resetResponseFormatMemory(): void {
  sessionFormats.clear()
}

export function chatCompletionsUrl(baseUrl: string): string {
  return `${baseUrl.replace(/\/+$/, '')}/chat/completions`
}

export interface ChatBodyParts {
  model: string
  prompt: PromptBundle
  imageBase64?: string
  mode: ResponseFormatMode
  maxTokens?: number
}

/** Exact request body for a chat call. Pure, so tests can pin it. */
export function buildChatBody(parts: ChatBodyParts): Record<string, unknown> {
  const system = parts.mode === 'json_schema' ? parts.prompt.system : `${parts.prompt.system}\n\n${schemaInstruction()}`
  const userContent: unknown = parts.imageBase64
    ? [
        { type: 'text', text: parts.prompt.user },
        { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${parts.imageBase64}` } },
      ]
    : parts.prompt.user
  const body: Record<string, unknown> = {
    model: parts.model.trim(),
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: userContent },
    ],
    temperature: 0.2,
    max_tokens: parts.maxTokens ?? MAX_TOKENS,
    stream: false,
  }
  if (parts.mode === 'json_schema') {
    body.response_format = { type: 'json_schema', json_schema: { name: 'meal_estimate', strict: true, schema: ESTIMATE_JSON_SCHEMA } }
  } else if (parts.mode === 'json_object') {
    body.response_format = { type: 'json_object' }
  }
  return body
}

/** The assistant text from a chat completion (string or content-part array). */
export function extractChatText(json: unknown): string {
  const content = pick(json, 'choices', 0, 'message', 'content')
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .map((part) => (isRecord(part) && (part.type === undefined || part.type === 'text') ? (asString(part.text) ?? '') : ''))
      .join('')
  }
  return ''
}

// ---------- quota ----------

function bucketFrom(source: unknown): QuotaBucket | undefined {
  if (!isRecord(source)) return undefined
  const bucket: QuotaBucket = {}
  for (const key of ['limit', 'remaining', 'used'] as const) {
    const n = Number(source[key])
    if (source[key] !== undefined && source[key] !== null && Number.isFinite(n)) bucket[key] = n
  }
  return Object.keys(bucket).length > 0 ? bucket : undefined
}

/** OpenRouter GET /key: `free_model_daily_requests {used, limit, remaining}` (under `data` or top level). */
export function parseOpenRouterKeyInfo(json: unknown): QuotaInfo | undefined {
  const root = isRecord(pick(json, 'data')) ? pick(json, 'data') : json
  const requests = bucketFrom(pick(root, 'free_model_daily_requests'))
  if (!requests) return undefined
  return { source: 'key-endpoint', scope: 'day', requests }
}

interface ParsedLimitText {
  scope?: 'minute' | 'day'
  metric?: string
  limit?: number
  used?: number
  retryMs?: number
  tokens?: boolean
}

/**
 * Groq: "Rate limit reached for model `x` in organization `o` service tier `on_demand` on requests
 * per day (RPD): Limit 100, Used 100, Requested 1. Please try again in 14m24.5s."
 */
export function parseLimitMessage(message: string): ParsedLimitText {
  const out: ParsedLimitText = {}
  const per = message.match(/(requests|tokens) per (minute|day|hour|second)\s*\(([A-Z]+)\)/i)
  if (per) {
    out.tokens = per[1]!.toLowerCase() === 'tokens'
    out.scope = per[2]!.toLowerCase() === 'day' ? 'day' : 'minute'
    out.metric = per[3]
  } else if (/per[- ]day|daily|free-models-per-day/i.test(message)) out.scope = 'day'
  else if (/per[- ]minute/i.test(message)) out.scope = 'minute'
  const limit = message.match(/Limit\s+(\d+)/i)
  if (limit) out.limit = Number(limit[1])
  const used = message.match(/Used\s+(\d+)/i)
  if (used) out.used = Number(used[1])
  const retry = message.match(/try again in\s+([0-9hms.]+)/i)
  const ms = parseDurationMs(retry?.[1]?.replace(/\.$/, ''))
  if (ms !== undefined) out.retryMs = ms
  return out
}

function errorBody(json: unknown): { message: string; code?: string; type?: string } {
  const error = pick(json, 'error')
  if (typeof error === 'string') return { message: error }
  const message = asString(pick(error, 'message')) ?? asString(pick(json, 'message')) ?? ''
  const codeRaw = pick(error, 'code')
  const out: { message: string; code?: string; type?: string } = { message }
  if (typeof codeRaw === 'string' || typeof codeRaw === 'number') out.code = String(codeRaw)
  const type = asString(pick(error, 'type'))
  if (type) out.type = type
  return out
}

/** OpenRouter wraps the upstream headers: error.metadata.headers { X-RateLimit-Limit, -Remaining, -Reset (epoch ms) }. */
function openRouterReset(json: unknown, now: number): number | undefined {
  const headers = pick(json, 'error', 'metadata', 'headers')
  if (!isRecord(headers)) return undefined
  const reset = Number(headers['X-RateLimit-Reset'] ?? headers['x-ratelimit-reset'])
  if (!Number.isFinite(reset) || reset <= 0) return undefined
  const ms = reset > 1e12 ? reset - now : reset > 1e9 ? reset * 1000 - now : reset * 1000
  return ms > 0 ? Math.min(Math.round(ms), 24 * 3_600_000) : undefined
}

export function openAiHttpError(
  ctx: TransportContext,
  response: { status: number; headers: Headers },
  json: unknown,
  rawText: string,
  model: string,
  now: number = Date.now(),
): AiError {
  const { status } = response
  const body = errorBody(json)
  const text = body.message || truncate(rawText, 200) || `HTTP ${status}`
  const label = ctx.label

  if (status === 429) {
    const parsed = parseLimitMessage(text)
    const retryAfterMs = parseRetryAfter(response.headers) ?? parsed.retryMs ?? openRouterReset(json, now)
    const header = parseRateLimitHeaders(response.headers)
    const quota: QuotaInfo = { source: header ? 'headers' : 'error-body', scope: parsed.scope ?? 'unknown', model }
    if (header?.requests) quota.requests = header.requests
    if (header?.tokens) quota.tokens = header.tokens
    if (parsed.metric) quota.metric = parsed.metric
    if (parsed.limit !== undefined) {
      const bucket: QuotaBucket = { limit: parsed.limit, remaining: 0 }
      if (parsed.used !== undefined) bucket.used = parsed.used
      if (retryAfterMs !== undefined) bucket.resetAfterMs = retryAfterMs
      if (parsed.tokens) quota.tokens = { ...quota.tokens, ...bucket }
      else quota.requests = { ...quota.requests, ...bucket }
    }
    const where = parsed.scope === 'day' ? 'daily' : parsed.scope === 'minute' ? 'per-minute' : ''
    const wait = retryAfterMs !== undefined ? ` Try again in ${formatWaitShort(retryAfterMs)}.` : ''
    const init: Parameters<typeof httpError>[3] = { status, quota, code: parsed.metric ?? 'rate-limit', model }
    if (retryAfterMs !== undefined) init.retryAfterMs = retryAfterMs
    return httpError(ctx, 'rate-limit', `${label}'s free ${where ? `${where} ` : ''}limit is used up for ${model}.${wait}`.replace('  ', ' '), init)
  }
  if (status === 401 || status === 403) {
    return httpError(ctx, 'auth', `${label} didn't accept that API key. Check it in Settings.`, { status, code: 'auth', model })
  }
  if (status === 402) {
    // Never nudge towards paying (DECISIONS D6): free models shouldn't need credits.
    return httpError(ctx, 'request', `${label} says this account needs credits for that request. Pick a free (":free") model, or use another provider.`, { status, code: 'payment-required', model })
  }
  if (status === 404) {
    return httpError(ctx, 'request', `${label} doesn't know the model "${model}" (or it has no free endpoint right now). Model names change often; update it in Settings.`, { status, code: 'model-not-found', model })
  }
  if (status === 413) {
    return httpError(ctx, 'request', `${label} says the photo is too large to process.`, { status, code: 'too-large', model })
  }
  if (status >= 500) {
    const init: Parameters<typeof httpError>[3] = { status, model }
    const retryAfterMs = parseRetryAfter(response.headers)
    if (retryAfterMs !== undefined) init.retryAfterMs = retryAfterMs
    return httpError(ctx, 'server', `${label} is having trouble right now (HTTP ${status}). Try again in a moment.`, init)
  }
  if (status === 400 && /decommissioned|no longer supported|does not exist|model_not_found|not found/i.test(`${text} ${body.code ?? ''}`)) {
    return httpError(ctx, 'request', `${label} doesn't accept the model "${model}" any more. Model names change often; update it in Settings.`, { status, code: 'model-not-found', model })
  }
  return httpError(ctx, kindForStatus(status), `${label} couldn't process that request: ${text}`, { status, model })
}

function formatWaitShort(ms: number): string {
  const seconds = Math.ceil(ms / 1000)
  if (seconds < 90) return `${seconds} s`
  const minutes = Math.ceil(seconds / 60)
  return minutes < 90 ? `${minutes} min` : `${Math.round(minutes / 60)} h`
}

/** Some gateways (OpenRouter) answer 200 with { error: {...} } when the upstream provider failed. */
function inBandStatus(json: unknown): number | undefined {
  const error = pick(json, 'error')
  if (!isRecord(error)) return undefined
  const code = Number(error.code)
  return Number.isInteger(code) && code >= 400 && code < 600 ? code : 502
}

// ---------- backend ----------

export function createOpenAiBackend(config: AiProviderConfig, options: AdapterOptions = {}): ProviderBackend {
  const url = chatCompletionsUrl(config.baseUrl)
  const nowFn = options.now ?? (() => Date.now())

  async function post(key: string, body: Record<string, unknown>, signal: AbortSignal | undefined) {
    const ctx = createFetchContext(config, [key], options)
    const result = await sendJson(ctx, {
      url,
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body,
      ...(signal ? { signal } : {}),
    })
    return { ctx, ...result }
  }

  async function run(call: BackendCall): Promise<BackendReply> {
    const memoryKey = `${config.baseUrl}|${call.model}`
    let rung = LADDER.indexOf(sessionFormats.get(memoryKey) ?? 'json_schema')

    for (;;) {
      const mode = LADDER[rung]!
      const parts: ChatBodyParts = { model: call.model, prompt: call.prompt, mode }
      if (call.imageBase64) parts.imageBase64 = call.imageBase64
      const { ctx, response, json, text } = await post(call.key, buildChatBody(parts), call.signal)

      const failureStatus = response.ok ? inBandStatus(json) : response.status
      if (failureStatus === undefined) {
        sessionFormats.set(memoryKey, mode)
        const quota = parseRateLimitHeaders(response.headers)
        const finish = asString(pick(json, 'choices', 0, 'finish_reason'))
        const answer = extractChatText(json)
        if (!answer.trim()) {
          if (finish === 'content_filter') {
            throw new AiError('blocked', `${config.label}'s safety filter declined to analyse that. Try a different photo, or enter the meal manually.`, { providerId: config.id, model: call.model })
          }
          throw new AiError('schema', `${config.label} returned an empty answer${finish === 'length' ? ' (it ran out of room to answer)' : ''}. Try again, or enter the meal manually.`, { providerId: config.id, model: call.model })
        }
        if (finish === 'content_filter') {
          throw new AiError('blocked', `${config.label}'s safety filter declined to analyse that.`, { providerId: config.id, model: call.model })
        }
        return quota ? { text: answer, quota } : { text: answer }
      }

      const errorText = errorBody(json).message || text
      if (
        (failureStatus === 400 || failureStatus === 422) &&
        mode !== 'text' &&
        rung < LADDER.length - 1 &&
        FORMAT_REJECTED.test(errorText) &&
        !/api key|unauthorized/i.test(errorText)
      ) {
        rung += 1
        continue
      }
      const headers = response.ok ? new Headers() : response.headers
      throw openAiHttpError(ctx, { status: failureStatus, headers }, json, text, call.model, nowFn())
    }
  }

  return {
    call: run,

    async test({ key, model, signal }) {
      const body = buildChatBody({ model, prompt: { system: '', user: CONNECTION_TEST_PROMPT }, mode: 'text', maxTokens: 16 })
      body.messages = [{ role: 'user', content: CONNECTION_TEST_PROMPT }]
      const { ctx, response, json, text } = await post(key, body, signal)
      const status = response.ok ? inBandStatus(json) : response.status
      if (status !== undefined) throw openAiHttpError(ctx, { status, headers: response.ok ? new Headers() : response.headers }, json, text, model, nowFn())
      let quota = parseRateLimitHeaders(response.headers)
      let message = `Connected. Your ${config.label} key works.`

      if (/(^|\.)openrouter\.ai$/i.test(hostOf(config.baseUrl))) {
        // Free-model counters (best effort: failure here must not fail a test that already passed).
        try {
          const keyCtx = createFetchContext(config, [key], options)
          const info = await sendRequest(keyCtx, {
            url: `${config.baseUrl.replace(/\/+$/, '')}/key`,
            method: 'GET',
            headers: { authorization: `Bearer ${key}` },
            ...(signal ? { signal } : {}),
          })
          if (info.ok) {
            const counters = parseOpenRouterKeyInfo((await readBody(info)).json)
            if (counters) {
              quota = counters
              const remaining = counters.requests?.remaining
              const limit = counters.requests?.limit
              if (remaining !== undefined && limit !== undefined) message += ` ${remaining} of ${limit} free requests left today.`
            }
          }
        } catch (error) {
          if (error instanceof AiError && error.kind === 'aborted') throw error
        }
      }
      return quota ? { message, quota } : { message }
    },
  }
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return ''
  }
}

export function createOpenAiCompatibleEstimator(
  config: AiProviderConfig,
  options: AdapterOptions & { getKey: () => Promise<string | null> },
): MealEstimator {
  return buildEstimator(config, createOpenAiBackend(config, options), { getKey: options.getKey, ...(options.now ? { now: options.now } : {}) })
}
