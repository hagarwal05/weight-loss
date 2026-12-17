import { describe, expect, it, vi } from 'vitest'
import { AiError } from './errors'
import { backoffDelay, buildChain, isAutoEligible, runWithFallback, type ChainEntry, type KeySource } from './fallback'
import { defaultProviderConfigs } from './presets'
import type { AiProviderConfig, EstimateResult, MealEstimator } from './provider'

function cfg(id: string, over: Partial<AiProviderConfig> = {}): AiProviderConfig {
  return { id, kind: 'openai-compatible', label: id.toUpperCase(), baseUrl: `https://${id}.test/v1`, model: `${id}-model`, enabled: true, paid: false, ...over }
}

const stubResult = (config: AiProviderConfig): EstimateResult => ({
  draft: { estimate: true } as EstimateResult['draft'],
  providerId: config.id,
  model: config.model,
  usedFallbackModel: false,
  elapsedMs: 1,
})

/** Estimator stub whose estimateFromText plays a script of outcomes (Error = throw, otherwise result). */
function scripted(config: AiProviderConfig, script: Array<AiError | 'ok'>) {
  let index = 0
  const estimator = {
    config,
    estimateFromText: vi.fn(async () => {
      const step = script[Math.min(index++, script.length - 1)]
      if (step === 'ok') return stubResult(config)
      throw step
    }),
  } as unknown as MealEstimator
  return estimator
}

const entry = (config: AiProviderConfig, script: Array<AiError | 'ok'>): ChainEntry => ({ config, estimator: scripted(config, script) })
const op = (estimator: MealEstimator, signal: AbortSignal | undefined) => estimator.estimateFromText({ text: 'x' }, signal)

const rate = (init: ConstructorParameters<typeof AiError>[2] = {}) => new AiError('rate-limit', 'limited', { status: 429, ...init })
const server = () => new AiError('server', 'down', { status: 503 })
const net = () => new AiError('network', 'offline')
const auth = () => new AiError('auth', 'bad key', { status: 401 })

function harness(randomValues: number[] = [0.5]) {
  const sleeps: number[] = []
  let r = 0
  return {
    sleeps,
    sleep: async (ms: number) => {
      sleeps.push(ms)
    },
    random: () => randomValues[r++ % randomValues.length]!,
  }
}

describe('buildChain: free + enabled + keyed only (DECISIONS D6)', () => {
  const keys = (have: string[]): KeySource => ({ hasKey: async (id) => have.includes(id), getKey: async (id) => (have.includes(id) ? `key-${id}` : null) })
  const fake = (config: AiProviderConfig) => ({ config }) as unknown as MealEstimator

  it('filters out disabled providers, providers without a key and PAID providers, keeping order', async () => {
    const configs = [cfg('a'), cfg('b', { enabled: false }), cfg('c'), cfg('d', { paid: true }), cfg('e')]
    const chain = await buildChain(configs, keys(['a', 'b', 'd', 'e']), { createEstimator: fake })
    expect(chain.map((c) => c.config.id)).toEqual(['a', 'e']) // b disabled, c no key, d paid
  })

  it('a paid provider can NEVER appear in an automatic chain, even enabled and with a key', async () => {
    const paidConfigs = [cfg('openai', { paid: true, label: 'OpenAI (PAID)' }), cfg('anthropic', { paid: true, label: 'Anthropic (PAID)' })]
    const chain = await buildChain([...paidConfigs, cfg('free')], keys([...paidConfigs.map((p) => p.id), 'free']), { createEstimator: fake })
    expect(chain.map((c) => c.config.id)).toEqual(['free'])
    for (const entry of chain) expect(entry.config.paid).toBe(false)
    expect(paidConfigs.every((p) => p.enabled && p.paid && !isAutoEligible(p))).toBe(true) // enabled + keyed, still excluded
  })

  it('runWithFallback also refuses a hand-built chain containing a paid provider', async () => {
    const paid = entry(cfg('paid', { paid: true }), ['ok'])
    const free = entry(cfg('free'), ['ok'])
    const outcome = await runWithFallback([paid, free], op)
    expect(outcome.providerId).toBe('free')
    expect(paid.estimator.estimateFromText).not.toHaveBeenCalled()
    await expect(runWithFallback([paid], op)).rejects.toMatchObject({ kind: 'no-key' }) // nothing left to try
  })

  it('every shipped preset is free; none ships enabled with paid:true', () => {
    const shipped = defaultProviderConfigs()
    expect(shipped.every((c) => !c.paid)).toBe(true)
    expect(shipped.map((c) => c.id)).toEqual(['gemini', 'groq', 'openrouter', 'custom']) // D7 order
  })

  it('passes the stored key through lazily (getKey, not the key itself)', async () => {
    const seen: Array<() => Promise<string | null>> = []
    await buildChain([cfg('a')], keys(['a']), { createEstimator: (config, getKey) => (seen.push(getKey), fake(config)) })
    expect(await seen[0]!()).toBe('key-a')
  })
})

