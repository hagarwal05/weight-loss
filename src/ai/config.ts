/**
 * AI settings: which providers, in what order, with which models. Stored through a tiny
 * SettingsAccess so this module doesn't depend on src/db (the UI glue binds it to the settings
 * table). NEVER put keys here: settings rows are included in backups; keys live in keyVault.
 */
import { z } from 'zod'
import { AI_ORIGINS, isAllowedAiOrigin } from '@/lib/aiOrigins'
import { PROVIDER_PRESETS, defaultProviderConfigs } from './presets'
import type { AiProviderConfig } from './provider'

export const AI_CONFIG_KEY = 'ai.config'

export interface SettingsAccess {
  get(key: string): Promise<unknown>
  set(key: string, value: unknown): Promise<void>
}

const modelString = z
  .string()
  .trim()
  .max(120)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:/@-]*$/, 'Model names use letters, digits and . _ : / @ - only')

const optionalModel = z.union([modelString, z.literal('')]).optional()

const providerOverrideSchema = z.object({
  enabled: z.boolean().optional(),
  model: optionalModel,
  visionModel: optionalModel,
  textModel: optionalModel,
  fallbackModel: optionalModel,
  betterModel: optionalModel,
})

export type ProviderOverride = z.infer<typeof providerOverrideSchema>

export const aiConfigSchema = z.object({
  version: z.literal(1),
  /** Provider ids, in priority order. Unknown ids are dropped, missing known ids appended on load. */
  order: z.array(z.string()).max(12),
  /** Provider used for a manual (non-fallback) request and shown first in the UI. */
  selected: z.string(),
  providers: z.record(z.string(), providerOverrideSchema),
  custom: z.object({
    baseUrl: z.string().max(300),
    model: z.union([modelString, z.literal('')]),
    label: z.string().trim().max(40),
    /** The user says this endpoint is free. Until then it is treated as paid, so never in an automatic chain (D6). */
    freeConfirmed: z.boolean(),
  }),
})

export type AiConfig = z.infer<typeof aiConfigSchema>

export function defaultAiConfig(): AiConfig {
  const providers: Record<string, ProviderOverride> = {}
  for (const preset of PROVIDER_PRESETS) providers[preset.config.id] = { enabled: preset.config.enabled }
  return {
    version: 1,
    order: PROVIDER_PRESETS.map((preset) => preset.config.id),
    selected: PROVIDER_PRESETS[0]!.config.id,
    providers,
    custom: { baseUrl: '', model: '', label: 'Custom', freeConfirmed: false },
  }
}

// ---------- custom base URL ----------

export type UrlCheck = { ok: true; url: string; origin: string } | { ok: false; reason: string }

/**
 * A custom endpoint must be https, parseable, plain (no credentials, query or fragment: those are
 * where keys leak) and its ORIGIN must be on AI_ORIGINS, because the CSP in index.html only allows
 * those origins. Returns the normalised URL (no trailing slash, host lower-cased by the URL parser).
 */
export function validateCustomBaseUrl(input: string): UrlCheck {
  const text = typeof input === 'string' ? input.trim() : ''
  if (!text) return { ok: false, reason: 'Enter the endpoint URL.' }
  let parsed: URL
  try {
    parsed = new URL(text)
  } catch {
    return { ok: false, reason: "That isn't a valid web address. It should look like https://host/v1." }
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, reason: 'The address must start with https:// (http:// and other schemes are blocked).' }
  }
  if (parsed.username || parsed.password) {
    return { ok: false, reason: "Don't put a username, password or key in the address." }
  }
  if (parsed.search || parsed.hash) {
    return { ok: false, reason: "Don't add ?query or #fragment parts to the address, and never put your key in it." }
  }
  if (!isAllowedAiOrigin(parsed.origin)) {
    return {
      ok: false,
      reason: `${parsed.hostname} isn't on the allowlist of AI hosts this app is allowed to contact (${AI_ORIGINS.map((o) => o.replace('https://', '')).join(', ')}). A new host needs an app update.`,
    }
  }
  const path = parsed.pathname.replace(/\/+$/, '')
  return { ok: true, url: `${parsed.origin}${path}`, origin: parsed.origin }
}

// ---------- resolve / sanitise ----------

function clean(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  return trimmed ? trimmed : undefined
}

