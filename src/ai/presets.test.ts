import { describe, expect, it } from 'vitest'
import { AI_DISCLOSURES, AI_KEY_STORAGE_COPY, AI_SENT_DATA_COPY, CUSTOM_PRESET, ESTIMATE_ACCURACY_COPY, GEMINI_PRESET, GROQ_PRESET, OPENROUTER_PRESET, PAID_PRESETS, PROVIDER_PRESETS, defaultProviderConfigs, presetFor } from './presets'
import { AI_ORIGINS } from '@/lib/aiOrigins'
import { isFreeModelId } from './provider'

describe('presets (DECISIONS D7)', () => {
  it('default order: Gemini, Groq, OpenRouter, Custom', () => {
    expect(PROVIDER_PRESETS.map((p) => p.config.id)).toEqual(['gemini', 'groq', 'openrouter', 'custom'])
  })

  it('Gemini: native REST, free-tier model defaults per D7', () => {
    expect(GEMINI_PRESET.config).toMatchObject({
      kind: 'gemini',
      baseUrl: 'https://generativelanguage.googleapis.com',
      model: 'gemini-3.5-flash-lite',
      fallbackModel: 'gemma-4-26b-a4b-it',
      betterModel: 'gemini-3.8-flash',
      apiVariant: 'interactions',
      paid: false,
    })
  })

  it('Groq: OpenAI-compatible, qwen vision + gpt-oss text', () => {
    expect(GROQ_PRESET.config).toMatchObject({ kind: 'openai-compatible', baseUrl: 'https://api.groq.com/openai/v1', visionModel: 'qwen/qwen3.8-27b', textModel: 'openai/gpt-oss-120b', paid: false })
  })

  it('OpenRouter: experimental (CORS unverified), free models only, off by default, default model is free', () => {
    expect(OPENROUTER_PRESET.config).toMatchObject({ baseUrl: 'https://openrouter.ai/api/v1', experimental: true, freeModelsOnly: true, enabled: false, paid: false })
    expect(isFreeModelId(OPENROUTER_PRESET.config.model)).toBe(true)
    expect(OPENROUTER_PRESET.notes).toMatch(/CORS/)
  })

  it('every free preset: no paid flag, has a signup URL, a key hint, advisory limits and a privacy line', () => {
    for (const preset of PROVIDER_PRESETS) {
      expect(preset.config.paid).toBe(false)
      expect(preset.signupUrl).toMatch(/^https:\/\//)
      expect(preset.keyHint.length).toBeGreaterThan(20)
      expect(preset.privacy.length).toBeGreaterThan(20)
      expect(preset.limits.length).toBeGreaterThan(10)
    }
  })

  it('limits are labelled "as observed" for the providers whose numbers are not published', () => {
    expect(GEMINI_PRESET.limits).toMatch(/as observed/i)
    expect(GEMINI_PRESET.limits).toMatch(/Google publishes no free-tier numbers/)
    expect(GROQ_PRESET.limits).toMatch(/as observed/i)
    expect(OPENROUTER_PRESET.limits).toMatch(/as observed/i)
  })

  it('disclosures: Gemini free tier is human-reviewed/used for products and sends EEA/UK/CH users to Groq; Groq says no training', () => {
    expect(AI_DISCLOSURES.gemini).toMatch(/improve its products/)
    expect(AI_DISCLOSURES.gemini).toMatch(/human reviewers/)
    expect(AI_DISCLOSURES.gemini).toMatch(/EEA, UK or Switzerland/)
    expect(AI_DISCLOSURES.gemini).toMatch(/Groq/)
    expect(AI_DISCLOSURES.groq).toMatch(/training/)
    expect(AI_DISCLOSURES.groq).toMatch(/may not use/)
    for (const preset of PROVIDER_PRESETS) expect(AI_DISCLOSURES[preset.config.id]).toBe(preset.privacy)
  })

  it('accuracy and data-sent copy', () => {
    expect(ESTIMATE_ACCURACY_COPY).toMatch(/rough/)
    expect(ESTIMATE_ACCURACY_COPY).toMatch(/20-50%/)
    expect(AI_SENT_DATA_COPY).toMatch(/never sent/)
    expect(AI_KEY_STORAGE_COPY).toMatch(/not included in backups/)
  })

  it('no paid preset ships (a paid host could not pass the CSP allowlist anyway); the default list is all free', () => {
    expect(PAID_PRESETS).toEqual([])
    expect(defaultProviderConfigs().some((c) => c.paid)).toBe(false)
    expect(presetFor('gemini')?.config.id).toBe('gemini')
    expect(presetFor('openai-paid')).toBeUndefined()
  })

  it('every preset with a URL points at an origin the CSP allows, so it can actually be reached', () => {
    for (const preset of PROVIDER_PRESETS) {
      if (!preset.config.baseUrl) continue
      expect(AI_ORIGINS as readonly string[]).toContain(new URL(preset.config.baseUrl).origin)
    }
  })

  it('custom preset starts disabled with no URL (nothing is contacted until the user adds one)', () => {
    expect(CUSTOM_PRESET.config).toMatchObject({ enabled: false, baseUrl: '', model: '' })
  })

  it('isFreeModelId', () => {
    expect(isFreeModelId('qwen/qwen3-vl:free')).toBe(true)
    expect(isFreeModelId('openrouter/free')).toBe(true)
    expect(isFreeModelId('qwen/qwen3-vl')).toBe(false)
    expect(isFreeModelId('x:free-ish')).toBe(false)
  })
})
