import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AiError } from './errors'
import { createOpenAiCompatibleEstimator, chatCompletionsUrl, extractChatText, parseLimitMessage, parseOpenRouterKeyInfo, resetResponseFormatMemory } from './openaiCompatible'
import { GROQ_PRESET, OPENROUTER_PRESET } from './presets'
import { parseDurationMs, parseRateLimitHeaders, parseRetryAfter, redactSecrets } from './http'
import type { AiProviderConfig } from './provider'
import { SAMPLE_TEXT, blockRealNetwork, chatReply, fakeJpegBlob, jsonResponse, mockFetch } from './testUtils'

const KEY = 'gsk_SENTINELKEY0123456789abcdefXYZ'
const groq = (over: Partial<AiProviderConfig> = {}): AiProviderConfig => ({ ...GROQ_PRESET.config, ...over })
const openrouter = (over: Partial<AiProviderConfig> = {}): AiProviderConfig => ({ ...OPENROUTER_PRESET.config, enabled: true, ...over })

function make(config: AiProviderConfig, responders: Parameters<typeof mockFetch>[0], key: string | null = KEY, online = true) {
  const mock = mockFetch(responders)
  const estimator = createOpenAiCompatibleEstimator(config, { getKey: async () => key, fetchImpl: mock.fetchImpl, isOnline: () => online })
  return { ...mock, estimator }
}

async function catchError(promise: Promise<unknown>): Promise<AiError> {
  try {
    await promise
  } catch (error) {
    if (error instanceof AiError) return error
    throw error
  }
  throw new Error('expected a rejection')
}

blockRealNetwork()
beforeEach(() => resetResponseFormatMemory())

describe('request shape (Groq)', () => {
  it('photo: POST {base}/chat/completions, Bearer header only, data-URI image_url, json_schema strict, vision model', async () => {
    const { estimator, calls } = make(groq(), () => jsonResponse(chatReply(SAMPLE_TEXT)))
    const result = await estimator.estimateFromPhoto({ image: fakeJpegBlob(), hint: 'noodle shop' })
    const call = calls[0]!
    expect(call.url).toBe('https://api.groq.com/openai/v1/chat/completions')
    expect(call.init.method).toBe('POST')
    expect(call.headers).toEqual({ 'content-type': 'application/json', authorization: `Bearer ${KEY}` })
    expect(call.url).not.toContain(KEY)
    expect(call.rawBody).not.toContain(KEY)
    expect(call.init.cache).toBeUndefined() // no cache mode: it would add preflight-triggering Cache-Control/Pragma headers
    expect(call.init.credentials).toBe('omit')

    const body = call.body as {
      model: string
      messages: Array<{ role: string; content: unknown }>
      response_format: { type: string; json_schema: { name: string; strict: boolean; schema: { required: string[]; additionalProperties: boolean } } }
      temperature: number
      stream: boolean
    }
    expect(body.model).toBe('qwen/qwen3.8-27b')
    expect(body.stream).toBe(false)
    expect(body.messages[0]).toMatchObject({ role: 'system' })
    expect(String(body.messages[0]!.content)).toContain('ITEMIZE')
    expect(String(body.messages[0]!.content)).not.toContain('"hidden_additions"') // schema travels in response_format, not prose
    const content = body.messages[1]!.content as Array<Record<string, unknown>>
    expect(content[0]).toMatchObject({ type: 'text' })
    expect(String(content[0]!.text)).toContain('"noodle shop"')
    expect(content[1]).toMatchObject({ type: 'image_url' })
    expect(String((content[1]!.image_url as { url: string }).url)).toMatch(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]{8,}$/)
    expect(body.response_format.type).toBe('json_schema')
    expect(body.response_format.json_schema).toMatchObject({ name: 'meal_estimate', strict: true })
    expect(body.response_format.json_schema.schema.additionalProperties).toBe(false)
    expect(body.response_format.json_schema.schema.required).toEqual(['reasoning', 'items', 'hidden_additions', 'notes'])
    expect(result.model).toBe('qwen/qwen3.8-27b')
    expect(result.providerId).toBe('groq')
    expect(result.draft.totals.kcal).toBe(215 + 234 + 90)
  })

  it('text meals use the TEXT model (gpt-oss-120b) and a plain string content', async () => {
    const { estimator, calls } = make(groq(), () => jsonResponse(chatReply(SAMPLE_TEXT)))
    const result = await estimator.estimateFromText({ text: 'oatmeal with berries' })
    const body = calls[0]!.body as { model: string; messages: Array<{ content: unknown }> }
    expect(body.model).toBe('openai/gpt-oss-120b')
    expect(typeof body.messages[1]!.content).toBe('string')
    expect(result.model).toBe('openai/gpt-oss-120b')
  })

  it('refine and findMissed route to text / vision models respectively; findMissed merges additions', async () => {
    const { estimator, calls } = make(groq(), [
      () => jsonResponse(chatReply(SAMPLE_TEXT)),
      () => jsonResponse(chatReply(SAMPLE_TEXT)),
      () => jsonResponse(chatReply(JSON.stringify({ reasoning: 'I see a side salad', items: [{ ...(JSON.parse(SAMPLE_TEXT).items[0] as object), name: 'side salad', kcal_per_100g: 20 }], hidden_additions: [], notes: '' }))),
    ])
    const first = await estimator.estimateFromText({ text: 'chicken and rice' })
    await estimator.refine({ previous: first.draft, instruction: 'actually two slices' })
    const missed = await estimator.findMissed({ image: fakeJpegBlob(), previous: first.draft })
    expect((calls[1]!.body as { model: string }).model).toBe('openai/gpt-oss-120b')
    expect((calls[2]!.body as { model: string }).model).toBe('qwen/qwen3.8-27b')
    expect(missed.draft.items).toHaveLength(3)
    expect(missed.addedIds).toHaveLength(1)
  })

  it('chatCompletionsUrl tolerates a trailing slash', () => {
    expect(chatCompletionsUrl('https://api.groq.com/openai/v1/')).toBe('https://api.groq.com/openai/v1/chat/completions')
  })
})