describe('runWithFallback: order and retries', () => {
  it('first provider answers: returns it, nothing skipped, no sleep', async () => {
    const h = harness()
    const a = entry(cfg('a'), ['ok'])
    const b = entry(cfg('b'), ['ok'])
    const outcome = await runWithFallback([a, b], op, h)
    expect(outcome).toMatchObject({ providerId: 'a', model: 'a-model', skipped: [], retries: 0 })
    expect(b.estimator.estimateFromText).not.toHaveBeenCalled()
    expect(h.sleeps).toEqual([])
  })

  it('retries a transient 5xx on the same provider with jittered exponential backoff, then succeeds', async () => {
    const h = harness([0.5, 0.5]) // jitter factor 1.0
    const a = entry(cfg('a'), [server(), server(), 'ok'])
    const outcome = await runWithFallback([a, entry(cfg('b'), ['ok'])], op, h)
    expect(outcome).toMatchObject({ providerId: 'a', retries: 2 })
    expect(h.sleeps).toEqual([800, 1600]) // base 800 * 2^(n-1) * (0.5 + 0.5)
    expect(a.estimator.estimateFromText).toHaveBeenCalledTimes(3)
  })

  it('jitter spans 50%-150% of the exponential delay, capped at maxDelayMs', () => {
    expect(backoffDelay(1, () => 0, 800, 8000)).toBe(400)
    expect(backoffDelay(1, () => 0.999999, 800, 8000)).toBe(1200)
    expect(backoffDelay(2, () => 0.5, 800, 8000)).toBe(1600)
    expect(backoffDelay(10, () => 0.5, 800, 8000)).toBe(8000)
  })

  it('seeded random gives a reproducible schedule', async () => {
    const run = async () => {
      const h = harness([0.1, 0.9])
      await runWithFallback([entry(cfg('a'), [net(), net(), 'ok'])], op, h)
      return h.sleeps
    }
    expect(await run()).toEqual(await run())
    expect(await run()).toEqual([Math.round(800 * 0.6), Math.round(1600 * 1.4)])
  })

  it('at most 2 retries on one provider (3 attempts), then moves to the next and reports the skip', async () => {
    const h = harness()
    const a = entry(cfg('a'), [server()])
    const b = entry(cfg('b'), ['ok'])
    const outcome = await runWithFallback([a, b], op, h)
    expect(a.estimator.estimateFromText).toHaveBeenCalledTimes(3)
    expect(h.sleeps).toHaveLength(2)
    expect(outcome.providerId).toBe('b')
    expect(outcome.skipped.map((s) => [s.providerId, s.error.kind])).toEqual([['a', 'server']])
  })

  it('maxRetries is configurable (0 = move on immediately)', async () => {
    const h = harness()
    const a = entry(cfg('a'), [net()])
    await runWithFallback([a, entry(cfg('b'), ['ok'])], op, { ...h, maxRetries: 0 })
    expect(a.estimator.estimateFromText).toHaveBeenCalledTimes(1)
    expect(h.sleeps).toEqual([])
  })

  it('honours a short retryAfter on 429 (waits at least that long)', async () => {
    const h = harness([0.5])
    const a = entry(cfg('a'), [rate({ retryAfterMs: 5000, quota: { source: 'headers', scope: 'minute' } }), 'ok'])
    await runWithFallback([a], op, h)
    expect(h.sleeps).toEqual([5000]) // max(5000, 800)
  })

  it('a long retryAfter (> maxWaitMs) is not waited out: straight to the next provider', async () => {
    const h = harness()
    const a = entry(cfg('a'), [rate({ retryAfterMs: 120_000 })])
    const outcome = await runWithFallback([a, entry(cfg('b'), ['ok'])], op, h)
    expect(a.estimator.estimateFromText).toHaveBeenCalledTimes(1)
    expect(h.sleeps).toEqual([])
    expect(outcome.providerId).toBe('b')
  })

  it('a DAILY quota 429 skips retries even with no retryAfter', async () => {
    const h = harness()
    const a = entry(cfg('a'), [rate({ quota: { source: 'error-body', scope: 'day', metric: 'RPD' } })])
    const outcome = await runWithFallback([a, entry(cfg('b'), ['ok'])], op, h)
    expect(a.estimator.estimateFromText).toHaveBeenCalledTimes(1)
    expect(outcome.skipped[0]?.quota).toMatchObject({ scope: 'day', metric: 'RPD' })
  })

  it('network failure and cors-suspected move on (cors-suspected without retrying)', async () => {
    const h = harness()
    const a = entry(cfg('a'), [new AiError('cors-suspected', 'cors')])
    const outcome = await runWithFallback([a, entry(cfg('b'), ['ok'])], op, h)
    expect(a.estimator.estimateFromText).toHaveBeenCalledTimes(1)
    expect(outcome.providerId).toBe('b')
  })
})

