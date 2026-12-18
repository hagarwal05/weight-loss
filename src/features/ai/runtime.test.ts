import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AI_CONFIG_KEY, AiError, defaultAiConfig, type AiConfig } from '@/ai'
import { exportBackup, getSetting, type MirrorDB } from '@/db'
import { blobText, disposeDb, installJsdomBlobPolyfill, useOnboardedAppDb } from '@/test/db'
import { z } from 'zod'
import {
  EstimateError,
  computeReadiness,
  estimate,
  getVault,
  liveChain,
  readKeyStatus,
  removeAllKeys,
  removeProviderKey,
  saveProviderKey,
  setRuntimeOverrides,
  settingsAccess,
  testProvider,
  toAiError,
  triedLabels,
  updateAiConfig,
} from './runtime'
import { GROQ_TEST_KEY, TEST_KEY, fakeEstimators, instantFallback, memoryVault, sampleDraft, waitForAbort, type Behaviors } from './testKit'
import { fakeJpegBlob } from '@/ai/testUtils'

installJsdomBlobPolyfill()

let db: MirrorDB
beforeEach(async () => {
  db = await useOnboardedAppDb()
})
afterEach(async () => {
  setRuntimeOverrides()
  await disposeDb(db)
})

const IMAGE = { image: fakeJpegBlob() }
const ids = async (prefer?: string) => (await liveChain(prefer)).map((entry) => entry.config.id)

function rateLimited(scope: 'day' | 'minute', providerId: string) {
  return new AiError('rate-limit', `${providerId} is limited.`, { status: 429, providerId, retryAfterMs: 5000, quota: { source: 'error-body', scope } })
}