describe('response_format ladder', () => {
  const rejection = (message: string) => () => jsonResponse({ error: { message, type: 'invalid_request_error' } }, { status: 400 })

  it('json_schema rejected -> json_object (schema now in the system prompt) -> remembered for the next call', async () => {
    const { estimator, calls } = make(groq(), [rejection("response_format of type 'json_schema' is not supported with this model"), () => jsonResponse(chatReply(SAMPLE_TEXT)), () => jsonResponse(chatReply(SAMPLE_TEXT))])
    await estimator.estimateFromText({ text: 'toast' })
    expect(calls).toHaveLength(2)
    expect((calls[0]!.body as { response_format: { type: string } }).response_format.type).toBe('json_schema')
    const second = calls[1]!.body as { response_format: { type: string }; messages: Array<{ content: string }> }
    expect(second.response_format).toEqual({ type: 'json_object' })
    expect(second.messages[0]!.content).toContain('"hidden_additions"')
    await estimator.estimateFromText({ text: 'toast 2' })
    expect((calls[2]!.body as { response_format: { type: string } }).response_format.type).toBe('json_object')
  })

  it('falls all the way to plain text (no response_format) and parses fenced output', async () => {
    const { estimator, calls } = make(groq(), [
      rejection('response_format json_schema unsupported'),
      rejection('response_format json_object unsupported'),
      () => jsonResponse(chatReply(`\`\`\`json\n${SAMPLE_TEXT}\n\`\`\``)),
    ])
    const result = await estimator.estimateFromText({ text: 'toast' })
    expect(calls).toHaveLength(3)
    expect(calls[2]!.body).not.toHaveProperty('response_format')
    expect(result.draft.items).toHaveLength(2)
  })

  it('does not step down for an unrelated 400 or for a bad key', async () => {
    const unrelated = make(groq(), () => jsonResponse({ error: { message: 'messages: too many images' } }, { status: 400 }))
    const error = await catchError(unrelated.estimator.estimateFromText({ text: 'x' }))
    expect(error.kind).toBe('request')
    expect(unrelated.calls).toHaveLength(1)
  })
})

