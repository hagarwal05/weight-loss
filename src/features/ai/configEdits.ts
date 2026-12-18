/**
 * Pure edits of the stored AI config for the settings card: reorder, switch on/off, per-provider
 * model overrides, custom endpoint fields. No React, no db. The config never holds a key.
 */
import { isFreeModelId, type AiConfig } from '@/ai'

export type OverrideKey = 'model' | 'visionModel' | 'textModel' | 'fallbackModel' | 'betterModel'
export type CustomKey = 'baseUrl' | 'model' | 'label'

export const MODEL_NAME_MAX = 120
const MODEL_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/@-]*$/

/** Mirrors the config schema's model rule, so a bad name is caught before it can reset an override. */
export function validateModelName(text: string): string | null {
  const name = text.trim()
  if (name.length > MODEL_NAME_MAX) return `That name is too long (the limit is ${MODEL_NAME_MAX} characters).`
  if (!MODEL_NAME_PATTERN.test(name)) return 'Model names use letters, digits and . _ : / @ - only, and start with a letter or digit.'
  return null
}

/** OpenRouter only: the app never spends money, so a model must be a ":free" one. */
export function validateFreeModelName(text: string): string | null {
  const base = validateModelName(text)
  if (base) return base
  return isFreeModelId(text) ? null : 'OpenRouter models must end in ":free" (or be "openrouter/free"), so nothing can cost money.'
}

export function moveProvider(config: AiConfig, id: string, direction: 'up' | 'down'): AiConfig {
  const order = [...config.order]
  const from = order.indexOf(id)
  const to = direction === 'up' ? from - 1 : from + 1
  if (from < 0 || to < 0 || to >= order.length) return config
  const [moved] = order.splice(from, 1)
  order.splice(to, 0, moved!)
  return { ...config, order }
}

export function setProviderEnabled(config: AiConfig, id: string, enabled: boolean): AiConfig {
  return { ...config, providers: { ...config.providers, [id]: { ...config.providers[id], enabled } } }
}

/** Set one override; `undefined` removes it, which restores the preset default. */
export function setOverride(config: AiConfig, id: string, key: OverrideKey, value: string | undefined): AiConfig {
  const next = { ...config.providers[id] }
  if (value === undefined) delete next[key]
  else next[key] = value
  return { ...config, providers: { ...config.providers, [id]: next } }
}

export function setCustomField(config: AiConfig, key: CustomKey, value: string): AiConfig {
  return { ...config, custom: { ...config.custom, [key]: value } }
}

export function setCustomFree(config: AiConfig, freeConfirmed: boolean): AiConfig {
  return { ...config, custom: { ...config.custom, freeConfirmed } }
}

/** The host to name in messages ("api.groq.com"); empty when the URL isn't set or parseable. */
export function hostOf(baseUrl: string): string {
  try {
    return new URL(baseUrl).hostname
  } catch {
    return ''
  }
}
