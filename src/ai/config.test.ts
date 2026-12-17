import { describe, expect, it } from 'vitest'
import { AI_ORIGINS } from '@/lib/aiOrigins'
import { AI_CONFIG_KEY, defaultAiConfig, loadAiConfig, resolveProviders, sanitizeAiConfig, saveAiConfig, validateCustomBaseUrl, type SettingsAccess } from './config'
import { isAutoEligible } from './fallback'

function memorySettings(initial: Record<string, unknown> = {}): SettingsAccess & { data: Map<string, unknown> } {
  const data = new Map(Object.entries(initial))
  return {
    data,
    async get(key) {
      return data.has(key) ? structuredClone(data.get(key)) : undefined
    },
    async set(key, value) {
      data.set(key, structuredClone(value))
    },
  }
}

describe('validateCustomBaseUrl', () => {
  const table: Array<[string, string, boolean, string?]> = [
    ['DashScope international', 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1', true],
    ['DashScope China', 'https://dashscope.aliyuncs.com/compatible-mode/v1', true],
    ['trailing slash is normalised', 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/', true],
    ['surrounding whitespace', '  https://api.groq.com/openai/v1  ', true],
    ['upper-case host', 'https://API.GROQ.COM/openai/v1', true],
    ['default port written out', 'https://api.groq.com:443/openai/v1', true],
    ['openrouter', 'https://openrouter.ai/api/v1', true],
    ['http (not https)', 'http://api.groq.com/openai/v1', false, 'https'],
    ['plain text', 'not a url', false, 'valid web address'],
    ['empty', '', false, 'Enter'],
    ['javascript scheme', 'javascript:alert(1)', false, 'https'],
    ['data scheme', 'data:text/plain,hi', false, 'https'],
    ['unknown host', 'https://evil.example.com/v1', false, 'allowlist'],
    ['LAN Ollama (not allowed under the strict CSP)', 'https://192.168.1.20:11434/v1', false, 'allowlist'],
    ['localhost', 'https://localhost:11434/v1', false, 'allowlist'],
    ['suffix attack', 'https://api.groq.com.evil.example/v1', false, 'allowlist'],
    ['prefix attack', 'https://evilapi.groq.com/v1', false, 'allowlist'],
    ['userinfo trick: allowed host in the credentials', 'https://api.groq.com@evil.example/v1', false, 'password'],
    ['userinfo with allowed host as the real host', 'https://user:pw@api.groq.com/v1', false, 'password'],
    ['non-standard port', 'https://api.groq.com:8443/v1', false, 'allowlist'],
    ['query string (keys leak there)', 'https://api.groq.com/openai/v1?key=abc', false, 'query'],
    ['fragment', 'https://api.groq.com/openai/v1#x', false, 'query'],
    ['unicode lookalike host', 'https://арі.groq.com/v1', false, 'allowlist'],
    ['subdomain of an allowed host', 'https://eu.api.groq.com/v1', false, 'allowlist'],
  ]
  it.each(table)('%s', (_label, input, ok, reasonFragment) => {
    const result = validateCustomBaseUrl(input)
    expect(result.ok).toBe(ok)
    if (!result.ok && reasonFragment) expect(result.reason).toContain(reasonFragment)
  })

  it('returns the normalised URL and origin; strips a trailing slash and the default port', () => {
    expect(validateCustomBaseUrl('https://API.GROQ.COM:443/openai/v1/')).toEqual({ ok: true, url: 'https://api.groq.com/openai/v1', origin: 'https://api.groq.com' })
  })

  it('the rejection names the host and says it is not on the allowlist', () => {
    const result = validateCustomBaseUrl('https://typo-groq.example/v1')
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.reason).toContain('typo-groq.example')
      expect(result.reason).toMatch(/isn't on the allowlist/)
      expect(result.reason).toContain('needs an app update')
    }
  })

  it('every AI_ORIGIN is accepted and nothing outside the list is', () => {
    for (const origin of AI_ORIGINS) expect(validateCustomBaseUrl(`${origin}/v1`).ok).toBe(true)
    expect(validateCustomBaseUrl('https://example.com/v1').ok).toBe(false)
  })
})

describe('AiConfig defaults', () => {
  it('follows DECISIONS D7 order with Gemini selected and enabled; OpenRouter and Custom off', () => {
    const config = defaultAiConfig()
    expect(config.order).toEqual(['gemini', 'groq', 'openrouter', 'custom'])
    expect(config.selected).toBe('gemini')
    const providers = resolveProviders(config)
    expect(providers.map((p) => [p.id, p.enabled])).toEqual([['gemini', true], ['groq', true], ['openrouter', false], ['custom', false]])
    expect(providers.find((p) => p.id === 'gemini')).toMatchObject({ model: 'gemini-3.5-flash-lite', fallbackModel: 'gemma-4-26b-a4b-it', betterModel: 'gemini-3.8-flash' })
    expect(providers.find((p) => p.id === 'groq')).toMatchObject({ visionModel: 'qwen/qwen3.8-27b', textModel: 'openai/gpt-oss-120b' })
    expect(providers.find((p) => p.id === 'openrouter')).toMatchObject({ experimental: true, freeModelsOnly: true })
  })

  it('does not share mutable state between calls', () => {
    const a = resolveProviders(defaultAiConfig())
    a[0]!.model = 'mutated'
    expect(resolveProviders(defaultAiConfig())[0]!.model).toBe('gemini-3.5-flash-lite')
  })
})

describe('resolveProviders: overrides and custom endpoint', () => {
  it('applies model overrides and enabled flags; blank overrides keep the default', () => {
    const config = defaultAiConfig()
    config.providers.gemini = { model: 'gemini-3.6-flash', fallbackModel: '', betterModel: 'gemini-4-hydrogen' }
    config.providers.groq = { enabled: false, visionModel: '  ', textModel: 'openai/gpt-oss-20b' }
    const [gemini, groq] = resolveProviders(config)
    expect(gemini).toMatchObject({ model: 'gemini-3.6-flash', betterModel: 'gemini-4-hydrogen' })
    expect(gemini!.fallbackModel).toBeUndefined() // cleared on purpose
    expect(groq).toMatchObject({ enabled: false, visionModel: 'qwen/qwen3.8-27b', textModel: 'openai/gpt-oss-20b' })
  })

  it('re-orders providers and appends any that are missing', () => {
    const config = { ...defaultAiConfig(), order: ['groq', 'gemini', 'bogus'] }
    expect(resolveProviders(config).map((p) => p.id)).toEqual(['groq', 'gemini', 'openrouter', 'custom'])
  })

  it('custom: a valid allowlisted URL + model resolves, but stays PAID (out of automatic chains) until the user confirms it is free', () => {
    const config = defaultAiConfig()
    config.providers.custom = { enabled: true }
    config.custom = { baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/', model: 'qwen-vl-max', label: 'Qwen', freeConfirmed: false }
    const custom = resolveProviders(config).find((p) => p.id === 'custom')!
    expect(custom).toMatchObject({ baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1', model: 'qwen-vl-max', label: 'Qwen', enabled: true, paid: true })
    expect(isAutoEligible(custom)).toBe(false)
    config.custom.freeConfirmed = true
    const confirmed = resolveProviders(config).find((p) => p.id === 'custom')!
    expect(confirmed.paid).toBe(false)
    expect(isAutoEligible(confirmed)).toBe(true)
  })

  it('custom: an invalid or hostile stored URL is blanked and the provider disabled, never used', () => {
    const config = defaultAiConfig()
    config.providers.custom = { enabled: true }
    config.custom = { baseUrl: 'https://evil.example/v1', model: 'm', label: 'x', freeConfirmed: true }
    expect(resolveProviders(config).find((p) => p.id === 'custom')).toMatchObject({ baseUrl: '', enabled: false })
  })

  it('custom: no model name -> disabled', () => {
    const config = defaultAiConfig()
    config.providers.custom = { enabled: true }
    config.custom = { baseUrl: 'https://api.groq.com/openai/v1', model: '', label: 'x', freeConfirmed: true }
    expect(resolveProviders(config).find((p) => p.id === 'custom')!.enabled).toBe(false)
  })
})

describe('load / save through SettingsAccess', () => {
  it('first load returns defaults; save then load round-trips', async () => {
    const settings = memorySettings()
    expect(await loadAiConfig(settings)).toEqual(defaultAiConfig())
    const config = defaultAiConfig()
    config.selected = 'groq'
    config.providers.groq = { model: 'openai/gpt-oss-20b' }
    await saveAiConfig(settings, config)
    expect(settings.data.has(AI_CONFIG_KEY)).toBe(true)
    expect(await loadAiConfig(settings)).toMatchObject({ selected: 'groq', providers: { groq: { model: 'openai/gpt-oss-20b' } } })
  })

  it('saving a custom URL validates and normalises it; a bad one throws a readable error and writes nothing', async () => {
    const settings = memorySettings()
    const good = defaultAiConfig()
    good.custom = { baseUrl: 'https://API.GROQ.COM/openai/v1/', model: 'm', label: 'x', freeConfirmed: false }
    const saved = await saveAiConfig(settings, good)
    expect(saved.custom.baseUrl).toBe('https://api.groq.com/openai/v1')
    const bad = defaultAiConfig()
    bad.custom = { baseUrl: 'https://evil.example/v1', model: 'm', label: 'x', freeConfirmed: false }
    const fresh = memorySettings()
    await expect(saveAiConfig(fresh, bad)).rejects.toThrow(/allowlist/)
    expect(fresh.data.size).toBe(0)
  })

  it('never stores key-like material: the config object has no key field', () => {
    expect(JSON.stringify(defaultAiConfig())).not.toMatch(/api[_-]?key|secret|token|AIza|gsk_/i)
  })

  it('corrupt stored values are salvaged, not fatal', async () => {
    expect(sanitizeAiConfig(null)).toEqual(defaultAiConfig())
    expect(sanitizeAiConfig('junk')).toEqual(defaultAiConfig())
    expect(sanitizeAiConfig({ version: 9, order: 'x', providers: { gemini: { model: 'ok-model', enabled: 'yes' }, groq: { model: 'good-one' } }, selected: 'gone' })).toMatchObject({
      selected: 'gemini',
      providers: { groq: { model: 'good-one' } },
    })
    const throwing: SettingsAccess = { get: async () => { throw new Error('db closed') }, set: async () => undefined }
    expect(await loadAiConfig(throwing)).toEqual(defaultAiConfig())
  })

  it('rejects model names with spaces or shell-ish characters on load', () => {
    const config = sanitizeAiConfig({ ...defaultAiConfig(), providers: { gemini: { model: 'bad model; rm -rf' }, groq: { model: 'fine/model:1' } } })
    expect(config.providers.gemini).toEqual({ enabled: true }) // invalid override dropped, default kept
    expect(config.providers.groq).toEqual({ model: 'fine/model:1' })
  })
})