describe('429 payloads', () => {
  it('Groq: per-day message + x-ratelimit headers + retry-after -> rate-limit with quota and wait', async () => {
    const message = 'Rate limit reached for model `qwen/qwen3.8-27b` in organization `org_x` service tier `on_demand` on requests per day (RPD): Limit 100, Used 100, Requested 1. Please try again in 14m24.5s. Need more tokens?'
    const { estimator } = make(groq(), () =>
      jsonResponse({ error: { message, type: 'requests', code: 'rate_limit_exceeded' } }, {
        status: 429,
        headers: { 'retry-after': '865', 'x-ratelimit-limit-requests': '100', 'x-ratelimit-remaining-requests': '0', 'x-ratelimit-limit-tokens': '8000', 'x-ratelimit-remaining-tokens': '7000', 'x-ratelimit-reset-requests': '14m24.5s', 'x-ratelimit-reset-tokens': '1.2s' },
      }),
    )
    const error = await catchError(estimator.estimateFromText({ text: 'x' }))
    expect(error.kind).toBe('rate-limit')
    expect(error.status).toBe(429)
    expect(error.retryAfterMs).toBe(865_000)
    expect(error.quota).toMatchObject({ source: 'headers', scope: 'day', metric: 'RPD', requests: { limit: 100, remaining: 0, used: 100 }, tokens: { limit: 8000, remaining: 7000, resetAfterMs: 1200 } })
    expect(error.message).toMatch(/daily limit/)
    expect(error.message).toMatch(/15 min/)
  })

  it('Groq without headers still parses wait and scope from the message', async () => {
    const { estimator } = make(groq(), () => jsonResponse({ error: { message: 'Rate limit reached on tokens per minute (TPM): Limit 8000, Used 7900, Requested 3000. Please try again in 8.25s.' } }, { status: 429 }))
    const error = await catchError(estimator.estimateFromText({ text: 'x' }))
    expect(error.retryAfterMs).toBe(8250)
    expect(error.quota).toMatchObject({ scope: 'minute', metric: 'TPM', tokens: { limit: 8000, used: 7900 } })
  })

  it('OpenRouter: daily free-model 429 with metadata reset epoch -> day scope and a wait', async () => {
    const now = Date.UTC(2026, 11, 16, 12, 0, 0)
    const reset = now + 3 * 3_600_000
    const mock = mockFetch(() =>
      jsonResponse({ error: { message: 'Rate limit exceeded: free-models-per-day. Add 10 credits to unlock 1000 free model requests per day', code: 429, metadata: { headers: { 'X-RateLimit-Limit': '50', 'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset': String(reset) } } } }, { status: 429 }),
    )
    const estimator = createOpenAiCompatibleEstimator(openrouter(), { getKey: async () => 'sk-or-v1-0123456789abcdef0123', fetchImpl: mock.fetchImpl, isOnline: () => true, now: () => now })
    const error = await catchError(estimator.estimateFromText({ text: 'x' }))
    expect(error.kind).toBe('rate-limit')
    expect(error.quota?.scope).toBe('day')
    expect(error.retryAfterMs).toBe(3 * 3_600_000)
    expect(error.message).not.toMatch(/credits|buy|top up|billing/i) // never nudge towards spending (D6)
  })

  it('parseLimitMessage / duration / header helpers', () => {
    expect(parseLimitMessage('on requests per day (RPD): Limit 100, Used 99, Requested 2. Please try again in 1h2m3s.')).toMatchObject({ scope: 'day', limit: 100, used: 99, retryMs: 3_723_000 })
    expect(parseDurationMs('2m59.56s')).toBe(179_560)
    expect(parseDurationMs('250ms')).toBe(250)
    expect(parseDurationMs('17885s')).toBe(17_885_000)
    expect(parseDurationMs('soon')).toBeUndefined()
    expect(parseRetryAfter(new Headers({ 'retry-after': '30' }))).toBe(30_000)
    expect(parseRetryAfter(new Headers({ 'retry-after': 'Wed, 21 Oct 2026 07:28:30 GMT' }), Date.parse('Wed, 21 Oct 2026 07:28:00 GMT'))).toBe(30_000)
    expect(parseRetryAfter(new Headers({ 'retry-after-ms': '1500' }))).toBe(1500)
    expect(parseRetryAfter(new Headers())).toBeUndefined()
    expect(parseRateLimitHeaders(new Headers())).toBeUndefined()
  })

  it('reads x-ratelimit headers from a SUCCESSFUL reply into result.quota (Groq)', async () => {
    const { estimator } = make(groq(), () =>
      jsonResponse(chatReply(SAMPLE_TEXT), { headers: { 'x-ratelimit-limit-requests': '100', 'x-ratelimit-remaining-requests': '97', 'x-ratelimit-limit-tokens': '8000', 'x-ratelimit-remaining-tokens': '5200', 'x-ratelimit-reset-tokens': '21s' } }),
    )
    const result = await estimator.estimateFromText({ text: 'x' })
    expect(result.quota).toEqual({ source: 'headers', requests: { limit: 100, remaining: 97 }, tokens: { limit: 8000, remaining: 5200, resetAfterMs: 21_000 } })
  })

  it('parseOpenRouterKeyInfo reads free_model_daily_requests under data or at top level', () => {
    const quota = { source: 'key-endpoint', scope: 'day', requests: { used: 12, limit: 50, remaining: 38 } }
    expect(parseOpenRouterKeyInfo({ data: { free_model_daily_requests: { used: 12, limit: 50, remaining: 38 } } })).toEqual(quota)
    expect(parseOpenRouterKeyInfo({ free_model_daily_requests: { used: 12, limit: 50, remaining: 38 } })).toEqual(quota)
    expect(parseOpenRouterKeyInfo({ data: {} })).toBeUndefined()
  })
})

