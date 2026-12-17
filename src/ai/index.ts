/** Public surface of the AI layer (M5 non-UI half). UI code imports from '@/ai'. */
export { AiError, isAiError } from './errors'
export type { AiErrorKind, AiErrorInit, QuotaBucket, QuotaInfo } from './errors'
export type {
  AiProviderConfig,
  ConnectionResult,
  EstimateResult,
  KeyGetter,
  MealEstimator,
  MissedItemsInput,
  PhotoInput,
  ProviderKind,
  RefineInput,
  TextInput,
} from './provider'
export { isFreeModelId, modelFor } from './provider'
export {
  ESTIMATE_JSON_SCHEMA,
  estimateWireSchema,
  parseEstimate,
  parsedEstimateSchema,
  repairEstimate,
} from './schema'
export type { ParsedEstimate, ParsedItem, ParseResult } from './schema'
export {
  applyEdits,
  computeTotals,
  draftToMealItems,
  mergeMissedItems,
  renameItem,
  scaleItemGrams,
  toDraft,
} from './draft'
export type { DraftEdits, DraftHidden, DraftItem, DraftTotals, MealDraft } from './draft'
export {
  buildMissedItemsPrompt,
  buildPhotoPrompt,
  buildRefinePrompt,
  buildTextPrompt,
  SYSTEM_PROMPT,
} from './prompts'
export { createEstimator } from './factory'
export { createGeminiEstimator } from './gemini'
export { createOpenAiCompatibleEstimator } from './openaiCompatible'
export { buildChain, isAutoEligible, runWithFallback } from './fallback'
export type { ChainEntry, FallbackOptions, FallbackOutcome, SkippedProvider } from './fallback'
export { createKeyVault, KeyVaultError, validateKeyInput } from './keyVault'
export type { KeyVault, KeyLockProvider } from './keyVault'
export {
  AI_DISCLOSURES,
  AI_KEY_STORAGE_COPY,
  AI_SENT_DATA_COPY,
  CUSTOM_PRESET,
  ESTIMATE_ACCURACY_COPY,
  GEMINI_PRESET,
  GROQ_PRESET,
  OPENROUTER_PRESET,
  PAID_PRESETS,
  PROVIDER_PRESETS,
  defaultProviderConfigs,
  presetFor,
} from './presets'
export type { AiProviderPreset } from './presets'
export {
  AI_CONFIG_KEY,
  aiConfigSchema,
  defaultAiConfig,
  loadAiConfig,
  resolveProviders,
  sanitizeAiConfig,
  saveAiConfig,
  validateCustomBaseUrl,
} from './config'
export type { AiConfig, SettingsAccess } from './config'