/**
 * Materialise the provider list from stored settings, in order: presets + overrides. Custom is
 * `paid: true` until the user confirms it is free, which keeps it out of automatic chains.
 * An invalid stored custom URL leaves it disabled with an empty URL.
 */
export function resolveProviders(config: AiConfig): AiProviderConfig[] {
  const defaults = new Map(defaultProviderConfigs().map((entry) => [entry.id, entry]))
  const ids = [...config.order.filter((id) => defaults.has(id)), ...[...defaults.keys()].filter((id) => !config.order.includes(id))]
  return [...new Set(ids)].map((id) => {
    const base = defaults.get(id)!
    const override = config.providers[id] ?? {}
    const next: AiProviderConfig = { ...base }
    if (override.enabled !== undefined) next.enabled = override.enabled
    const model = clean(override.model)
    if (model) next.model = model
    const vision = clean(override.visionModel)
    if (vision) next.visionModel = vision
    const text = clean(override.textModel)
    if (text) next.textModel = text
    if (override.fallbackModel !== undefined && base.kind === 'gemini') {
      const fallback = clean(override.fallbackModel)
      if (fallback) next.fallbackModel = fallback
      else delete next.fallbackModel
    }
    if (override.betterModel !== undefined && base.kind === 'gemini') {
      const better = clean(override.betterModel)
      if (better) next.betterModel = better
      else delete next.betterModel
    }
    if (id === 'custom') {
      const check = validateCustomBaseUrl(config.custom.baseUrl)
      next.label = clean(config.custom.label) ?? base.label
      next.paid = !config.custom.freeConfirmed
      if (check.ok) {
        next.baseUrl = check.url
        const customModel = clean(config.custom.model)
        if (customModel) next.model = customModel
      } else {
        next.baseUrl = ''
        next.enabled = false
      }
      if (!next.model) next.enabled = false
    }
    return next
  })
}

/** Defaults + whatever valid parts of the stored value survive. Never throws. */
export function sanitizeAiConfig(raw: unknown): AiConfig {
  const defaults = defaultAiConfig()
  const strict = aiConfigSchema.safeParse(raw)
  if (strict.success) return normalise(strict.data)
  if (typeof raw !== 'object' || raw === null) return defaults
  // Salvage field by field so one bad value doesn't reset everything.
  const record = raw as Record<string, unknown>
  const providers: Record<string, ProviderOverride> = { ...defaults.providers }
  if (typeof record.providers === 'object' && record.providers !== null) {
    for (const [id, value] of Object.entries(record.providers)) {
      const parsed = providerOverrideSchema.safeParse(value)
      if (parsed.success && PROVIDER_PRESETS.some((preset) => preset.config.id === id)) providers[id] = parsed.data
    }
  }
  const order = z.array(z.string()).safeParse(record.order)
  const selected = z.string().safeParse(record.selected)
  const custom = aiConfigSchema.shape.custom.safeParse(record.custom)
  return normalise({
    version: 1,
    order: order.success ? order.data : defaults.order,
    selected: selected.success ? selected.data : defaults.selected,
    providers,
    custom: custom.success ? custom.data : defaults.custom,
  })
}

function normalise(config: AiConfig): AiConfig {
  const known = PROVIDER_PRESETS.map((preset) => preset.config.id)
  const order = [...new Set([...config.order.filter((id) => known.includes(id)), ...known])]
  const selected = known.includes(config.selected) ? config.selected : known[0]!
  const providers: Record<string, ProviderOverride> = {}
  for (const id of known) providers[id] = config.providers[id] ?? {}
  return { ...config, order, selected, providers }
}

export async function loadAiConfig(settings: SettingsAccess): Promise<AiConfig> {
  try {
    return sanitizeAiConfig(await settings.get(AI_CONFIG_KEY))
  } catch {
    return defaultAiConfig()
  }
}

/** Validates before writing; throws a plain Error with a user-safe message for a bad custom URL. */
export async function saveAiConfig(settings: SettingsAccess, config: AiConfig): Promise<AiConfig> {
  const clean = sanitizeAiConfig(config)
  if (clean.custom.baseUrl.trim()) {
    const check = validateCustomBaseUrl(clean.custom.baseUrl)
    if (!check.ok) throw new Error(check.reason)
    clean.custom = { ...clean.custom, baseUrl: check.url }
  }
  await settings.set(AI_CONFIG_KEY, clean)
  return clean
}