describe('other HTTP errors', () => {
  const table: Array<[number, unknown, AiError['kind'], string | undefined]> = [
    [401, { error: { message: 'Invalid API Key' } }, 'auth', 'auth'],
    [403, { error: { message: 'forbidden' } }, 'auth', 'auth'],
    [402, { error: { message: 'Insufficient credits' } }, 'request', 'payment-required'],
    [404, { error: { message: 'No endpoints found for x' } }, 'request', 'model-not-found'],
    [400, { error: { message: 'The model `x` has been decommissioned', code: 'model_decommissioned' } }, 'request', 'model-not-found'],
    [413, { error: { message: 'too big' } }, 'request', 'too-large'],
    [500, { error: { message: 'internal' } }, 'server', undefined],
    [503, 'Service Unavailable', 'server', undefined],
  ]
  it.each(table)('HTTP %s -> %s', async (status, body, kind, code) => {
    const { estimator } = make(groq(), () => jsonResponse(body as never, { status }))
    const error = await catchError(estimator.estimateFromText({ text: 'x' }))
    expect(error.kind).toBe(kind)
    expect(error.status).toBe(status)
    if (code) expect(error.code).toBe(code)
  })

  it('OpenRouter 200-with-error-body (upstream failure) is treated as that status', async () => {
    const { estimator } = make(openrouter({ model: 'meta/some:free' }), () => jsonResponse({ error: { message: 'Provider returned error', code: 502 } }))
    expect((await catchError(estimator.estimateFromText({ text: 'x' }))).kind).toBe('server')
  })

  it('content_filter -> blocked; empty content -> schema; length-truncated JSON -> schema', async () => {
    expect((await catchError(make(groq(), () => jsonResponse(chatReply('', 'content_filter'))).estimator.estimateFromText({ text: 'x' }))).kind).toBe('blocked')
    expect((await catchError(make(groq(), () => jsonResponse(chatReply(''))).estimator.estimateFromText({ text: 'x' }))).kind).toBe('schema')
    const cut = await catchError(make(groq(), () => jsonResponse(chatReply('{"reasoning":"ok","items":[{"name":"rice","grams_mid":', 'length'))).estimator.estimateFromText({ text: 'x' }))
    expect(cut.kind).toBe('schema')
  })

  it('a non-JSON body (captive portal) does not crash and is classified by status', async () => {
    const { estimator } = make(groq(), () => new Response('<html>Please log in</html>', { status: 502 }))
    expect((await catchError(estimator.estimateFromText({ text: 'x' }))).kind).toBe('server')
  })

  it('extractChatText handles array content parts', () => {
    expect(extractChatText({ choices: [{ message: { content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }] } }] })).toBe('ab')
    expect(extractChatText({})).toBe('')
  })
})

