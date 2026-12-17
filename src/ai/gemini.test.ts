import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AiError } from './errors'
import { createGeminiBackend, createGeminiEstimator, defaultModeFor, endpointUrl, extractGeminiText, parseGeminiError, resetGeminiModeMemory } from './gemini'
import { buildPhotoPrompt } from './prompts'
import type { AiProviderConfig } from './provider'
import { GEMINI_PRESET } from './presets'
import {
  GEMINI_429_DAILY,
  GEMINI_429_MINUTE,
  SAMPLE_MODEL_JSON,
  SAMPLE_TEXT,
  fakeJpegBlob,
  geminiGenerateContentReply,
  geminiInteractionReply,
  blockRealNetwork,
  jsonResponse,
  mockFetch,
} from './testUtils'

const KEY = 'AIzaSyD-SENTINEL-KEY-0123456789abcdefg'
const config = (over: Partial<AiProviderConfig> = {}): AiProviderConfig => ({ ...GEMINI_PRESET.config, ...over })
const getKey = async () => KEY

function estimatorWith(responders: Parameters<typeof mockFetch>[0], over: Partial<AiProviderConfig> = {}) {
  const mock = mockFetch(responders)
  const estimator = createGeminiEstimator(config(over), { getKey, fetchImpl: mock.fetchImpl, isOnline: () => true })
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
beforeEach(() => resetGeminiModeMemory())

describe('request shape: Interactions API (default, REPORT 17.1)', () => {
  it('POSTs /v1beta/interactions with only content-type and x-goog-api-key headers; the key is in no URL and no body', async () => {
    const { estimator, calls } = estimatorWith(() => jsonResponse(geminiInteractionReply(SAMPLE_TEXT)))
    await estimator.estimateFromPhoto({ image: fakeJpegBlob(), hint: 'diner dinner' })

    expect(calls).toHaveLength(1)
    const call = calls[0]!
    expect(call.url).toBe('https://generativelanguage.googleapis.com/v1beta/interactions')
    expect(call.init.method).toBe('POST')
    expect(call.headers).toEqual({ 'content-type': 'application/json', 'x-goog-api-key': KEY })
    expect(call.url).not.toContain(KEY)
    expect(call.url).not.toMatch(/[?&]key=/)
    expect(call.rawBody).not.toContain(KEY)
    expect(call.init.credentials).toBe('omit')
    expect(call.init.referrerPolicy).toBe('strict-origin')
    expect(call.headers).not.toHaveProperty('api-revision')
    // `cache` modes make browsers add Cache-Control/Pragma, which Google's strict CORS preflight rejects.
    expect(call.init.cache).toBeUndefined()
    expect(Object.keys(call.headers).sort()).toEqual(['content-type', 'x-goog-api-key'])
  })

  it('body: model, store:false, text+image input, response_format json schema, system_instruction, no sampling params', async () => {
    const { estimator, calls } = estimatorWith(() => jsonResponse(geminiInteractionReply(SAMPLE_TEXT)))
    await estimator.estimateFromPhoto({ image: fakeJpegBlob(), hint: 'diner dinner' })
    const body = calls[0]!.body as Record<string, unknown>

    expect(Object.keys(body).sort()).toEqual(['generation_config', 'input', 'model', 'response_format', 'store', 'system_instruction'])
    expect(body.model).toBe('gemini-3.5-flash-lite')
    expect(body.store).toBe(false)
    expect(body.generation_config).toEqual({ max_output_tokens: 4096 })
    const input = body.input as Array<Record<string, unknown>>
    expect(input[0]).toMatchObject({ type: 'text' })
    expect(String(input[0]!.text)).toContain('"diner dinner"')
    expect(input[1]).toMatchObject({ type: 'image', mime_type: 'image/jpeg' })
    expect(String(input[1]!.data).length).toBeGreaterThan(10)
    expect(String(input[1]!.data)).not.toContain('data:')
    const format = body.response_format as { type: string; mime_type: string; schema: { required: string[] } }
    expect(format.type).toBe('text')
    expect(format.mime_type).toBe('application/json')
    expect(format.schema.required).toEqual(['reasoning', 'items', 'hidden_additions', 'notes'])
    expect(JSON.stringify(format.schema)).not.toContain('additionalProperties')
    expect(JSON.stringify(body)).not.toMatch(/temperature|top_p|top_k/)
  })

  it('text meals send no image part', async () => {
    const { estimator, calls } = estimatorWith(() => jsonResponse(geminiInteractionReply(SAMPLE_TEXT)))
    await estimator.estimateFromText({ text: 'two eggs on toast' })
    const input = (calls[0]!.body as { input: Array<{ type: string }> }).input
    expect(input.map((p) => p.type)).toEqual(['text'])
  })

  it('success path: model JSON -> draft with client-computed kcal and provider/model recorded', async () => {
    const { estimator } = estimatorWith(() => jsonResponse(geminiInteractionReply(SAMPLE_TEXT)))
    const result = await estimator.estimateFromPhoto({ image: fakeJpegBlob() })
    expect(result.providerId).toBe('gemini')
    expect(result.model).toBe('gemini-3.5-flash-lite')
    expect(result.usedFallbackModel).toBe(false)
    expect(result.draft.estimate).toBe(true)
    expect(result.draft.totals.kcal).toBe(215 + 234 + 90)
    expect(result.draft.source).toEqual({ provider: 'gemini', model: 'gemini-3.5-flash-lite' })
  })

  it('a fenced reply with chatter still parses', async () => {
    const { estimator } = estimatorWith(() => jsonResponse(geminiInteractionReply(`Here you go:\n\`\`\`json\n${SAMPLE_TEXT}\n\`\`\`\nEnjoy!`)))
    expect((await estimator.estimateFromText({ text: 'x' })).draft.items).toHaveLength(2)
  })

  it('refine sends the current list and the correction, with no image', async () => {
    const { estimator, calls } = estimatorWith(() => jsonResponse(geminiInteractionReply(SAMPLE_TEXT)))
    const first = await estimator.estimateFromText({ text: 'chicken and rice' })
    await estimator.refine({ previous: first.draft, instruction: 'actually two slices' })
    const input = (calls[1]!.body as { input: Array<{ type: string; text?: string }> }).input
    expect(input).toHaveLength(1)
    expect(input[0]!.text).toContain('"actually two slices"')
    expect(input[0]!.text).toContain('grilled chicken breast')
  })
})

describe('request shape: generateContent (legacy variant)', () => {
  it('uses models/{model}:generateContent with inline_data, systemInstruction and responseJsonSchema', async () => {
    const { estimator, calls } = estimatorWith(() => jsonResponse(geminiGenerateContentReply(SAMPLE_TEXT)), { apiVariant: 'generateContent' })
    const result = await estimator.estimateFromPhoto({ image: fakeJpegBlob() })
    const call = calls[0]!
    expect(call.url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent')
    expect(call.url).not.toContain(KEY)
    expect(call.headers['x-goog-api-key']).toBe(KEY)
    const body = call.body as { contents: Array<{ parts: Array<Record<string, unknown>> }>; generationConfig: Record<string, unknown>; systemInstruction: unknown }
    expect(body.contents[0]!.parts[0]).toMatchObject({ inline_data: { mime_type: 'image/jpeg' } })
    expect(body.contents[0]!.parts[1]).toHaveProperty('text')
    expect(body.generationConfig.responseMimeType).toBe('application/json')
    expect(body.generationConfig).toHaveProperty('responseJsonSchema')
    expect(body.systemInstruction).toHaveProperty('parts')
    expect(result.draft.items).toHaveLength(2)
  })

  it('endpointUrl encodes the model id and trims slashes', () => {
    expect(endpointUrl({ baseUrl: 'https://generativelanguage.googleapis.com/', apiVariant: 'generateContent' }, 'models/gemini-x')).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-x:generateContent',
    )
    expect(endpointUrl({ baseUrl: 'https://generativelanguage.googleapis.com' }, 'm')).toBe('https://generativelanguage.googleapis.com/v1beta/interactions')
  })
})

describe('Gemma fallback model', () => {
  it('Gemma models default to plain mode: one flattened prompt, schema in the text, no response_format, no system_instruction', async () => {
    expect(defaultModeFor('gemma-4-26b-a4b-it')).toBe('plain')
    expect(defaultModeFor('gemini-3.5-flash-lite')).toBe('structured')
    const { estimator, calls } = estimatorWith(() => jsonResponse(geminiInteractionReply(SAMPLE_TEXT)), { model: 'gemma-4-26b-a4b-it' })
    await estimator.estimateFromText({ text: 'toast' })
    const body = calls[0]!.body as Record<string, unknown>
    expect(body).not.toHaveProperty('response_format')
    expect(body).not.toHaveProperty('system_instruction')
    expect(body.model).toBe('gemma-4-26b-a4b-it')
    const text = (body.input as Array<{ text: string }>)[0]!.text
    expect(text).toContain('ITEMIZE')
    expect(text).toContain('"hidden_additions"')
  })

  it('a 429 on the primary fails over to the free fallback model on the SAME provider, and says so', async () => {
    const { estimator, calls } = estimatorWith([
      () => jsonResponse(GEMINI_429_MINUTE, { status: 429 }),
      () => jsonResponse(geminiInteractionReply(SAMPLE_TEXT)),
    ])
    const result = await estimator.estimateFromText({ text: 'toast' })
    expect(calls).toHaveLength(2)
    expect((calls[0]!.body as { model: string }).model).toBe('gemini-3.5-flash-lite')
    expect((calls[1]!.body as { model: string }).model).toBe('gemma-4-26b-a4b-it')
    expect(result.usedFallbackModel).toBe(true)
    expect(result.model).toBe('gemma-4-26b-a4b-it')
    expect(result.draft.source.model).toBe('gemma-4-26b-a4b-it')
  })

  it('structured request rejected with a 400 about json mode -> retried once in plain mode and remembered', async () => {
    const reject = () =>
      jsonResponse({ error: { code: 400, status: 'INVALID_ARGUMENT', message: 'JSON mode is not enabled for models/gemma-4-26b-a4b-it' } }, { status: 400 })
    const { estimator, calls } = estimatorWith([reject, () => jsonResponse(geminiInteractionReply(SAMPLE_TEXT)), () => jsonResponse(geminiInteractionReply(SAMPLE_TEXT))], {
      model: 'gemini-future-x',
    })
    await estimator.estimateFromText({ text: 'toast' })
    expect(calls).toHaveLength(2)
    expect(calls[0]!.body).toHaveProperty('response_format')
    expect(calls[1]!.body).not.toHaveProperty('response_format')
    await estimator.estimateFromText({ text: 'toast again' })
    expect(calls).toHaveLength(3)
    expect(calls[2]!.body).not.toHaveProperty('response_format')
  })

  it('does not downgrade on an invalid key (that is not a format problem)', async () => {
    const bad = () => jsonResponse({ error: { code: 400, status: 'INVALID_ARGUMENT', message: 'API key not valid. Please pass a valid API key.', details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'API_KEY_INVALID' }] } }, { status: 400 })
    const { estimator, calls } = estimatorWith(bad)
    const error = await catchError(estimator.estimateFromText({ text: 'x' }))
    expect(error.kind).toBe('auth')
    expect(calls).toHaveLength(1)
  })
})