describe('chain building (D6: only enabled, free, keyed providers)', () => {
  it('is empty with no keys, and estimate() says there is no key (with a code the UI can act on)', async () => {
    setRuntimeOverrides({ vault: memoryVault(), createEstimator: fakeEstimators().create })
    expect(await ids()).toEqual([])
    const error = await estimate('photo', IMAGE).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(AiError)
    expect((error as AiError).kind).toBe('no-key')
  })

  it('contains exactly the providers that are on AND hold a key, in the saved order', async () => {
    const vault = memoryVault()
    setRuntimeOverrides({ vault, createEstimator: fakeEstimators().create })
    await vault.setKey('gemini', TEST_KEY)
    await vault.setKey('groq', GROQ_TEST_KEY)
    expect(await ids()).toEqual(['gemini', 'groq'])

    await updateAiConfig((config) => ({ ...config, order: ['groq', 'gemini', 'openrouter', 'custom'] }))
    expect(await ids()).toEqual(['groq', 'gemini'])

    await updateAiConfig((config) => ({ ...config, providers: { ...config.providers, groq: { enabled: false } } }))
    expect(await ids()).toEqual(['gemini'])
  })

  it('never includes a paid provider: a custom endpoint stays out until the user confirms it is free', async () => {
    const vault = memoryVault()
    setRuntimeOverrides({ vault, createEstimator: fakeEstimators().create })
    await vault.setKey('custom', 'sk-custom-key-0123456789abcdef')
    const custom = (freeConfirmed: boolean): ((config: AiConfig) => AiConfig) => (config) => ({
      ...config,
      providers: { ...config.providers, custom: { enabled: true } },
      custom: { baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1', model: 'qwen-vl-plus', label: 'Qwen', freeConfirmed },
    })

    await updateAiConfig(custom(false))
    expect(await ids()).toEqual([])
    expect((await estimate('photo', IMAGE).catch((e: unknown) => e)) as AiError).toMatchObject({ kind: 'no-key' })

    await updateAiConfig(custom(true))
    expect(await ids()).toEqual(['custom'])
  })

  it('reports why a saved key is idle (switched off) instead of calling it "no key"', async () => {
    const vault = memoryVault()
    await vault.setKey('groq', GROQ_TEST_KEY)
    const config: AiConfig = { ...defaultAiConfig(), providers: { ...defaultAiConfig().providers, groq: { enabled: false } } }
    const readiness = computeReadiness(config, await readKeyStatus(vault))
    expect(readiness.providers).toEqual([])
    expect(readiness.anyKey).toBe(true)
    expect(readiness.idleWithKey).toEqual(['Groq'])
  })
})

describe('estimate()', () => {
  async function ready(script: Record<string, Behaviors> = {}) {
    const vault = memoryVault()
    const fake = fakeEstimators(script)
    setRuntimeOverrides({ vault, createEstimator: fake.create, fallback: instantFallback })
    await vault.setKey('gemini', TEST_KEY)
    await vault.setKey('groq', GROQ_TEST_KEY)
    return fake
  }

  it('returns the draft with provider, model, label and whether a stronger model exists (Gemini only)', async () => {
    const fake = await ready()
    const outcome = await estimate('photo', { ...IMAGE, hint: 'Thai' })
    expect(outcome.provider).toBe('gemini')
    expect(outcome.providerLabel).toBe('Google Gemini')
    expect(outcome.model).toBe('gemini-3.5-flash-lite')
    expect(outcome.canReanalyze).toBe(true)
    expect(outcome.skipped).toEqual([])
    expect(outcome.draft.estimate).toBe(true)
    expect(outcome.draft.totals.kcal).toBe(539)
    expect(fake.calls).toEqual([{ provider: 'gemini', kind: 'photo', input: { ...IMAGE, hint: 'Thai' } }])
  })

  it('falls to the next provider when the first hits its daily limit, and says who was skipped', async () => {
    const fake = await ready({ gemini: { photo: async () => Promise.reject(rateLimited('day', 'gemini')) } })
    const outcome = await estimate('photo', IMAGE)
    expect(outcome.provider).toBe('groq')
    expect(outcome.canReanalyze).toBe(false)
    expect(outcome.skipped.map((s) => s.providerId)).toEqual(['gemini'])
    // A daily limit is not retried (waiting hours is pointless).
    expect(fake.calls.filter((c) => c.provider === 'gemini')).toHaveLength(1)
  })

  it('when every provider is limited, throws the rate-limit error and remembers who was tried', async () => {
    await ready({
      gemini: { photo: async () => Promise.reject(rateLimited('day', 'gemini')) },
      groq: { photo: async () => Promise.reject(rateLimited('minute', 'groq')) },
    })
    const error = (await estimate('photo', IMAGE).catch((e: unknown) => e)) as AiError
    expect(error.kind).toBe('rate-limit')
    expect(error).toBeInstanceOf(EstimateError)
    expect(triedLabels(error)).toEqual(['Google Gemini', 'Groq'])
  })

  it('a wrong key stops at once: another provider would not fix it', async () => {
    const fake = await ready({ gemini: { photo: async () => Promise.reject(new AiError('auth', 'Google rejected it.', { providerId: 'gemini' })) } })
    const error = (await estimate('photo', IMAGE).catch((e: unknown) => e)) as AiError
    expect(error.kind).toBe('auth')
    expect(fake.calls.map((c) => c.provider)).toEqual(['gemini'])
  })

  it('"prefer" sends a follow-up back to the provider that made the draft', async () => {
    const fake = await ready()
    const previous = sampleDraft({ provider: 'groq', model: 'qwen/qwen3.8-27b' })
    await estimate('refine', { previous, instruction: 'two slices' }, undefined, { prefer: 'groq' })
    expect(fake.calls).toEqual([{ provider: 'groq', kind: 'refine', input: { previous, instruction: 'two slices' } }])
  })

  it('re-analyze goes only to a provider that has a better model, and never through the fallback chain', async () => {
    const fake = await ready()
    const outcome = await estimate('reanalyze', IMAGE)
    expect(outcome.model).toBe('gemini-3.8-flash')
    expect(fake.calls.map((c) => c.kind)).toEqual(['reanalyze'])

    const only = memoryVault()
    await only.setKey('groq', GROQ_TEST_KEY)
    setRuntimeOverrides({ vault: only, createEstimator: fakeEstimators().create })
    await updateAiConfig((config) => ({ ...config, providers: { ...config.providers, gemini: { enabled: false } } }))
    expect(((await estimate('reanalyze', IMAGE).catch((e: unknown) => e)) as AiError).code).toBe('no-reanalyze')
  })

  it('an aborted request surfaces as "aborted", not a failure', async () => {
    await ready({ gemini: { photo: (_input, signal) => waitForAbort(signal) } })
    const controller = new AbortController()
    const pending = estimate('photo', IMAGE, controller.signal).catch((e: unknown) => e)
    await new Promise((resolve) => setTimeout(resolve, 10))
    controller.abort()
    expect(((await pending) as AiError).kind).toBe('aborted')
  })

  it('text, "what did I miss" and refine run on the same chain', async () => {
    const fake = await ready()
    await estimate('text', { text: '2 eggs' })
    const draft = sampleDraft()
    await estimate('missed', { ...IMAGE, previous: draft })
    await estimate('refine', { previous: draft, instruction: 'half' })
    expect(fake.calls.map((c) => c.kind)).toEqual(['text', 'missed', 'refine'])
  })
})

describe('toAiError', () => {
  it('turns anything into a typed error with a message that is safe to show', () => {
    expect(toAiError(new TypeError('boom with secret AIzaSyD-SENTINEL-KEY-0123456789abcdefg')).message).not.toContain('AIza')
    expect(toAiError('weird').kind).toBe('request')
    expect(toAiError(Object.assign(new Error('x'), { name: 'AbortError' })).kind).toBe('aborted')
    const typed = new AiError('server', 'down')
    expect(toAiError(typed)).toBe(typed)
  })
})

describe('testProvider()', () => {
  it('tests a provider even while it is switched off, using the saved model settings', async () => {
    const vault = memoryVault()
    const fake = fakeEstimators({ groq: { test: async () => ({ ok: false, providerId: 'groq', kind: 'network', message: 'No answer', error: new AiError('network', 'No answer') }) } })
    setRuntimeOverrides({ vault, createEstimator: fake.create })
    await vault.setKey('groq', GROQ_TEST_KEY)
    await updateAiConfig((config) => ({ ...config, providers: { ...config.providers, groq: { enabled: false, model: 'openai/gpt-oss-20b' } } }))
    const result = await testProvider('groq')
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.kind).toBe('network')
  })

  it('waits for a config edit made just before it (the model name typed, then Test pressed)', async () => {
    const vault = memoryVault()
    let seenModel = ''
    setRuntimeOverrides({
      vault,
      createEstimator: (config) => ({
        ...fakeEstimators().create(config, async () => null),
        testConnection: async () => {
          seenModel = config.model
          return { ok: true, providerId: config.id, model: config.model, latencyMs: 1, message: 'ok' }
        },
      }),
    })
    await vault.setKey('gemini', TEST_KEY)
    void updateAiConfig((config) => ({ ...config, providers: { ...config.providers, gemini: { model: 'gemini-9-test' } } }))
    await testProvider('gemini')
    expect(seenModel).toBe('gemini-9-test')
  })
})