describe('runWithFallback: errors that must surface', () => {
  it('401/403 (auth) is surfaced immediately: no retry, no fallback (the key is wrong)', async () => {
    const h = harness()
    const a = entry(cfg('a'), [auth()])
    const b = entry(cfg('b'), ['ok'])
    await expect(runWithFallback([a, b], op, h)).rejects.toMatchObject({ kind: 'auth', providerId: 'a' })
    expect(a.estimator.estimateFromText).toHaveBeenCalledTimes(1)
    expect(b.estimator.estimateFromText).not.toHaveBeenCalled()
    expect(h.sleeps).toEqual([])
  })

  it('auth on the SECOND provider after the first was rate-limited is still surfaced', async () => {
    const h = harness()
    const chain = [entry(cfg('a'), [rate({ quota: { source: 'error-body', scope: 'day' } })]), entry(cfg('b'), [auth()])]
    await expect(runWithFallback(chain, op, h)).rejects.toMatchObject({ kind: 'auth', providerId: 'b' })
  })

  it.each([
    ['schema', new AiError('schema', 'unusable')],
    ['blocked', new AiError('blocked', 'safety')],
    ['request', new AiError('request', 'bad model')],
    ['no-key', new AiError('no-key', 'no key')],
  ] as const)('%s is about this request, not the provider: surfaced without trying the next one', async (kind, error) => {
    const b = entry(cfg('b'), ['ok'])
    await expect(runWithFallback([entry(cfg('a'), [error]), b], op, harness())).rejects.toMatchObject({ kind })
    expect(b.estimator.estimateFromText).not.toHaveBeenCalled()
  })

  it('abort: stops immediately, never sleeps, never tries the next provider', async () => {
    const controller = new AbortController()
    const a = entry(cfg('a'), [server()])
    ;(a.estimator.estimateFromText as ReturnType<typeof vi.fn>).mockImplementation(async () => {
      controller.abort()
      throw server()
    })
    const b = entry(cfg('b'), ['ok'])
    await expect(runWithFallback([a, b], op, { signal: controller.signal, sleep: async () => undefined })).rejects.toMatchObject({ kind: 'aborted' })
    expect(b.estimator.estimateFromText).not.toHaveBeenCalled()
  })

  it('an AiError("aborted") from an estimator is passed straight through', async () => {
    await expect(runWithFallback([entry(cfg('a'), [new AiError('aborted', 'x')])], op, harness())).rejects.toMatchObject({ kind: 'aborted' })
  })

  it('non-AiError exceptions are programmer errors and propagate unchanged', async () => {
    const boom = new TypeError('bug')
    const a = entry(cfg('a'), [])
    ;(a.estimator.estimateFromText as ReturnType<typeof vi.fn>).mockRejectedValue(boom)
    await expect(runWithFallback([a, entry(cfg('b'), ['ok'])], op, harness())).rejects.toBe(boom)
  })

  it('empty chain -> no-key error telling the user to add a free key', async () => {
    await expect(runWithFallback([], op)).rejects.toMatchObject({ kind: 'no-key', message: expect.stringMatching(/free key/) })
  })

  it('everything limited -> the last error kind, naming every provider tried', async () => {
    const h = harness()
    const day = { source: 'error-body', scope: 'day' } as const
    const chain = [entry(cfg('a'), [rate({ quota: day })]), entry(cfg('b'), [rate({ quota: day })]), entry(cfg('c'), [server()])]
    const error = await runWithFallback(chain, op, { ...h, maxRetries: 0 }).catch((e: AiError) => e)
    expect(error).toBeInstanceOf(AiError)
    expect((error as AiError).kind).toBe('server')
    expect((error as AiError).message).toMatch(/A, B, C are all unavailable/)
    expect((error as AiError).providerId).toBe('c')
  })
})

