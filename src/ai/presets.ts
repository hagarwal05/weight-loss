/**
 * Provider presets in DECISIONS D7 order: (1) Gemini, (2) Groq, (3) OpenRouter free, (4) Custom.
 * Limits are ADVISORY text "as observed" (REPORT §5.1, §17.2): Google publishes no free-tier
 * numbers any more, so nothing here is enforced or relied on by code. Every preset is free; paid
 * presets are listed only as clearly-labelled extras and can never join an automatic chain (D6).
 */
import type { AiProviderConfig } from './provider'

export interface AiProviderPreset {
  config: AiProviderConfig
  /** One line: where to get a key. */
  keyHint: string
  signupUrl: string
  /** Advisory free-tier limits, labelled "as observed". Empty when unknown. */
  limits: string
  /** Shown at key entry, before the user pastes anything. */
  privacy: string
  /** Extra caveat, e.g. experimental CORS. */
  notes?: string
  /** Link to the provider's own usage dashboard, where real quota numbers live. */
  usageUrl?: string
}

export const GEMINI_PRESET: AiProviderPreset = {
  config: {
    id: 'gemini',
    kind: 'gemini',
    label: 'Google Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com',
    model: 'gemini-3.5-flash-lite',
    fallbackModel: 'gemma-4-26b-a4b-it',
    betterModel: 'gemini-3.8-flash',
    apiVariant: 'interactions',
    enabled: true,
    paid: false,
  },
  keyHint: 'Sign in at aistudio.google.com, accept the terms, and copy the key it creates for you. No card needed.',
  signupUrl: 'https://aistudio.google.com/apikey',
  limits:
    'As observed (Google publishes no free-tier numbers): about 15 requests/min and 500/day on gemini-3.5-flash-lite, about 20/day on gemini-3.8-flash. Your real limits are shown in AI Studio.',
  privacy:
    'On the free tier Google may use what you send (meal photos and text) to improve its products, and human reviewers may read it. Do not send anything sensitive. If you live in the EEA, UK or Switzerland, Google requires paid services for API clients: use Groq instead.',
  usageUrl: 'https://aistudio.google.com/rate-limit',
}

export const GROQ_PRESET: AiProviderPreset = {
  config: {
    id: 'groq',
    kind: 'openai-compatible',
    label: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    model: 'openai/gpt-oss-120b',
    visionModel: 'qwen/qwen3.8-27b',
    textModel: 'openai/gpt-oss-120b',
    enabled: true,
    paid: false,
  },
  keyHint: 'Create a free key at console.groq.com/keys. No card needed.',
  signupUrl: 'https://console.groq.com/keys',
  limits:
    'As observed on the free plan: 10 requests/min, 100/day and about 8K tokens/min per organisation. A photo uses roughly 3K tokens, so about 2 photos a minute.',
  privacy:
    "Groq doesn't store prompts by default (abuse logs are kept up to 30 days) and its terms say it may not use your inputs or outputs for training. The better choice if you are in the EEA, UK or Switzerland.",
  usageUrl: 'https://console.groq.com/settings/limits',
  notes: 'The free vision model is in preview and may be replaced; change the model name in Settings if it stops working.',
}

export const OPENROUTER_PRESET: AiProviderPreset = {
  config: {
    id: 'openrouter',
    kind: 'openai-compatible',
    label: 'OpenRouter (free models)',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'openrouter/free',
    enabled: false,
    paid: false,
    experimental: true,
    freeModelsOnly: true,
  },
  keyHint: 'Create a key at openrouter.ai/keys. Use only models whose name ends in ":free"; no card needed.',
  signupUrl: 'https://openrouter.ai/keys',
  limits: 'As observed: 20 requests/min and 50/day on free models until you have bought credits (so stay on free; the app never spends money).',
  privacy: 'Free models are served by third parties that may log or train on your prompts. In your OpenRouter privacy settings, turn off routing to providers that train on data.',
  usageUrl: 'https://openrouter.ai/settings/credits',
  notes: 'Experimental: browser access (CORS) has not been confirmed. Use "Test connection" before relying on it.',
}

export const CUSTOM_PRESET: AiProviderPreset = {
  config: {
    id: 'custom',
    kind: 'openai-compatible',
    label: 'Custom (OpenAI-compatible)',
    baseUrl: '',
    model: '',
    enabled: false,
    paid: false,
    experimental: true,
  },
  keyHint: 'For Qwen/DashScope or another OpenAI-compatible service: paste its base URL (must end in /v1 or similar), a model name and your key.',
  signupUrl: 'https://www.alibabacloud.com/help/en/model-studio/',
  limits: 'Depends on the service. Check its dashboard; this app only knows what the service reports.',
  privacy: "What you send goes to whichever service you configure and is covered by that service's terms. Photos of meals only; nothing else is sent.",
  notes:
    "Only hosts on the built-in allowlist can be used (the app is locked down to known AI hosts); Qwen/DashScope's international and China hosts are included. DashScope offers no free quota, so this provider is treated as paid, and is never used automatically, until you confirm your endpoint is free.",
}

/** Default order = priority order (DECISIONS D7). */
export const PROVIDER_PRESETS: readonly AiProviderPreset[] = [GEMINI_PRESET, GROQ_PRESET, OPENROUTER_PRESET, CUSTOM_PRESET]

/**
 * No paid preset ships. The strict CSP only lets the page reach hosts in AI_ORIGINS, none of which
 * is a paid-only service, so a listed paid provider could never work. The type and the D6 rule stay:
 * a paid provider (`paid: true`) is flagged, labelled "PAID" and filtered out of every automatic
 * chain by buildChain()/runWithFallback(), whatever is added here later.
 */
export const PAID_PRESETS: readonly AiProviderPreset[] = []

export function presetFor(id: string): AiProviderPreset | undefined {
  return [...PROVIDER_PRESETS, ...PAID_PRESETS].find((preset) => preset.config.id === id)
}

export function defaultProviderConfigs(): AiProviderConfig[] {
  return PROVIDER_PRESETS.map((preset) => ({ ...preset.config }))
}

export const ESTIMATE_ACCURACY_COPY = 'Calorie estimates from photos and text are rough (often off by 20-50%). Treat them as a guide and adjust the grams.'

/** Short, per-provider disclosures keyed by provider id, for the key-entry screen. */
export const AI_DISCLOSURES: Readonly<Record<string, string>> = Object.freeze({
  gemini: GEMINI_PRESET.privacy,
  groq: GROQ_PRESET.privacy,
  openrouter: OPENROUTER_PRESET.privacy,
  custom: CUSTOM_PRESET.privacy,
})

export const AI_SENT_DATA_COPY =
  'Only the meal photo (resized, with location and camera data removed) or the text you type, plus your optional one-line hint, is sent to the provider. Your weight, name, goals and avatar are never sent.'

export const AI_KEY_STORAGE_COPY =
  'Your key is encrypted on this device and used only to call the provider you chose. It is not included in backups and is never sent anywhere else.'