describe('better model is explicit only', () => {
  it('reanalyze uses betterModel and never fails over; it is a separate method', async () => {
    const { estimator, calls } = estimatorWith(() => jsonResponse(geminiInteractionReply(SAMPLE_TEXT)))
    expect(estimator.reanalyze).toBeTypeOf('function')
    const result = await estimator.reanalyze!({ image: fakeJpegBlob() })
    expect((calls[0]!.body as { model: string }).model).toBe('gemini-3.8-flash')
    expect(result.model).toBe('gemini-3.8-flash')
    expect(result.usedFallbackModel).toBe(false)
  })

  it('reanalyze on a 429 surfaces the error rather than quietly using another model', async () => {
    const { estimator, calls } = estimatorWith(() => jsonResponse(GEMINI_429_DAILY, { status: 429 }))
    const error = await catchError(estimator.reanalyze!({ image: fakeJpegBlob() }))
    expect(error.kind).toBe('rate-limit')
    expect(calls).toHaveLength(1)
  })

  it('a normal photo estimate never touches the better model, even when the primary is limited and no fallback exists', async () => {
    const { estimator, calls } = estimatorWith(() => jsonResponse(GEMINI_429_DAILY, { status: 429 }), { fallbackModel: '' })
    await catchError(estimator.estimateFromPhoto({ image: fakeJpegBlob() }))
    expect(calls.map((c) => (c.body as { model: string }).model)).toEqual(['gemini-3.5-flash-lite'])
  })

  it('no reanalyze method when no betterModel is configured', () => {
    expect(estimatorWith(() => jsonResponse({}), { betterModel: '' }).estimator.reanalyze).toBeUndefined()
  })
})

