import type { AdapterOptions } from './adapterContext'
import { createGeminiEstimator } from './gemini'
import { createOpenAiCompatibleEstimator } from './openaiCompatible'
import type { AiProviderConfig, KeyGetter, MealEstimator } from './provider'

/** Build the estimator for a provider config. The key is fetched per call through `getKey`. */
export function createEstimator(config: AiProviderConfig, getKey: KeyGetter, options: AdapterOptions = {}): MealEstimator {
  const withKey = { ...options, getKey }
  return config.kind === 'gemini' ? createGeminiEstimator(config, withKey) : createOpenAiCompatibleEstimator(config, withKey)
}