describe('runWithFallback: reporting', () => {
  it('reports the answering provider/model (from the result) and the skipped-because-limited providers', async () => {
    const a = cfg('a')
    const b = cfg('b')
    const sb = scripted(b, ['ok'])
    ;(sb.estimateFromText as ReturnType<typeof vi.fn>).mockResolvedValue({ ...stubResult(b), model: 'b-fallback-model', usedFallbackModel: true })
    const outcome = await runWithFallback([{ config: a, estimator: scripted(a, [rate({ retryAfterMs: 99_999, quota: { source: 'error-body', scope: 'day' } })]) }, { config: b, estimator: sb }], op, harness())
    expect(outcome.providerId).toBe('b')
    expect(outcome.model).toBe('b-fallback-model')
    expect(outcome.skipped).toHaveLength(1)
    expect(outcome.skipped[0]).toMatchObject({ providerId: 'a', label: 'A' })
    expect(outcome.skipped[0]!.error.kind).toBe('rate-limit')
  })

  it('onAttempt fires per attempt for progress UI', async () => {
    const seen: string[] = []
    await runWithFallback([entry(cfg('a'), [server(), 'ok'])], op, { ...harness(), onAttempt: ({ providerId, attempt }) => seen.push(`${providerId}#${attempt}`) })
    expect(seen).toEqual(['a#1', 'a#2'])
  })

  it('the abortable default sleep rejects with aborted when the signal fires during a wait', async () => {
    vi.useFakeTimers()
    try {
      const controller = new AbortController()
      const a = entry(cfg('a'), [server()])
      const pending = runWithFallback([a], op, { signal: controller.signal, random: () => 0.5 }).catch((e: AiError) => e)
      await vi.advanceTimersByTimeAsync(100)
      controller.abort()
      expect(((await pending) as AiError).kind).toBe('aborted')
      expect(a.estimator.estimateFromText).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })
})