describe('errors', () => {
  it('daily 429: parses retry delay, scope and quota metrics from the REPORT 17.2 payload', async () => {
    const { estimator } = estimatorWith(() => jsonResponse(GEMINI_429_DAILY, { status: 429 }), { fallbackModel: '' })
    const error = await catchError(estimator.estimateFromText({ text: 'x' }))
    expect(error.kind).toBe('rate-limit')
    expect(error.status).toBe(429)
    expect(error.retryAfterMs).toBe(17_885_000)
    expect(error.quota).toMatchObject({
      source: 'error-body',
      scope: 'day',
      model: 'gemini-3.5-flash-lite',
      metric: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier',
      requests: { limit: 500, remaining: 0, resetAfterMs: 17_885_000 },
    })
    expect(error.message).toMatch(/daily limit/)
    expect(error.message).toMatch(/5 h/)
    expect(error.providerId).toBe('gemini')
    expect(error.model).toBe('gemini-3.5-flash-lite')
  })

  it('per-minute 429: scope minute, 59 s', async () => {
    const { estimator } = estimatorWith(() => jsonResponse(GEMINI_429_MINUTE, { status: 429 }), { fallbackModel: '' })
    const error = await catchError(estimator.estimateFromText({ text: 'x' }))
    expect(error.quota).toMatchObject({ scope: 'minute', requests: { limit: 15, resetAfterMs: 59_000 } })
    expect(error.retryAfterMs).toBe(59_000)
  })

  it('reads the retry delay from the message text when RetryInfo is absent', () => {
    const info = parseGeminiError({ error: { message: 'Quota exceeded. Please retry in 4h58m5.403971071s.', status: 'RESOURCE_EXHAUSTED' } })
    expect(info.retryDelayMs).toBe(17_885_404) // 4h58m5.404s, rounded to ms
  })

  it('403 FREE_TIER_VERIFICATION_REQUIRED -> auth error carrying the verify URL for a tappable button', async () => {
    const message = 'Project 123456789012 must be verified before it can use the Gemini API Free tier. Verify the project at https://aistudio.google.com/verify?project=123456789012, or set up billing at https://aistudio.google.com/billing to use the paid tier instead.'
    const { estimator } = estimatorWith(() =>
      jsonResponse({ error: { code: 403, status: 'PERMISSION_DENIED', message, details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'FREE_TIER_VERIFICATION_REQUIRED' }] } }, { status: 403 }),
    )
    const error = await catchError(estimator.estimateFromText({ text: 'x' }))
    expect(error.kind).toBe('auth')
    expect(error.code).toBe('free-tier-verification')
    expect(error.verifyUrl).toBe('https://aistudio.google.com/verify?project=123456789012')
    expect(error.message).not.toMatch(/billing/i) // never nudge towards paying (D6)
  })

  it('401/403 and the 400 API_KEY_INVALID are auth errors; a leaked key is called out', async () => {
    for (const [status, body, code] of [
      [401, { error: { code: 401, message: 'Request had invalid authentication credentials.' } }, 'auth'],
      [403, { error: { code: 403, status: 'PERMISSION_DENIED', message: 'Your API key was reported as leaked. Please use another API key.' } }, 'key-leaked'],
      [400, { error: { code: 400, message: 'API key not valid. Please pass a valid API key.', details: [{ '@type': 'x.ErrorInfo', reason: 'API_KEY_INVALID' }] } }, 'key-invalid'],
    ] as const) {
      const { estimator } = estimatorWith(() => jsonResponse(body, { status }))
      const error = await catchError(estimator.estimateFromText({ text: 'x' }))
      expect(error.kind).toBe('auth')
      expect(error.code).toBe(code)
    }
  })

  it('5xx -> server; 404 -> a request error naming the model', async () => {
    const server = await catchError(estimatorWith(() => jsonResponse({ error: { code: 503, message: 'overloaded' } }, { status: 503 })).estimator.estimateFromText({ text: 'x' }))
    expect(server.kind).toBe('server')
    const notFound = await catchError(estimatorWith(() => jsonResponse({ error: { code: 404, message: 'models/x not found' } }, { status: 404 })).estimator.estimateFromText({ text: 'x' }))
    expect(notFound.kind).toBe('request')
    expect(notFound.code).toBe('model-not-found')
    expect(notFound.message).toContain('gemini-3.5-flash-lite')
  })

  it('safety block -> blocked; empty candidates -> schema', async () => {
    const blocked = await catchError(
      estimatorWith(() => jsonResponse({ candidates: [{ finishReason: 'SAFETY' }] })).estimator.estimateFromText({ text: 'x' }),
    )
    expect(blocked.kind).toBe('blocked')
    const empty = await catchError(estimatorWith(() => jsonResponse({ steps: [] })).estimator.estimateFromText({ text: 'x' }))
    expect(empty.kind).toBe('schema')
  })

  it('unusable model output -> typed schema error', async () => {
    const error = await catchError(estimatorWith(() => jsonResponse(geminiInteractionReply('Sorry, I cannot help with that.'))).estimator.estimateFromText({ text: 'x' }))
    expect(error.kind).toBe('schema')
    expect(error.providerId).toBe('gemini')
  })

  it('network failure: Safari "Load failed" is explained; offline is distinguished', async () => {
    const mock = mockFetch(() => new TypeError('Load failed'))
    const online = createGeminiEstimator(config(), { getKey, fetchImpl: mock.fetchImpl, isOnline: () => true })
    const error = await catchError(online.estimateFromText({ text: 'x' }))
    expect(error.kind).toBe('network')
    expect(error.message).toMatch(/Load failed/)
    expect(error.message).toMatch(/offline|CORS/)
    const offline = createGeminiEstimator(config(), { getKey, fetchImpl: mock.fetchImpl, isOnline: () => false })
    expect((await catchError(offline.estimateFromText({ text: 'x' }))).message).toMatch(/offline/)
  })

  it('abort -> aborted, with no retry', async () => {
    const controller = new AbortController()
    const mock = mockFetch((call) => {
      controller.abort()
      // A real fetch rejects once its signal aborts.
      return call.init.signal?.aborted ? Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' }) : jsonResponse({})
    })
    const estimator = createGeminiEstimator(config(), { getKey, fetchImpl: mock.fetchImpl, isOnline: () => true })
    const error = await catchError(estimator.estimateFromText({ text: 'x' }, controller.signal))
    expect(error.kind).toBe('aborted')
  })

  it('no key -> no-key error before any request is made', async () => {
    const mock = mockFetch(() => jsonResponse({}))
    const estimator = createGeminiEstimator(config(), { getKey: async () => null, fetchImpl: mock.fetchImpl })
    expect((await catchError(estimator.estimateFromText({ text: 'x' }))).kind).toBe('no-key')
    expect(mock.calls).toHaveLength(0)
  })

  it('rejects a non-JPEG or oversized image before sending anything', async () => {
    const { estimator, calls } = estimatorWith(() => jsonResponse({}))
    const png = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])], { type: 'image/png' })
    expect((await catchError(estimator.estimateFromPhoto({ image: png }))).code).toBe('image-not-jpeg')
    expect((await catchError(estimator.estimateFromPhoto({ image: new Blob([]) }))).code).toBe('image-too-large')
    expect(calls).toHaveLength(0)
  })

  it('rejects malformed model names without sending', async () => {
    const { estimator, calls } = estimatorWith(() => jsonResponse({}), { model: 'bad model!?' })
    expect((await catchError(estimator.estimateFromText({ text: 'x' }))).code).toBe('bad-model')
    expect(calls).toHaveLength(0)
  })
})

