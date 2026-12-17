/** Test-only helpers shared by the AI tests (no vitest import so tsc stays happy; never imported by app code). */
import type { FetchLike } from './http'

/**
 * Make any accidental use of the real global fetch fail loudly. Tests must inject `fetchImpl`;
 * this turns a forgotten injection into an error instead of a live request (and a leaked key).
 */
export function blockRealNetwork(): void {
  ;(globalThis as { fetch: unknown }).fetch = () => {
    throw new Error('Real network access is blocked in tests: inject fetchImpl')
  }
}

export interface RecordedCall {
  url: string
  init: RequestInit
  headers: Record<string, string>
  body: unknown
  rawBody: string | undefined
}

export type Responder = (call: RecordedCall, index: number) => Response | Promise<Response> | Error

export function jsonResponse(body: unknown, init: { status?: number; headers?: Record<string, string> } = {}): Response {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status: init.status ?? 200,
    headers: { 'content-type': 'application/json', ...(init.headers ?? {}) },
  })
}

export function mockFetch(responders: Responder | Responder[]): { fetchImpl: FetchLike; calls: RecordedCall[] } {
  const calls: RecordedCall[] = []
  const fetchImpl: FetchLike = async (url, init = {}) => {
    const headers: Record<string, string> = {}
    new Headers(init.headers as HeadersInit | undefined).forEach((value, key) => {
      headers[key.toLowerCase()] = value
    })
    const rawBody = typeof init.body === 'string' ? init.body : undefined
    const call: RecordedCall = { url, init, headers, rawBody, body: rawBody ? JSON.parse(rawBody) : undefined }
    const index = calls.length
    calls.push(call)
    const responder = Array.isArray(responders) ? (responders[Math.min(index, responders.length - 1)] as Responder) : responders
    const result = await responder(call, index)
    if (result instanceof Error) throw result
    return result
  }
  return { fetchImpl, calls }
}

/** What a well-behaved model returns for a two-item meal. */
export const SAMPLE_MODEL_JSON = {
  reasoning: 'A dinner plate with a grilled chicken breast and rice. Plate is about 27 cm. Some oil likely used.',
  items: [
    {
      name: 'grilled chicken breast',
      portion_desc: 'one palm-sized piece',
      grams_low: 100,
      grams_mid: 130,
      grams_high: 160,
      kcal_per_100g: 165,
      protein_g: 40,
      carbs_g: 0,
      fat_g: 4.6,
      confidence: 'high',
    },
    {
      name: 'white rice, cooked',
      portion_desc: 'about 1 cup',
      grams_low: 140,
      grams_mid: 180,
      grams_high: 240,
      kcal_per_100g: 130,
      protein_g: 4.9,
      carbs_g: 50,
      fat_g: 0.5,
      confidence: 'medium',
    },
  ],
  hidden_additions: [{ name: 'cooking oil', kcal: 90 }],
  notes: 'Portion of rice is hard to judge.',
} as const

export const SAMPLE_TEXT = JSON.stringify(SAMPLE_MODEL_JSON)

/** Smallest thing the JPEG sniffer accepts as image/jpeg. */
export function fakeJpegBlob(extra = 64): Blob {
  const bytes = new Uint8Array(extra)
  bytes.set([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46])
  return new Blob([bytes], { type: 'image/jpeg' })
}

export function geminiInteractionReply(text: string): unknown {
  return { id: 'int_1', status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text }] }] }
}

export function geminiGenerateContentReply(text: string): unknown {
  return { candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP' }] }
}

export function chatReply(text: string, finish = 'stop'): unknown {
  return { id: 'c1', choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: finish }] }
}

export const GEMINI_429_DAILY = {
  error: {
    code: 429,
    message:
      'You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https://ai.google.dev/gemini-api/docs/rate-limits. To monitor your current usage, head to: https://ai.dev/rate-limit. \n* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 500, model: gemini-3.5-flash-lite\nPlease retry in 4h58m5.403971071s.',
    status: 'RESOURCE_EXHAUSTED',
    details: [
      { '@type': 'type.googleapis.com/google.rpc.Help', links: [{ description: 'Learn more', url: 'https://ai.google.dev/gemini-api/docs/rate-limits' }] },
      {
        '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
        violations: [
          {
            quotaMetric: 'generativelanguage.googleapis.com/generate_content_free_tier_requests',
            quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier',
            quotaDimensions: { location: 'global', model: 'gemini-3.5-flash-lite' },
            quotaValue: '500',
          },
        ],
      },
      { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '17885s' },
    ],
  },
}

export const GEMINI_429_MINUTE = {
  error: {
    code: 429,
    message: 'You exceeded your current quota. Please retry in 59s.',
    status: 'RESOURCE_EXHAUSTED',
    details: [
      {
        '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
        violations: [
          {
            quotaMetric: 'generativelanguage.googleapis.com/generate_content_free_tier_requests',
            quotaId: 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier',
            quotaDimensions: { location: 'global', model: 'gemini-3.5-flash-lite' },
            quotaValue: '15',
          },
        ],
      },
      { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '59s' },
    ],
  },
}