describe('OpenRouter specifics', () => {
  it('refuses paid models: only ":free" ids or openrouter/free are ever sent', async () => {
    const { estimator, calls } = make(openrouter({ model: 'openai/gpt-5' }), () => jsonResponse(chatReply(SAMPLE_TEXT)))
    const error = await catchError(estimator.estimateFromText({ text: 'x' }))
    expect(error.code).toBe('paid-model-refused')
    expect(calls).toHaveLength(0)
    const ok = make(openrouter({ model: 'qwen/qwen3-vl-235b-a22b-instruct:free' }), () => jsonResponse(chatReply(SAMPLE_TEXT)))
    await ok.estimator.estimateFromText({ text: 'x' })
    expect(ok.calls).toHaveLength(1)
    const router = make(openrouter({ model: 'openrouter/free' }), () => jsonResponse(chatReply(SAMPLE_TEXT)))
    await router.estimator.estimateFromText({ text: 'x' })
    expect(router.calls).toHaveLength(1)
  })

  it('a paid vision override is refused even if the default text model is free', async () => {
    const { estimator, calls } = make(openrouter({ visionModel: 'anthropic/claude-x' }), () => jsonResponse(chatReply(SAMPLE_TEXT)))
    expect((await catchError(estimator.estimateFromPhoto({ image: fakeJpegBlob() }))).code).toBe('paid-model-refused')
    expect(calls).toHaveLength(0)
  })

  it('testConnection: network failure + host reachable without CORS -> cors-suspected (not a plain network error)', async () => {
    const { estimator, calls } = make(openrouter(), (call) => {
      if (call.init.mode === 'no-cors') return new Response(null, { status: 200 })
      return new TypeError('Load failed')
    })
    const result = await estimator.testConnection()
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.kind).toBe('cors-suspected')
      expect(result.message).toMatch(/CORS/)
      expect(result.httpStatus).toBeUndefined()
    }
    expect(calls).toHaveLength(2)
    expect(calls[1]!.init.mode).toBe('no-cors')
    expect(calls[1]!.url).toBe('https://openrouter.ai/') // origin only: the key is not in the probe
    expect(calls[1]!.headers.authorization).toBeUndefined()
    expect(calls[1]!.init.cache).toBeUndefined()
  })

  it('testConnection: network failure and host unreachable -> network, with the Safari "Load failed" explanation', async () => {
    const { estimator } = make(openrouter(), () => new TypeError('Load failed'))
    const result = await estimator.testConnection()
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.kind).toBe('network')
      expect(result.message).toMatch(/Load failed/)
    }
  })

  it('testConnection: an HTTP error is reported as an HTTP error (so the UI can tell it from CORS)', async () => {
    const { estimator } = make(openrouter(), () => jsonResponse({ error: { message: 'No auth credentials found', code: 401 } }, { status: 401 }))
    const result = await estimator.testConnection()
    expect(result).toMatchObject({ ok: false, kind: 'auth', httpStatus: 401 })
  })

  it('testConnection success reads free_model_daily_requests from GET /key', async () => {
    const { estimator, calls } = make(openrouter(), [
      () => jsonResponse(chatReply('OK')),
      () => jsonResponse({ data: { is_free_tier: true, free_model_daily_requests: { used: 3, limit: 50, remaining: 47 } } }),
    ])
    const result = await estimator.testConnection()
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.quota).toMatchObject({ source: 'key-endpoint', requests: { remaining: 47, limit: 50 } })
      expect(result.message).toMatch(/47 of 50/)
    }
    expect(calls[1]!.url).toBe('https://openrouter.ai/api/v1/key')
    expect(calls[1]!.init.method).toBe('GET')
    const testBody = calls[0]!.body as { max_tokens: number; messages: Array<{ content: string }>; model: string }
    expect(testBody.max_tokens).toBe(16)
    expect(testBody.messages).toEqual([{ role: 'user', content: 'Reply with the single word OK.' }])
  })

  it('testConnection still passes if the /key endpoint fails', async () => {
    const { estimator } = make(openrouter(), [() => jsonResponse(chatReply('OK')), () => new TypeError('Load failed')])
    expect((await estimator.testConnection()).ok).toBe(true)
  })

  it('Groq test connection does not call /key', async () => {
    const { estimator, calls } = make(groq(), () => jsonResponse(chatReply('OK'), { headers: { 'x-ratelimit-remaining-requests': '99', 'x-ratelimit-limit-requests': '100' } }))
    const result = await estimator.testConnection()
    expect(calls).toHaveLength(1)
    expect(result.ok && result.quota?.requests).toEqual({ limit: 100, remaining: 99 })
  })
})