describe('the key never leaks', () => {
  const echoes = [
    ['echoed in a 400 message', 400],
    ['echoed in a 403 message', 403],
    ['echoed in a 500 message', 500],
    ['echoed in a 429 message', 429],
    ['echoed in a 404 message', 404],
  ] as const

  it.each(echoes)('%s: not in error message, JSON form or any property', async (_label, status) => {
    const body = { error: { code: status, status: 'X', message: `Bad request for key ${KEY} at https://x.test/?key=${KEY}&a=1 header x-goog-api-key: ${KEY}` } }
    const { estimator } = estimatorWith(() => jsonResponse(body, { status }), { fallbackModel: '' })
    const error = await catchError(estimator.estimateFromText({ text: 'x' }))
    const everything = JSON.stringify({ message: error.message, json: error.toJSON(), quota: error.quota, stack: error.stack?.split('\n')[0] })
    expect(everything).not.toContain(KEY)
    expect(everything).not.toContain('AIzaSyD')
  })

  it('a network error whose text contains the key is scrubbed too', async () => {
    const mock = mockFetch(() => new TypeError(`Failed to fetch https://x.test/?key=${KEY}`))
    const estimator = createGeminiEstimator(config(), { getKey, fetchImpl: mock.fetchImpl, isOnline: () => true })
    const error = await catchError(estimator.estimateFromText({ text: 'x' }))
    expect(error.message).not.toContain(KEY)
  })

  it('a schema failure does not echo the model reply (which could quote the key back)', async () => {
    const { estimator } = estimatorWith(() => jsonResponse(geminiInteractionReply(`my key is ${KEY}`)))
    const error = await catchError(estimator.estimateFromText({ text: 'x' }))
    expect(error.message).not.toContain(KEY)
  })

  it('never writes to the console', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined))
    const { estimator } = estimatorWith(() => jsonResponse(GEMINI_429_DAILY, { status: 429 }))
    await catchError(estimator.estimateFromText({ text: 'x' }))
    for (const spy of spies) expect(spy).not.toHaveBeenCalled()
  })
})

