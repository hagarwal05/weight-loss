/**
 * Provider-independent estimator core. A ProviderBackend only knows how to send one prompt to one
 * API and return the model's text; everything else lives here so Gemini and OpenAI-compatible
 * providers behave identically: key lookup at call time (never held), model choice, the optional
 * same-provider free-model fallback, parsing/repair, and draft construction (client-side maths).
 */
import { sniffImageFile } from '@/lib/imageSniff'
import { blobToBase64 } from '@/media/base64'
import { mergeMissedItems, toDraft, type MealDraft } from './draft'
import { AiError, isAiError, withContext, type QuotaInfo } from './errors'
import {
  buildMissedItemsPrompt,
  buildPhotoPrompt,
  buildRefinePrompt,
  buildTextPrompt,
  type PromptBundle,
} from './prompts'
import {
  isFreeModelId,
  modelFor,
  type AiProviderConfig,
  type ConnectionResult,
  type EstimateResult,
  type KeyGetter,
  type MealEstimator,
} from './provider'
import { parseEstimate } from './schema'

export interface BackendCall {
  model: string
  key: string
  prompt: PromptBundle
  /** Base64 JPEG (no data: prefix) for photo calls. */
  imageBase64?: string
  signal?: AbortSignal
}

export interface BackendReply {
  text: string
  quota?: QuotaInfo
}

export interface ProviderBackend {
  /** Throws AiError for every failure. */
  call(request: BackendCall): Promise<BackendReply>
  /** Cheap credential check. Throws AiError. */
  test(request: { key: string; model: string; signal?: AbortSignal }): Promise<{ quota?: QuotaInfo; message: string }>
}

export interface EstimatorDeps {
  getKey: KeyGetter
  now?: () => number
}

/** Largest resized photo we'll base64 into a request body (resizeForAi output is ~150-300 KB). */
export const MAX_AI_IMAGE_BYTES = 12 * 1024 * 1024
const MAX_MODEL_ID_LENGTH = 120
const MODEL_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/@-]*$/

export function assertModelId(model: string, config: AiProviderConfig): void {
  const id = model.trim()
  if (!id || id.length > MAX_MODEL_ID_LENGTH || !MODEL_ID_PATTERN.test(id)) {
    throw new AiError('request', `"${id.slice(0, 40)}" isn't a valid model name. Check the model in Settings.`, {
      code: 'bad-model',
      providerId: config.id,
    })
  }
  if (config.freeModelsOnly && !isFreeModelId(id)) {
    throw new AiError('request', `Only free models are allowed for ${config.label}: the model name must end in ":free".`, {
      code: 'paid-model-refused',
      providerId: config.id,
      model: id,
    })
  }
}

async function loadKey(config: AiProviderConfig, getKey: KeyGetter): Promise<string> {
  let key: string | null
  try {
    key = await getKey()
  } catch {
    throw new AiError('no-key', `The saved ${config.label} key can't be read on this device. Paste it again in Settings.`, {
      code: 'key-unreadable',
      providerId: config.id,
    })
  }
  if (!key) {
    throw new AiError('no-key', `Add your ${config.label} key in Settings to use AI estimates.`, { providerId: config.id })
  }
  return key
}

async function photoBase64(image: Blob, config: AiProviderConfig): Promise<string> {
  if (image.size === 0 || image.size > MAX_AI_IMAGE_BYTES) {
    throw new AiError('request', 'That photo is too large to send. Use the resized photo from the camera step.', {
      code: 'image-too-large',
      providerId: config.id,
    })
  }
  if ((await sniffImageFile(image)) !== 'jpeg') {
    throw new AiError('request', 'The photo must be a resized JPEG before it is sent for estimation.', {
      code: 'image-not-jpeg',
      providerId: config.id,
    })
  }
  return blobToBase64(image)
}