describe('network failures', () => {
  it('non-experimental provider: "Load failed" -> network (not cors-suspected), with no extra probe request', async () => {
    const { estimator, calls } = make(groq(), () => new TypeError('Load failed'))
    const error = await catchError(estimator.estimateFromText({ text: 'x' }))
    expect(error.kind).toBe('network')
    expect(calls).toHaveLength(1)
  })

  it('offline is reported as offline', async () => {
    const { estimator } = make(groq(), () => new TypeError('Failed to fetch'), KEY, false)
    expect((await catchError(estimator.estimateFromText({ text: 'x' }))).message).toMatch(/offline/)
  })

  it('timeout -> network error mentioning it did not answer in time', async () => {
    vi.useFakeTimers()
    try {
      const mock = mockFetch((call) => new Promise<Response>((_resolve, reject) => call.init.signal?.addEventListener('abort', () => reject(new Error('aborted')))) as unknown as Response)
      const estimator = createOpenAiCompatibleEstimator(groq(), { getKey: async () => KEY, fetchImpl: mock.fetchImpl, timeoutMs: 5000 })
      const pending = catchError(estimator.estimateFromText({ text: 'x' }))
      await vi.advanceTimersByTimeAsync(5001)
      const error = await pending
      expect(error.kind).toBe('network')
      expect(error.message).toMatch(/in time/)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('the key never leaks (OpenAI-compatible)', () => {
  it.each([400, 401, 429, 500])('echoed in a %s body: scrubbed from message and JSON', async (status) => {
    const body = { error: { message: `bad Authorization: Bearer ${KEY} for ${KEY} at https://x.test/?api_key=${KEY}` } }
    const { estimator } = make(groq(), () => jsonResponse(body, { status }))
    const error = await catchError(estimator.estimateFromText({ text: 'x' }))
    expect(JSON.stringify({ m: error.message, j: error.toJSON(), q: error.quota })).not.toContain(KEY)
    expect(error.message).not.toContain('SENTINELKEY')
  })

  it('redactSecrets removes the exact secret and recognisable key shapes', () => {
    const text = `a ${KEY} b AIzaSyA1234567890abcdefghijkl c sk-or-v1-0123456789abcdef0123 d ?key=abcdef123456 e Bearer abcdef123456789xyz`
    const out = redactSecrets(text, [KEY])
    expect(out).not.toMatch(/SENTINELKEY|AIzaSy|sk-or-v1|abcdef123456/)
    expect(out).toContain('[redacted]')
  })

  it('estimator holds no key between calls: getKey is called per request', async () => {
    const getKey = vi.fn(async () => KEY)
    const mock = mockFetch(() => jsonResponse(chatReply(SAMPLE_TEXT)))
    const estimator = createOpenAiCompatibleEstimator(groq(), { getKey, fetchImpl: mock.fetchImpl })
    await estimator.estimateFromText({ text: 'a' })
    await estimator.estimateFromText({ text: 'b' })
    expect(getKey).toHaveBeenCalledTimes(2)
  })

  it('a key that cannot be decrypted is a no-key error, not a crash', async () => {
    const mock = mockFetch(() => jsonResponse({}))
    const estimator = createOpenAiCompatibleEstimator(groq(), { getKey: async () => { throw new Error('decrypt failed') }, fetchImpl: mock.fetchImpl })
    const error = await catchError(estimator.estimateFromText({ text: 'x' }))
    expect(error).toMatchObject({ kind: 'no-key', code: 'key-unreadable' })
    expect(mock.calls).toHaveLength(0)
  })
})

describe('privacy sentinel (OpenAI-compatible)', () => {
  it('no request body contains profile data on any operation', async () => {
    const SENTINELS = ['Jane Q. Sentinel', 'weight-82.5-kg', 'goal-70-kg', 'avatar-bean-7', 'jane@example.test']
    const { estimator, calls } = make(groq(), () => jsonResponse(chatReply(SAMPLE_TEXT)))
    const first = await estimator.estimateFromPhoto({ image: fakeJpegBlob(), hint: 'office lunch' })
    await estimator.estimateFromText({ text: 'soup' })
    await estimator.refine({ previous: first.draft, instruction: 'a bit less' })
    await estimator.findMissed({ image: fakeJpegBlob(), previous: first.draft })
    await estimator.testConnection()
    expect(calls).toHaveLength(5)
    for (const call of calls) for (const sentinel of SENTINELS) expect(call.rawBody).not.toContain(sentinel)
  })

  it('structural allowlist: a request body can only carry these fields, so a new "profile" field cannot sneak in', async () => {
    const { estimator, calls } = make(groq(), () => jsonResponse(chatReply(SAMPLE_TEXT)))
    const first = await estimator.estimateFromPhoto({ image: fakeJpegBlob(), hint: 'lunch' })
    await estimator.estimateFromText({ text: 'soup' })
    await estimator.refine({ previous: first.draft, instruction: 'less' })
    for (const call of calls) {
      const body = call.body as { messages: Array<{ role: string; content: unknown }> }
      expect(Object.keys(body).sort()).toEqual(['max_tokens', 'messages', 'model', 'response_format', 'stream', 'temperature'])
      expect(body.messages.map((m) => m.role)).toEqual(['system', 'user'])
      const user = body.messages[1]!.content
      const parts = typeof user === 'string' ? [{ type: 'text' }] : (user as Array<{ type: string }>)
      expect(parts.every((p) => p.type === 'text' || p.type === 'image_url')).toBe(true)
    }
  })
})

describe('abort and timeout while the BODY is being read', () => {
  /** A response whose body never completes until the request signal aborts (a stalled connection). */
  function stallingBody(call: { init: RequestInit }): Response {
    const signal = call.init.signal as AbortSignal
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        signal.addEventListener('abort', () => controller.error(new Error('stream aborted')))
      },
    })
    return new Response(stream, { status: 200 })
  }

  it('caller abort mid-body -> aborted (not a misleading "empty answer" schema error)', async () => {
    const controller = new AbortController()
    const mock = mockFetch((call) => stallingBody(call))
    const estimator = createOpenAiCompatibleEstimator(groq(), { getKey: async () => KEY, fetchImpl: mock.fetchImpl })
    const pending = catchError(estimator.estimateFromText({ text: 'x' }, controller.signal))
    await new Promise((resolve) => setTimeout(resolve, 10))
    controller.abort()
    expect((await pending).kind).toBe('aborted')
  })

  it('a stalled body hits the timeout -> network error "did not answer in time"', async () => {
    vi.useFakeTimers()
    try {
      const mock = mockFetch((call) => stallingBody(call))
      const estimator = createOpenAiCompatibleEstimator(groq(), { getKey: async () => KEY, fetchImpl: mock.fetchImpl, timeoutMs: 4000 })
      const pending = catchError(estimator.estimateFromText({ text: 'x' }))
      await vi.advanceTimersByTimeAsync(4001)
      const error = await pending
      expect(error.kind).toBe('network')
      expect(error.message).toMatch(/in time/)
    } finally {
      vi.useRealTimers()
    }
  })
})