describe('privacy sentinel: only the meal reaches Gemini', () => {
  const SENTINELS = ['Jane Q. Sentinel', 'weight-82.5-kg', 'goal-70-kg', 'avatar-bean-7', 'height-171-cm', 'jane@example.test']
  it('no request body in any variant contains profile data', async () => {
    for (const apiVariant of ['interactions', 'generateContent'] as const) {
      const { estimator, calls } = estimatorWith(() => jsonResponse(apiVariant === 'interactions' ? geminiInteractionReply(SAMPLE_TEXT) : geminiGenerateContentReply(SAMPLE_TEXT)), { apiVariant })
      const first = await estimator.estimateFromPhoto({ image: fakeJpegBlob(), hint: 'lunch at work' })
      await estimator.estimateFromText({ text: 'a sandwich' })
      await estimator.refine({ previous: first.draft, instruction: 'with extra cheese' })
      await estimator.findMissed({ image: fakeJpegBlob(), previous: first.draft })
      await estimator.testConnection()
      expect(calls.length).toBeGreaterThanOrEqual(5)
      for (const call of calls) for (const sentinel of SENTINELS) expect(call.rawBody).not.toContain(sentinel)
    }
  })
})

describe('testConnection', () => {
  it('sends a tiny text-only call with the header key and reports success', async () => {
    const { estimator, calls } = estimatorWith(() => jsonResponse(geminiInteractionReply('OK')))
    const result = await estimator.testConnection()
    expect(result).toMatchObject({ ok: true, providerId: 'gemini', model: 'gemini-3.5-flash-lite' })
    const body = calls[0]!.body as { input: Array<{ type: string; text?: string }>; generation_config: unknown }
    expect(body.input).toEqual([{ type: 'text', text: 'Reply with the single word OK.' }])
    expect(body.generation_config).toEqual({ max_output_tokens: 16 })
    expect(calls[0]!.headers['x-goog-api-key']).toBe(KEY)
    expect(calls[0]!.url).not.toContain(KEY)
  })

  it('bad key -> ok:false with kind auth and the HTTP status; never throws', async () => {
    const { estimator } = estimatorWith(() => jsonResponse({ error: { code: 403, message: `denied ${KEY}` } }, { status: 403 }))
    const result = await estimator.testConnection()
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.kind).toBe('auth')
      expect(result.httpStatus).toBe(403)
      expect(JSON.stringify(result)).not.toContain(KEY)
    }
  })

  it('no key stored -> ok:false kind no-key', async () => {
    const estimator = createGeminiEstimator(config(), { getKey: async () => null, fetchImpl: mockFetch(() => jsonResponse({})).fetchImpl })
    const result = await estimator.testConnection()
    expect(result).toMatchObject({ ok: false, kind: 'no-key' })
  })
})

