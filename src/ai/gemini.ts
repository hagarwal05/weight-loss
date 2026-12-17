/**
 * Gemini native REST adapter (REPORT §17.1, §17.2). Browser-direct, key in the x-goog-api-key
 * HEADER only (never ?key=), raw fetch, no Api-Revision header (its CORS preflight returns 403).
 *
 * Endpoint: the Interactions API (`POST /v1beta/interactions`, GA and Google-recommended) by
 * default, `generateContent` (legacy but fully supported) via config.apiVariant. No sampling
 * parameters are sent (deprecated on 3.5 Flash-Lite and newer).
 *
 * Gemma models on the Gemini API are not documented to accept system instructions or structured
 * output, so they get the plain mode: one flattened user prompt with the schema spelled out in
 * text, parsed by parseEstimate. Any model that answers 400 to the structured request is retried
 * once in that plain mode and remembered for the session.
 */
import { AiError, type QuotaInfo } from './errors'
import { createFetchContext, type AdapterOptions } from './adapterContext'
import { buildEstimator, type BackendCall, type BackendReply, type ProviderBackend } from './estimator'
import {
  asString,
  httpError,
  isRecord,
  kindForStatus,
  parseDurationMs,
  parseRetryAfter,
  pick,
  sendJson,
  truncate,
  type TransportContext,
} from './http'
import { CONNECTION_TEST_PROMPT, flattenPrompt, withSchemaInPrompt, type PromptBundle } from './prompts'
import type { AiProviderConfig, MealEstimator } from './provider'
import { ESTIMATE_JSON_SCHEMA_LOOSE } from './schema'

export const GEMINI_ORIGIN = 'https://generativelanguage.googleapis.com'
const MAX_OUTPUT_TOKENS = 4096

/** structured: system instruction + native JSON schema. plain: schema in the prompt text. bare: the prompt only (connection test). */
export type GeminiMode = 'structured' | 'plain' | 'bare'

/** Gemma on the Gemini API: assume no system instruction and no JSON mode until proven otherwise. */
export function defaultModeFor(model: string): GeminiMode {
  return /^(models\/)?gemma/i.test(model.trim()) ? 'plain' : 'structured'
}

/** Downgrade triggers: the API rejecting a field we sent, as opposed to a bad key or quota. */
const UNSUPPORTED_FIELD = /json mode|response[_ ]?(mime|format|schema|json)|developer instruction|system[_ ]?instruction|structured output|not enabled for|not supported for|unsupported/i

const sessionModes = new Map<string, GeminiMode>()
export function resetGeminiModeMemory(): void {
  sessionModes.clear()
}

