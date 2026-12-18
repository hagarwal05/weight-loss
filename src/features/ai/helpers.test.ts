import { describe, expect, it } from 'vitest'
import { AiError, defaultAiConfig, type ConnectionResult } from '@/ai'
import { describeAiError, describeConnection, errorAllowsRetry, localizeSettingsPointer, quotaLines } from './errorCopy'
import { firstSentence, fmtGrams, formatKcal, formatRange, formatWait, gramsStep, prettyModel, shortProviderName, sliderMax, suggestMealName } from './format'
import { moveProvider, setOverride, setProviderEnabled, validateFreeModelName, validateModelName } from './configEdits'

describe('format', () => {
  it('prettyModel prettifies Gemini ids and leaves anything else alone', () => {
    expect(prettyModel('gemini-3.5-flash-lite')).toBe('Gemini 3.5 Flash-Lite')
    expect(prettyModel('models/gemini-3.8-flash')).toBe('Gemini 3.8 Flash')
    expect(prettyModel('gemma-4-26b-a4b-it')).toBe('gemma-4-26b-a4b-it')
    expect(prettyModel('qwen/qwen3.8-27b')).toBe('qwen/qwen3.8-27b')
  })

  it('formatRange uses an en dash and collapses an empty range', () => {
    expect(formatRange(437.4, 665.6)).toBe('437–666')
    expect(formatRange(120, 120.3)).toBe('120')
  })

  it('large numbers get the same thousands separator as the Log, and units stay with their number', () => {
    expect(formatKcal(1287.4)).toBe('1,287')
    expect(formatRange(1103, 1772)).toBe('1,103–1,772')
    expect(fmtGrams(33.4)).toBe('33\u00A0g')
    expect(firstSentence('Google may use what you send. Do not send anything sensitive.')).toBe('Google may use what you send.')
    expect(firstSentence('No full stop')).toBe('No full stop')
  })

  it('formatWait gives a rough wait in the natural unit', () => {
    expect(formatWait(800)).toBe('1 s')
    expect(formatWait(45_000)).toBe('45 s')
    expect(formatWait(5 * 60_000)).toBe('5 min')
    expect(formatWait(4.9 * 3_600_000)).toBe('5 h')
  })

  it('gramsStep is finer for small portions; sliderMax never falls below the current value', () => {
    expect(gramsStep(20)).toBe(5)
    expect(gramsStep(100)).toBe(10)
    expect(gramsStep(300)).toBe(25)
    expect(sliderMax(100, 100)).toBe(250)
    expect(sliderMax(100, 900)).toBe(900)
    expect(sliderMax(10, 10)).toBe(50)
  })

  it('suggestMealName names a meal after its first two items, capped', () => {
    expect(suggestMealName(['grilled chicken', 'rice', 'oil'])).toBe('Grilled chicken and rice')
    expect(suggestMealName([])).toBe('My meal')
    expect(suggestMealName(['x'.repeat(80)]).length).toBeLessThanOrEqual(48)
  })

  it('shortProviderName handles a custom label', () => {
    expect(shortProviderName('groq')).toBe('Groq')
    expect(shortProviderName('custom', 'Qwen')).toBe('Qwen')
    expect(shortProviderName('custom', 'Custom (OpenAI-compatible)')).toBe('Your custom service')
  })
})

describe('describeAiError: every kind has a plain next step, and none is red-flag language', () => {
  const ctx = { online: true, readyCount: 1 }
  const kinds = ['no-key', 'auth', 'rate-limit', 'server', 'network', 'cors-suspected', 'schema', 'blocked', 'aborted', 'request'] as const

  it.each(kinds)('%s has a title, a body and never blames the user', (kind) => {
    const view = describeAiError(new AiError(kind, 'Something happened', { providerId: 'gemini' }), ctx)
    expect(view.title.length).toBeGreaterThan(3)
    expect(view.body.length).toBeGreaterThan(3)
    expect(`${view.title} ${view.body} ${view.tips.join(' ')}`).not.toMatch(/\b(your fault|you failed|wrong|invalid|error|failed)\b/i)
  })

  it('rate limits split day from minute and mention the wait', () => {
    const day = describeAiError(new AiError('rate-limit', 'x', { retryAfterMs: 2 * 3_600_000, quota: { source: 'error-body', scope: 'day' } }), ctx)
    const minute = describeAiError(new AiError('rate-limit', 'x', { retryAfterMs: 30_000, quota: { source: 'error-body', scope: 'minute' } }), ctx)
    expect(day.title).toBe("Today's free limit is used up")
    expect(day.body).toContain('2 h')
    expect(day.retry).toBe(false)
    expect(minute.body).toContain('30 s')
    expect(minute.retry).toBe(true)
  })

  it('suggests a second provider only when there is just one', () => {
    const error = new AiError('rate-limit', 'x', { quota: { source: 'error-body', scope: 'minute' } })
    expect(describeAiError(error, { online: true, readyCount: 1 }).tips.join(' ')).toContain('second free provider')
    expect(describeAiError(error, { online: true, readyCount: 2 }).tips.join(' ')).not.toContain('second free provider')
  })

  it('network failure while offline says so', () => {
    expect(describeAiError(new AiError('network', 'Load failed'), { online: false, readyCount: 1 }).title).toBe('You look offline')
  })

  it('a model-not-found request sends the user to the model setting, not to retry', () => {
    const view = describeAiError(new AiError('request', 'no such model', { code: 'model-not-found' }), ctx)
    expect(view.settings).toBe(true)
    expect(view.retry).toBe(false)
  })
})