export function buildEstimator(config: AiProviderConfig, backend: ProviderBackend, deps: EstimatorDeps): MealEstimator {
  const now = deps.now ?? (() => Date.now())

  async function execute(options: {
    prompt: PromptBundle
    vision: boolean
    image?: Blob
    modelOverride?: string
    /** Allow the configured same-provider free fallback model when the primary is rate-limited. */
    allowFallbackModel: boolean
    allowEmpty?: boolean
    signal: AbortSignal | undefined
    finish?: (draft: MealDraft) => { draft: MealDraft; addedIds?: string[] }
  }): Promise<EstimateResult> {
    const key = await loadKey(config, deps.getKey)
    const primary = (options.modelOverride ?? modelFor(config, options.vision ? 'vision' : 'text')).trim()
    assertModelId(primary, config)
    const imageBase64 = options.image ? await photoBase64(options.image, config) : undefined
    const started = now()

    const attempt = async (model: string): Promise<BackendReply> => {
      const call: BackendCall = { model, key, prompt: options.prompt }
      if (imageBase64 !== undefined) call.imageBase64 = imageBase64
      if (options.signal) call.signal = options.signal
      return backend.call(call)
    }

    let model = primary
    let usedFallbackModel = false
    let reply: BackendReply
    try {
      reply = await attempt(primary)
    } catch (error) {
      const fallback = config.fallbackModel?.trim()
      if (
        isAiError(error) &&
        error.kind === 'rate-limit' &&
        options.allowFallbackModel &&
        fallback &&
        fallback !== primary
      ) {
        // Separate free quota bucket on the same key (REPORT §17.2 rec 2): fail over instead of retrying.
        assertModelId(fallback, config)
        model = fallback
        usedFallbackModel = true
        try {
          reply = await attempt(fallback)
        } catch (second) {
          throw isAiError(second) ? withContext(second, { providerId: config.id, model }) : second
        }
      } else {
        throw isAiError(error) ? withContext(error, { providerId: config.id, model: primary }) : error
      }
    }

    const parsed = parseEstimate(reply.text, { allowEmpty: options.allowEmpty ?? false })
    if (!parsed.ok) throw withContext(parsed.error, { providerId: config.id, model })
    const base = toDraft(parsed.estimate, { provider: config.id, model }, parsed.repairs)
    const finished = options.finish ? options.finish(base) : { draft: base }
    const result: EstimateResult = {
      draft: finished.draft,
      providerId: config.id,
      model,
      usedFallbackModel,
      elapsedMs: Math.max(0, now() - started),
    }
    if (reply.quota) result.quota = reply.quota
    if (finished.addedIds) result.addedIds = finished.addedIds
    return result
  }

  const estimator: MealEstimator = {
    config,

    estimateFromPhoto(input, signal) {
      return execute({
        prompt: buildPhotoPrompt(input.hint === undefined ? {} : { hint: input.hint }),
        vision: true,
        image: input.image,
        allowFallbackModel: true,
        signal,
      })
    },

    estimateFromText(input, signal) {
      return execute({ prompt: buildTextPrompt(input), vision: false, allowFallbackModel: true, signal })
    },

    refine(input, signal) {
      return execute({ prompt: buildRefinePrompt(input), vision: false, allowFallbackModel: true, signal })
    },

    findMissed(input, signal) {
      return execute({
        prompt: buildMissedItemsPrompt(input.hint === undefined ? { previous: input.previous } : { previous: input.previous, hint: input.hint }),
        vision: true,
        image: input.image,
        allowFallbackModel: true,
        allowEmpty: true,
        signal,
        finish: (additions) => mergeMissedItems(input.previous, additions),
      })
    },

    async testConnection(signal) {
      const model = modelFor(config, 'text')
      const fail = (error: AiError): ConnectionResult => ({
        ok: false,
        providerId: config.id,
        kind: error.kind,
        message: error.message,
        ...(error.status !== undefined ? { httpStatus: error.status } : {}),
        error,
      })
      const started = now()
      try {
        const key = await loadKey(config, deps.getKey)
        assertModelId(model, config)
        const request: { key: string; model: string; signal?: AbortSignal } = { key, model }
        if (signal) request.signal = signal
        const outcome = await backend.test(request)
        const result: ConnectionResult = {
          ok: true,
          providerId: config.id,
          model,
          latencyMs: Math.max(0, now() - started),
          message: outcome.message,
        }
        if (outcome.quota) result.quota = outcome.quota
        return result
      } catch (error) {
        if (isAiError(error)) return fail(withContext(error, { providerId: config.id, model }))
        return fail(new AiError('network', 'The connection test failed unexpectedly.', { providerId: config.id }))
      }
    },
  }

  const better = config.betterModel?.trim()
  if (better) {
    // Explicit user action only ("re-analyze with better model"); fallback.ts never calls it.
    estimator.reanalyze = (input, signal) =>
      execute({
        prompt: buildPhotoPrompt(input.hint === undefined ? {} : { hint: input.hint }),
        vision: true,
        image: input.image,
        modelOverride: better,
        allowFallbackModel: false,
        signal,
      })
  }
  return estimator
}