function bareModel(model: string): string {
  return model.trim().replace(/^models\//, '')
}

export function endpointUrl(config: Pick<AiProviderConfig, 'baseUrl' | 'apiVariant'>, model: string): string {
  const base = config.baseUrl.replace(/\/+$/, '')
  if (config.apiVariant === 'generateContent') return `${base}/v1beta/models/${encodeURIComponent(bareModel(model))}:generateContent`
  return `${base}/v1beta/interactions`
}

export interface GeminiRequestParts {
  prompt: PromptBundle
  imageBase64?: string
  mode: GeminiMode
  variant: 'interactions' | 'generateContent'
  model: string
}

/** Exact request body for each variant. Pure, so the tests can pin the shape. */
export function buildGeminiBody(parts: GeminiRequestParts): Record<string, unknown> {
  const structured = parts.mode === 'structured'
  const prompt = parts.mode === 'plain' ? withSchemaInPrompt(parts.prompt) : parts.prompt
  const userText = structured ? prompt.user : parts.mode === 'bare' ? prompt.user : flattenPrompt(prompt)

  if (parts.variant === 'generateContent') {
    const userParts: unknown[] = []
    if (parts.imageBase64) userParts.push({ inline_data: { mime_type: 'image/jpeg', data: parts.imageBase64 } })
    userParts.push({ text: userText })
    const body: Record<string, unknown> = { contents: [{ role: 'user', parts: userParts }] }
    if (structured) body.systemInstruction = { parts: [{ text: prompt.system }] }
    const generationConfig: Record<string, unknown> = { maxOutputTokens: MAX_OUTPUT_TOKENS }
    if (structured) {
      generationConfig.responseMimeType = 'application/json'
      generationConfig.responseJsonSchema = ESTIMATE_JSON_SCHEMA_LOOSE
    }
    body.generationConfig = generationConfig
    return body
  }

  const input: unknown[] = [{ type: 'text', text: userText }]
  if (parts.imageBase64) input.push({ type: 'image', data: parts.imageBase64, mime_type: 'image/jpeg' })
  const body: Record<string, unknown> = {
    model: bareModel(parts.model),
    // Free-tier stored interactions are retained for a day by default; nothing here needs a follow-up.
    store: false,
    input,
    generation_config: { max_output_tokens: MAX_OUTPUT_TOKENS },
  }
  if (structured) {
    body.system_instruction = prompt.system
    body.response_format = { type: 'text', mime_type: 'application/json', schema: ESTIMATE_JSON_SCHEMA_LOOSE }
  }
  return body
}

// ---------- response parsing ----------

const BLOCK_REASON = /"(?:blockReason|finishReason|finish_reason|block_reason)"\s*:\s*"(?:SAFETY|PROHIBITED_CONTENT|BLOCKLIST|IMAGE_SAFETY|SPII|RECITATION)"/i

function textParts(parts: unknown): string[] {
  if (!Array.isArray(parts)) return []
  const out: string[] = []
  for (const part of parts) {
    if (!isRecord(part)) continue
    if (part.thought === true) continue // thinking summaries are not the answer
    if (part.type !== undefined && part.type !== 'text') continue
    const text = asString(part.text)
    if (text) out.push(text)
  }
  return out
}

/** Interactions: steps[type=model_output].content[type=text]; generateContent: candidates[0].content.parts[]. */
export function extractGeminiText(json: unknown): string {
  const chunks: string[] = []
  const steps = pick(json, 'steps')
  if (Array.isArray(steps)) {
    for (const step of steps) {
      if (isRecord(step) && step.type === 'model_output') chunks.push(...textParts(step.content))
    }
  }
  if (chunks.length === 0) {
    const outputs = pick(json, 'outputs')
    if (Array.isArray(outputs)) chunks.push(...textParts(outputs))
  }
  if (chunks.length === 0) {
    const candidates = pick(json, 'candidates')
    if (Array.isArray(candidates)) {
      for (const candidate of candidates.slice(0, 1)) chunks.push(...textParts(pick(candidate, 'content', 'parts')))
    }
  }
  return chunks.join('')
}

/** Google RPC error body: { error: { code, message, status, details: [...] } }. */
export interface GeminiErrorInfo {
  message: string
  status?: string
  reason?: string
  quotaId?: string
  quotaMetric?: string
  quotaValue?: number
  quotaModel?: string
  retryDelayMs?: number
}

export function parseGeminiError(json: unknown): GeminiErrorInfo {
  const error = pick(json, 'error')
  const info: GeminiErrorInfo = { message: asString(pick(error, 'message')) ?? '' }
  const status = asString(pick(error, 'status'))
  if (status) info.status = status
  const details = pick(error, 'details')
  if (Array.isArray(details)) {
    for (const detail of details) {
      if (!isRecord(detail)) continue
      const type = asString(detail['@type']) ?? ''
      if (type.endsWith('ErrorInfo')) {
        const reason = asString(detail.reason)
        if (reason) info.reason = reason
      } else if (type.endsWith('QuotaFailure')) {
        const violation = pick(detail, 'violations', 0)
        const quotaId = asString(pick(violation, 'quotaId'))
        if (quotaId) info.quotaId = quotaId
        const metric = asString(pick(violation, 'quotaMetric'))
        if (metric) info.quotaMetric = metric
        const value = Number(pick(violation, 'quotaValue'))
        if (Number.isFinite(value)) info.quotaValue = value
        const model = asString(pick(violation, 'quotaDimensions', 'model'))
        if (model) info.quotaModel = model
      } else if (type.endsWith('RetryInfo')) {
        const delay = parseDurationMs(asString(detail.retryDelay))
        if (delay !== undefined) info.retryDelayMs = delay
      }
    }
  }
  if (info.retryDelayMs === undefined) {
    // "Please retry in 4h58m5.403971071s." in the message text.
    const match = info.message.match(/retry in ([0-9hms.]+?)\.?(?:\s|$)/i)
    const delay = parseDurationMs(match?.[1])
    if (delay !== undefined) info.retryDelayMs = delay
  }
  return info
}

function quotaFrom(info: GeminiErrorInfo, model: string): QuotaInfo | undefined {
  if (!info.quotaId && !info.quotaMetric && info.retryDelayMs === undefined) return undefined
  const id = info.quotaId ?? ''
  const scope = /PerDay/i.test(id) || /per day|daily/i.test(info.message) ? 'day' : /PerMinute/i.test(id) ? 'minute' : 'unknown'
  const quota: QuotaInfo = { source: 'error-body', scope, model: info.quotaModel ?? model }
  if (id || info.quotaMetric) quota.metric = id || info.quotaMetric!
  const bucket: NonNullable<QuotaInfo['requests']> = {}
  if (info.quotaValue !== undefined) {
    bucket.limit = info.quotaValue
    bucket.remaining = 0
  }
  if (info.retryDelayMs !== undefined) bucket.resetAfterMs = info.retryDelayMs
  if (Object.keys(bucket).length > 0) {
    if (/Token/i.test(id)) quota.tokens = bucket
    else quota.requests = bucket
  }
  return quota
}

/** Map a non-2xx Gemini response to a typed error. Secrets are scrubbed from provider text. */
export function geminiHttpError(
  ctx: TransportContext,
  response: { status: number; headers: Headers },
  json: unknown,
  rawText: string,
  model: string,
): AiError {
  const info = parseGeminiError(json)
  const { status } = response
  const text = info.message || truncate(rawText, 200) || `HTTP ${status}`

  if (status === 429) {
    const retryAfterMs = info.retryDelayMs ?? parseRetryAfter(response.headers)
    const quota = quotaFrom(info, model)
    const where = quota?.scope === 'day' ? 'daily' : quota?.scope === 'minute' ? 'per-minute' : ''
    const wait = retryAfterMs !== undefined ? ` Try again in ${formatWait(retryAfterMs)}.` : ''
    const init: Parameters<typeof httpError>[3] = { status, code: info.quotaId ?? 'rate-limit', model }
    if (retryAfterMs !== undefined) init.retryAfterMs = retryAfterMs
    if (quota) init.quota = quota
    return httpError(ctx, 'rate-limit', `Gemini's free ${where ? `${where} ` : ''}limit is used up for ${model}.${wait}`.replace('  ', ' '), init)
  }

  if (status === 400 && (info.reason === 'API_KEY_INVALID' || /api key (not valid|expired|invalid)/i.test(text))) {
    return httpError(ctx, 'auth', "Google didn't accept that API key. Check it in Settings.", { status, code: 'key-invalid', model })
  }
  if (status === 401 || status === 403) {
    if (info.reason === 'FREE_TIER_VERIFICATION_REQUIRED' || /must be verified before it can use the Gemini API Free tier/i.test(text)) {
      const url = text.match(/https:\/\/aistudio\.google\.com\/verify[^\s,]*/)?.[0]?.replace(/[.,]+$/, '')
      const init: Parameters<typeof httpError>[3] = { status, code: 'free-tier-verification', model }
      if (url) init.verifyUrl = url
      return httpError(ctx, 'auth', 'Google wants this project verified before it allows the free tier. Open the verification page on this phone and scan the QR code (no card needed).', init)
    }
    if (/leaked/i.test(text)) {
      return httpError(ctx, 'auth', 'Google reports this API key as leaked. Create a new key in AI Studio and paste it in Settings.', { status, code: 'key-leaked', model })
    }
    if (/access restricted|not supported in your region|location is not supported/i.test(text)) {
      return httpError(ctx, 'auth', "The Gemini API isn't available in this region or network (a VPN can cause this).", { status, code: 'region', model })
    }
    return httpError(ctx, 'auth', "Google rejected the request. The key may be wrong, restricted, or not allowed to use this model.", { status, code: 'auth', model })
  }
  if (status === 404) {
    return httpError(ctx, 'request', `Gemini doesn't know the model "${model}". Model names change every few months; update it in Settings.`, { status, code: 'model-not-found', model })
  }
  if (status >= 500) {
    const retryAfterMs = info.retryDelayMs ?? parseRetryAfter(response.headers)
    const init: Parameters<typeof httpError>[3] = { status, model }
    if (retryAfterMs !== undefined) init.retryAfterMs = retryAfterMs
    return httpError(ctx, 'server', `Gemini is having trouble right now (HTTP ${status}). Try again in a moment.`, init)
  }
  return httpError(ctx, kindForStatus(status), `Gemini couldn't process that request: ${text}`, { status, model })
}

export function formatWait(ms: number): string {
  const seconds = Math.ceil(ms / 1000)
  if (seconds < 90) return `${seconds} s`
  const minutes = Math.ceil(seconds / 60)
  if (minutes < 90) return `${minutes} min`
  return `${Math.round(minutes / 60)} h`
}

// ---------- backend ----------

export function createGeminiBackend(config: AiProviderConfig, options: AdapterOptions = {}): ProviderBackend {
  const variant = config.apiVariant ?? 'interactions'

  function transport(key: string): TransportContext {
    return createFetchContext(config, [key], options)
  }

  async function post(model: string, key: string, body: Record<string, unknown>, signal: AbortSignal | undefined) {
    const ctx = transport(key)
    const result = await sendJson(ctx, {
      url: endpointUrl(config, model),
      method: 'POST',
      // The key is a header value only: it never touches the URL or the body.
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body,
      ...(signal ? { signal } : {}),
    })
    return { ctx, ...result }
  }

  async function run(call: BackendCall): Promise<BackendReply> {
    const memoryKey = `${config.baseUrl}|${variant}|${call.model}`
    let mode = sessionModes.get(memoryKey) ?? defaultModeFor(call.model)

    for (let attempt = 0; attempt < 2; attempt++) {
      const parts: GeminiRequestParts = { prompt: call.prompt, mode, variant, model: call.model }
      if (call.imageBase64) parts.imageBase64 = call.imageBase64
      const { ctx, response, json, text } = await post(call.model, call.key, buildGeminiBody(parts), call.signal)

      if (response.ok) {
        sessionModes.set(memoryKey, mode)
        const answer = extractGeminiText(json)
        if (!answer) {
          if (BLOCK_REASON.test(text)) {
            throw new AiError('blocked', "Google's safety filter declined to analyse that. Try a different photo, or enter the meal manually.", {
              providerId: config.id,
              model: call.model,
            })
          }
          throw new AiError('schema', 'Gemini returned an empty answer. Try again, or enter the meal manually.', {
            providerId: config.id,
            model: call.model,
          })
        }
        return { text: answer }
      }

      const info = parseGeminiError(json)
      if (response.status === 400 && mode === 'structured' && attempt === 0 && UNSUPPORTED_FIELD.test(info.message) && info.reason !== 'API_KEY_INVALID') {
        mode = 'plain'
        sessionModes.set(memoryKey, 'plain')
        continue
      }
      throw geminiHttpError(ctx, response, json, text, call.model)
    }
    throw new AiError('request', 'Gemini rejected the request.', { providerId: config.id, model: call.model })
  }

  return {
    call: run,

    async test({ key, model, signal }) {
      // A one-token text call on the real endpoint: validates key, model id and CORS together
      // (a GET /models probe would need its own preflight, which isn't verified for this host).
      const body = buildGeminiBody({
        prompt: { system: '', user: CONNECTION_TEST_PROMPT },
        mode: 'bare',
        variant,
        model,
      })
      if (variant === 'interactions') body.generation_config = { max_output_tokens: 16 }
      else body.generationConfig = { maxOutputTokens: 16 }
      const { ctx, response, json, text } = await post(model, key, body, signal)
      if (!response.ok) throw geminiHttpError(ctx, response, json, text, model)
      return { message: 'Connected. Your Gemini key works.' }
    },
  }
}

export function createGeminiEstimator(config: AiProviderConfig, options: AdapterOptions & { getKey: () => Promise<string | null> }): MealEstimator {
  return buildEstimator(config, createGeminiBackend(config, options), { getKey: options.getKey, ...(options.now ? { now: options.now } : {}) })
}
