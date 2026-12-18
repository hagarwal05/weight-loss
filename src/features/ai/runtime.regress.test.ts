import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AiError, createKeyVault, type AiConfig, type MealEstimator } from '@/ai'
import { fakeJpegBlob } from '@/ai/testUtils'
import { secretsStore, wipeAllData, type MirrorDB } from '@/db'
import { createMemorySecretStore } from '@/lib/secretStore'
import { disposeDb, installJsdomBlobPolyfill, useOnboardedAppDb } from '@/test/db'
import { estimate, getVault, saveProviderKey, setRuntimeOverrides, testProvider, updateAiConfig } from './runtime'
import { GROQ_TEST_KEY, TEST_KEY, fakeEstimators, instantFallback, sampleDraft } from './testKit'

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

describe('an unreadable key on an earlier provider does not stop the chain', () => {
  it('skips the provider whose key no longer decrypts and uses the next one, as the sheet promised', async () => {
    const store = createMemorySecretStore()
    const vault = createKeyVault(store, globalThis.crypto)
    await vault.setKey('gemini', TEST_KEY)
    await vault.setKey('groq', GROQ_TEST_KEY)
    // Same shape, wrong bytes: what a lost wrapping key leaves behind.
    await store.set('ai-key-cipher:gemini', { v: 1, iv: new Uint8Array(12), ciphertext: new Uint8Array(48) })
    // Real estimators that read the key like production does (the fakes never call getKey).
    const reached: string[] = []
    setRuntimeOverrides({
      vault,
      fallback: instantFallback,
      createEstimator: (config, getKey): MealEstimator => ({
        ...fakeEstimators().create(config, getKey),
        estimateFromPhoto: async () => {
          const key = await getKey()
          if (!key) throw new AiError('no-key', 'no key', { providerId: config.id })
          reached.push(config.id)
          return { draft: sampleDraft({ provider: config.id, model: config.model }), providerId: config.id, model: config.model, usedFallbackModel: false, elapsedMs: 1 }
        },
      }),
    })
    const outcome = await estimate('photo', IMAGE)
    expect(outcome.provider).toBe('groq')
    expect(reached).toEqual(['groq'])
  })
})

describe('"Re-analyze with a better model" survives a follow-up', () => {
  it('a correction or "what did I miss?" on a Gemini draft still offers the stronger model', async () => {
    const vault = createKeyVault(createMemorySecretStore(), globalThis.crypto)
    await vault.setKey('gemini', TEST_KEY)
    setRuntimeOverrides({ vault, createEstimator: fakeEstimators().create, fallback: instantFallback })
    const first = await estimate('photo', IMAGE)
    const refined = await estimate('refine', { previous: first.draft, instruction: 'two slices' }, undefined, { prefer: first.provider })
    const missed = await estimate('missed', { ...IMAGE, previous: first.draft }, undefined, { prefer: first.provider })
    expect([first.canReanalyze, refined.canReanalyze, missed.canReanalyze]).toEqual([true, true, true])
    // A text-only draft has no photo to re-run.
    expect((await estimate('text', { text: '2 eggs' })).canReanalyze).toBe(false)
  })
})

describe('Test connection never contacts a service that might charge money (D6)', () => {
  it('a custom endpoint is refused until "this endpoint is free" is ticked', async () => {
    const vault = createKeyVault(createMemorySecretStore(), globalThis.crypto)
    await vault.setKey('custom', 'sk-custom-key-0123456789abcdef')
    const fake = fakeEstimators()
    let tested = 0
    setRuntimeOverrides({
      vault,
      createEstimator: (config, getKey) => ({
        ...fake.create(config, getKey),
        testConnection: async () => {
          tested += 1
          return { ok: true, providerId: config.id, model: config.model, latencyMs: 1, message: 'ok' }
        },
      }),
    })
    const custom = (freeConfirmed: boolean): ((config: AiConfig) => AiConfig) => (config) => ({
      ...config,
      providers: { ...config.providers, custom: { enabled: true } },
      custom: { baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1', model: 'qwen-vl-plus', label: 'Qwen', freeConfirmed },
    })
    await updateAiConfig(custom(false))
    const refused = await testProvider('custom')
    expect(refused.ok).toBe(false)
    if (!refused.ok) expect(refused.error.code).toBe('paid-provider')
    expect(tested).toBe(0)

    await updateAiConfig(custom(true))
    expect((await testProvider('custom')).ok).toBe(true)
    expect(tested).toBe(1)
  })
})

describe('a key saved after "Delete all my data" survives a restart', () => {
  it('re-saving after a wipe is readable by a fresh vault over the same storage', async () => {
    setRuntimeOverrides() // the real vault over the real secrets table
    expect((await saveProviderKey('gemini', TEST_KEY)).ok).toBe(true)
    await wipeAllData() // clears the wrap row, but the page-lifetime vault still remembers the old wrap key
    const second = 'AIzaSyD-SECOND-KEY-0123456789abcdefgh'
    expect((await saveProviderKey('gemini', second)).ok).toBe(true)
    expect(await getVault().getKey('gemini')).toBe(second)
    // A new page load: a new vault, no memory of the old wrap key.
    const afterRestart = createKeyVault(secretsStore, globalThis.crypto)
    expect(await afterRestart.getKey('gemini')).toBe(second)
  })
})