describe('extractGeminiText', () => {
  it('reads interactions steps, ignores non-output steps and thought parts, and joins chunks', () => {
    const json = { steps: [{ type: 'thought', content: [{ type: 'text', text: 'hmm' }] }, { type: 'model_output', content: [{ type: 'text', text: '{"a":' }, { type: 'text', text: '1}' }] }] }
    expect(extractGeminiText(json)).toBe('{"a":1}')
  })
  it('reads generateContent candidates and skips thought parts', () => {
    const json = { candidates: [{ content: { parts: [{ text: 'thinking', thought: true }, { text: 'answer' }] } }] }
    expect(extractGeminiText(json)).toBe('answer')
  })
  it('returns empty for junk', () => {
    expect(extractGeminiText(undefined)).toBe('')
    expect(extractGeminiText({ steps: 'x', candidates: 5 })).toBe('')
  })
})

describe('direct backend use', () => {
  it('system prompt text is sent as system_instruction, user text carries only the meal context', async () => {
    const mock = mockFetch(() => jsonResponse(geminiInteractionReply(SAMPLE_TEXT)))
    const backend = createGeminiBackend(config(), { fetchImpl: mock.fetchImpl })
    await backend.call({ model: 'gemini-3.5-flash-lite', key: KEY, prompt: buildPhotoPrompt({ hint: 'ramen' }) })
    const body = mock.calls[0]!.body as { system_instruction: string; input: Array<{ text: string }> }
    expect(body.system_instruction).toContain('ITEMIZE')
    expect(body.input[0]!.text).toContain('"ramen"')
    expect(body.input[0]!.text).not.toContain('ITEMIZE')
  })

  it('SAMPLE fixture is what the tests think it is', () => {
    expect(SAMPLE_MODEL_JSON.items).toHaveLength(2)
  })
})