describe('where a message sends the user', () => {
  it('the AI layer says "in Settings"; the app has no such screen, so a sheet says "AI settings" and the card says nothing', () => {
    const msg = "Google didn't accept that API key. Check it in Settings."
    expect(localizeSettingsPointer(msg, 'sheet')).toBe("Google didn't accept that API key. Check it in AI settings.")
    expect(localizeSettingsPointer(msg, 'card')).toBe("Google didn't accept that API key. Check it.")
    const view = describeAiError(new AiError('no-key', 'Add your Groq key in Settings to use AI estimates.', { providerId: 'groq' }), { online: true, readyCount: 0 })
    expect(view.body).toBe('Add your Groq key in AI settings to use AI estimates.')
    expect(view.body).not.toMatch(/in Settings\b/)
  })

  it('a rejected key leads with a plain sentence and never repeats the AI layer\'s own wording', () => {
    const view = describeAiError(new AiError('auth', "Google didn't accept that API key. Check it in Settings.", { providerId: 'gemini' }), { online: true, readyCount: 1 })
    expect(view.title).toBe("Gemini didn't accept the key")
    expect(view.body).toBe("Gemini says this key isn't valid. It may have been copied with a piece missing, or turned off.")
  })

  it('errorAllowsRetry is false exactly where the panel would hide "Try again"', () => {
    expect(errorAllowsRetry(new AiError('rate-limit', 'x', { quota: { source: 'error-body', scope: 'day' } }))).toBe(false)
    expect(errorAllowsRetry(new AiError('rate-limit', 'x', { quota: { source: 'error-body', scope: 'minute' } }))).toBe(true)
    expect(errorAllowsRetry(new AiError('auth', 'x'))).toBe(false)
    expect(errorAllowsRetry(new AiError('request', 'x', { code: 'model-not-found' }))).toBe(false)
    expect(errorAllowsRetry(new AiError('network', 'x'))).toBe(true)
  })
})

describe('describeConnection', () => {
  const ctx = { label: 'Groq', host: 'api.groq.com', experimental: false, online: true }
  const failed = (kind: AiError['kind'], status?: number): ConnectionResult => {
    const error = new AiError(kind, 'msg', status ? { status } : {})
    return { ok: false, providerId: 'groq', kind, message: 'msg', ...(status ? { httpStatus: status } : {}), error }
  }

  it('tells an unreachable host (no status) from a host that answered (status)', () => {
    expect(describeConnection(failed('network'), ctx).hostAnswered).toBe(false)
    expect(describeConnection(failed('auth', 401), ctx).hostAnswered).toBe(true)
    expect(describeConnection(failed('rate-limit', 429), ctx).hostAnswered).toBe(true)
    expect(describeConnection(failed('server', 503), ctx).hostAnswered).toBe(true)
  })

  it('keeps the host and status code behind "details", not in the sentence the user reads', () => {
    const view = describeConnection(failed('auth', 400), ctx)
    expect(view.body).not.toMatch(/api\.groq\.com|HTTP/)
    expect(view.details).toBe('api.groq.com answered (HTTP 400). msg.')
    expect(describeConnection({ ok: true, providerId: 'groq', model: 'm', latencyMs: 400, message: 'Connected. Your Groq key works.' }, ctx).body).toBe('Your Groq key works. It answered in 0.4 s using m.')
  })

  it('names CORS for an experimental host, and plain "down" for a known-good one', () => {
    expect(describeConnection(failed('network'), { ...ctx, experimental: true }).body).toContain('CORS')
    expect(describeConnection(failed('network'), ctx).body).not.toContain('CORS')
  })

  it('quotaLines reads remaining/limit and a reset only when the bucket is empty', () => {
    expect(quotaLines({ source: 'headers', requests: { limit: 100, remaining: 42 } })).toEqual(['Requests left: 42 of 100'])
    expect(quotaLines({ source: 'headers', requests: { limit: 100, remaining: 0, resetAfterMs: 90_000 } })).toEqual(['Requests left: 0 of 100', 'Requests reset in about 2 min'])
    expect(quotaLines(undefined)).toEqual([])
  })
})

describe('configEdits', () => {
  it('moveProvider swaps neighbours and ignores the ends', () => {
    const config = defaultAiConfig()
    expect(moveProvider(config, 'groq', 'up').order.slice(0, 2)).toEqual(['groq', 'gemini'])
    expect(moveProvider(config, 'gemini', 'up')).toBe(config)
    expect(moveProvider(config, 'custom', 'down')).toBe(config)
    expect(moveProvider(config, 'nope', 'up')).toBe(config)
  })

  it('setOverride sets and clears; setProviderEnabled keeps other overrides', () => {
    let config = setOverride(defaultAiConfig(), 'gemini', 'model', 'gemini-x')
    config = setProviderEnabled(config, 'gemini', false)
    expect(config.providers.gemini).toEqual({ enabled: false, model: 'gemini-x' })
    config = setOverride(config, 'gemini', 'model', undefined)
    expect(config.providers.gemini).toEqual({ enabled: false })
  })

  it('model names follow the stored schema; OpenRouter must be :free', () => {
    expect(validateModelName('gemini-3.5-flash-lite')).toBeNull()
    expect(validateModelName('qwen/qwen3.8-27b')).toBeNull()
    expect(validateModelName('bad name')).not.toBeNull()
    expect(validateModelName('-leading')).not.toBeNull()
    expect(validateFreeModelName('qwen/qwen2.5-vl:free')).toBeNull()
    expect(validateFreeModelName('openrouter/free')).toBeNull()
    expect(validateFreeModelName('openai/gpt-4o')).toMatch(/:free/)
  })
})