describe('keys never leave the vault', () => {
  it('saving a key stores it encrypted, masks it to the last 4, and keeps it out of settings and backups', async () => {
    const result = await saveProviderKey('gemini', `  ${TEST_KEY}  `)
    expect(result).toEqual({ ok: true, masked: `••••${TEST_KEY.slice(-4)}` })
    await updateAiConfig((config) => ({ ...config, providers: { ...config.providers, gemini: { model: 'gemini-3.5-flash-lite' } } }))

    const status = await readKeyStatus()
    expect(status.has.gemini).toBe(true)
    expect(status.masks.gemini).toBe(`••••${TEST_KEY.slice(-4)}`)
    expect(JSON.stringify(status)).not.toContain(TEST_KEY)

    const settings = JSON.stringify(await db.settings.toArray())
    expect(settings).not.toContain(TEST_KEY)
    expect(JSON.stringify(await getSetting(AI_CONFIG_KEY, z.unknown()))).not.toContain(TEST_KEY)

    const backup = await blobText(await exportBackup())
    expect(backup).not.toContain(TEST_KEY)
    expect(backup).not.toContain('ai-key-cipher')
    // The wrapped copy in the secrets table is not the plain key either.
    expect(JSON.stringify(await db.secrets.toArray())).not.toContain(TEST_KEY)
  })

  it('rejects a bad paste with a message that does not echo it', async () => {
    const result = await saveProviderKey('gemini', 'not a key at all')
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.message).not.toContain('not a key at all')
    expect((await readKeyStatus()).has.gemini).toBe(false)
  })

  it('remove and remove-all erase keys; the other providers are untouched by a single removal', async () => {
    await saveProviderKey('gemini', TEST_KEY)
    await saveProviderKey('groq', GROQ_TEST_KEY)
    await removeProviderKey('gemini')
    expect((await readKeyStatus()).has).toMatchObject({ gemini: false, groq: true })
    await removeAllKeys()
    expect((await readKeyStatus()).has).toMatchObject({ gemini: false, groq: false })
    expect(await getVault().hasKey('groq')).toBe(false)
  })
})

describe('updateAiConfig', () => {
  it('serialises quick successive edits so none is lost', async () => {
    await Promise.all([
      updateAiConfig((config) => ({ ...config, providers: { ...config.providers, groq: { ...config.providers.groq, enabled: false } } })),
      updateAiConfig((config) => ({ ...config, providers: { ...config.providers, gemini: { ...config.providers.gemini, model: 'gemini-x-1' } } })),
      updateAiConfig((config) => ({ ...config, order: ['groq', ...config.order.filter((id) => id !== 'groq')] })),
    ])
    const stored = (await settingsAccess.get(AI_CONFIG_KEY)) as AiConfig
    expect(stored.providers.groq?.enabled).toBe(false)
    expect(stored.providers.gemini?.model).toBe('gemini-x-1')
    expect(stored.order[0]).toBe('groq')
  })

  it('refuses a custom URL that is not on the allowlist, and stores nothing for it', async () => {
    await expect(updateAiConfig((config) => ({ ...config, custom: { ...config.custom, baseUrl: 'https://evil.example.com/v1' } }))).rejects.toThrow(/allowlist/)
    const stored = (await settingsAccess.get(AI_CONFIG_KEY)) as AiConfig | undefined
    expect(stored?.custom.baseUrl ?? '').toBe('')
  })
})
