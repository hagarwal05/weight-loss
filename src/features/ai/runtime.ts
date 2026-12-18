/**
 * UI-side wiring for the AI layer: one lazily created key vault, a SettingsAccess over the settings
 * table, live hooks for the config and for which providers have a key, and estimate()/testProvider()
 * that run the free-only fallback chain. Keys never leave the vault: the config row holds none, and
 * estimators fetch the key per call.
 */
import { useEffect, useState } from 'react'
import { z } from 'zod'
import {
  AI_CONFIG_KEY,
  AiError,
  KeyVaultError,
  PROVIDER_PRESETS,
  buildChain,
  createEstimator,
  createKeyVault,
  defaultAiConfig,
  isAiError,
  isAutoEligible,
  loadAiConfig,
  presetFor,
  resolveProviders,
  runWithFallback,
  sanitizeAiConfig,
  saveAiConfig,
  type AiConfig,
  type AiProviderConfig,
  type ChainEntry,
  type ConnectionResult,
  type EstimateResult,
  type FallbackOptions,
  type KeyGetter,
  type KeyVault,
  type MealDraft,
  type MealEstimator,
  type MissedItemsInput,
  type PhotoInput,
  type QuotaInfo,
  type RefineInput,
  type SettingsAccess,
  type SkippedProvider,
  type TextInput,
} from '@/ai'
import { DbError, getSetting, secretsStore, setSetting, useLiveState } from '@/db'
import { createStore, useStore } from '@/lib/createStore'

// ---------- vault + settings ----------

export interface RuntimeOverrides {
  vault?: KeyVault
  /** Test seam: build estimators without the network. Production uses the real adapters. */
  createEstimator?: (config: AiProviderConfig, getKey: KeyGetter) => MealEstimator
  /** Test seam: instant backoff instead of real waits. */
  fallback?: FallbackOptions
}

let overrides: RuntimeOverrides = {}
let defaultVault: KeyVault | undefined

export function getVault(): KeyVault {
  if (overrides.vault) return overrides.vault
  defaultVault ??= createKeyVault(secretsStore)
  return defaultVault
}

/** Tests only. Pass nothing to restore the real vault and adapters. */
export function setRuntimeOverrides(next: RuntimeOverrides = {}): void {
  overrides = next
  bumpKeys()
}

/** The settings table seen through the small interface src/ai/config.ts expects. */
export const settingsAccess: SettingsAccess = {
  get: (key) => getSetting(key, z.unknown()),
  set: (key, value) => setSetting(key, value),
}

const makeEstimator = (config: AiProviderConfig, getKey: KeyGetter): MealEstimator =>
  (overrides.createEstimator ?? ((c, g) => createEstimator(c, g)))(config, getKey)

// ---------- config ----------

const FALLBACK_CONFIG: AiConfig = defaultAiConfig()

/** Always a valid config (defaults until the row loads, a salvaged one if it is damaged), plus whether it has loaded. */
export function useAiConfigState(): { config: AiConfig; loading: boolean } {
  const { data, loading } = useLiveState(async () => sanitizeAiConfig(await getSetting(AI_CONFIG_KEY, z.unknown())), [], FALLBACK_CONFIG)
  return { config: data, loading }
}

export const useAiConfig = (): AiConfig => useAiConfigState().config

/**
 * Read-modify-write the stored config, one write at a time, so two quick edits (a switch then a
 * model name) can't overwrite each other, and "Test connection" can wait for pending writes.
 * saveAiConfig validates; its message (a bad custom URL) is safe to show.
 */
let writeQueue: Promise<unknown> = Promise.resolve()

export function updateAiConfig(change: (config: AiConfig) => AiConfig): Promise<AiConfig> {
  const next = writeQueue.then(async () => saveAiConfig(settingsAccess, change(await loadAiConfig(settingsAccess))))
  writeQueue = next.catch(() => undefined)
  return next
}

/** Resolves once every config write queued so far has landed. */
export const flushConfigWrites = (): Promise<unknown> => writeQueue

// ---------- which providers have a key ----------

const keysStore = createStore({ version: 0 })
const bumpKeys = () => keysStore.set({ version: keysStore.get().version + 1 })

export interface KeyStatus {
  loading: boolean
  has: Record<string, boolean>
  /** "••••AB12" per provider with a readable key. Only the last 4 characters ever reach the UI. */
  masks: Record<string, string>
  /** A key is stored but can't be decrypted any more (the user must paste it again). */
  unreadable: Record<string, boolean>
  extractable: boolean
}

const NO_KEYS: KeyStatus = { loading: true, has: {}, masks: {}, unreadable: {}, extractable: false }

export async function readKeyStatus(vault: KeyVault = getVault()): Promise<KeyStatus> {
  const status: KeyStatus = { loading: false, has: {}, masks: {}, unreadable: {}, extractable: false }
  for (const preset of PROVIDER_PRESETS) {
    const id = preset.config.id
    try {
      status.has[id] = await vault.hasKey(id)
      if (!status.has[id]) continue
      const key = await vault.getKey(id)
      if (key) status.masks[id] = vault.mask(key)
      else status.has[id] = false
    } catch (error) {
      status.has[id] = false
      // A key that can't be decrypted is as good as none: the card asks for it again.
      if (error instanceof KeyVaultError && error.kind === 'decrypt-failed') status.unreadable[id] = true
    }
  }
  try {
    status.extractable = await vault.usesExtractableFallback()
  } catch {
    status.extractable = false
  }
  return status
}

/** Live: re-reads after a key is saved or removed through the functions below. */
export function useKeyStatus(): KeyStatus {
  const { version } = useStore(keysStore)
  const [status, setStatus] = useState<KeyStatus>(NO_KEYS)
  useEffect(() => {
    let cancelled = false
    void readKeyStatus().then((next) => {
      if (!cancelled) setStatus(next)
    })
    return () => {
      cancelled = true
    }
  }, [version])
  return status
}

export type SaveKeyResult = { ok: true; masked: string } | { ok: false; message: string }

/** Validates, encrypts and stores. The message never contains the key. */
export async function saveProviderKey(providerId: string, rawKey: string): Promise<SaveKeyResult> {
  const vault = getVault()
  try {
    await vault.setKey(providerId, rawKey)
    if (!overrides.vault) await ensureReadableAfterRestart(providerId, rawKey)
    bumpKeys()
    return { ok: true, masked: vault.mask(rawKey.trim()) }
  } catch (error) {
    if (error instanceof KeyVaultError) return { ok: false, message: error.message }
    if (error instanceof DbError) return { ok: false, message: error.message }
    return { ok: false, message: "Couldn't save the key. Please try again." }
  }
}

/**
 * The vault remembers its wrapping key for the life of the page. If the stored wrap row was erased
 * meanwhile ("Delete all my data" without a reload), a key saved with the remembered one can't be
 * read after the next launch. Prove that a cold vault can read it; if not, start a fresh vault
 * (which adopts the wrap row the cold read just created) and save again.
 */
async function ensureReadableAfterRestart(providerId: string, rawKey: string): Promise<void> {
  const cold = createKeyVault(secretsStore)
  if ((await cold.getKey(providerId).catch(() => null)) !== null) return
  defaultVault = undefined
  await getVault().setKey(providerId, rawKey)
}

export async function removeProviderKey(providerId: string): Promise<void> {
  await getVault().removeKey(providerId)
  bumpKeys()
}

export async function removeAllKeys(): Promise<void> {
  await getVault().wipe()
  bumpKeys()
}

export interface Readiness {
  loading: boolean
  /** Enabled, free and holding a key: exactly what an automatic request may use, in order. */
  providers: AiProviderConfig[]
  /** Some provider has a saved key (it may be switched off or waiting on a custom-endpoint confirmation). */
  anyKey: boolean
  /** Labels of providers that hold a key but are not used automatically right now. */
  idleWithKey: string[]
  /** Label of the custom endpoint, for sentences about it. */
  customLabel: string
}

export function computeReadiness(config: AiConfig, keys: KeyStatus): Readiness {
  const resolved = resolveProviders(config)
  const keyed = resolved.filter((provider) => keys.has[provider.id])
  return {
    loading: keys.loading,
    providers: keyed.filter(isAutoEligible),
    anyKey: keyed.length > 0,
    idleWithKey: keyed.filter((provider) => !isAutoEligible(provider)).map((provider) => provider.label),
    customLabel: resolved.find((provider) => provider.id === 'custom')?.label ?? 'Custom',
  }
}

export function useReadiness(): Readiness {
  const { config, loading } = useAiConfigState()
  const keys = useKeyStatus()
  const readiness = computeReadiness(config, keys)
  return loading ? { ...readiness, loading: true } : readiness
}

// ---------- estimating ----------

export interface EstimateInputs {
  photo: PhotoInput
  text: TextInput
  refine: RefineInput
  missed: MissedItemsInput
  /** Same photo on the stronger model. Explicit tap only; never part of the fallback chain. */
  reanalyze: PhotoInput
}
export type EstimateKind = keyof EstimateInputs

export interface EstimateOptions {
  /** Try this provider first (a follow-up goes back to whoever produced the draft). */
  prefer?: string
  /** Retry/backoff overrides (tests inject instant sleeps). */
  fallback?: FallbackOptions
}

export interface EstimateOutcome {
  draft: MealDraft
  provider: string
  providerLabel: string
  model: string
  /** Providers that were limited or down before this one answered. */
  skipped: SkippedProvider[]
  usedFallbackModel: boolean
  /** Ids the "what did I miss?" pass added. */
  addedIds: string[]
  /** The answering provider offers a stronger free model behind a button. */
  canReanalyze: boolean
  quota?: QuotaInfo
  elapsedMs: number
}

/** An AiError that also remembers which providers were tried, for "Also tried Groq" in the error panel. */
export class EstimateError extends AiError {
  readonly tried: string[]

  constructor(source: AiError, tried: string[]) {
    super(source.kind, source.message, {
      ...(source.status !== undefined ? { status: source.status } : {}),
      ...(source.retryAfterMs !== undefined ? { retryAfterMs: source.retryAfterMs } : {}),
      ...(source.quota ? { quota: source.quota } : {}),
      ...(source.code ? { code: source.code } : {}),
      ...(source.providerId ? { providerId: source.providerId } : {}),
      ...(source.model ? { model: source.model } : {}),
      ...(source.verifyUrl ? { verifyUrl: source.verifyUrl } : {}),
    })
    this.tried = tried
  }
}

export const triedLabels = (error: AiError): string[] => (error instanceof EstimateError ? error.tried : [])

/** Anything thrown while estimating becomes a typed AiError with a message that is safe to show. */
export function toAiError(error: unknown): AiError {
  if (isAiError(error)) return error
  if (error instanceof Error && error.name === 'AbortError') return new AiError('aborted', 'Cancelled.')
  if (error instanceof KeyVaultError) return new AiError('no-key', error.message, { code: 'key-unreadable' })
  if (error instanceof DbError) return new AiError('request', error.message, { code: 'storage' })
  return new AiError('request', 'Something unexpected went wrong. Please try again.', { code: 'unexpected' })
}

function outcomeFrom(result: EstimateResult, label: string, skipped: SkippedProvider[], canReanalyze: boolean): EstimateOutcome {
  const outcome: EstimateOutcome = {
    draft: result.draft,
    provider: result.providerId,
    providerLabel: label,
    model: result.model,
    skipped,
    usedFallbackModel: result.usedFallbackModel,
    addedIds: result.addedIds ?? [],
    canReanalyze,
    elapsedMs: result.elapsedMs,
  }
  if (result.quota) outcome.quota = result.quota
  return outcome
}

/**
 * "Has a key" the way the sheets' readiness check means it: the key exists AND can be decrypted. A
 * record that no longer decrypts would otherwise stop the whole chain (it throws 'no-key', which is
 * not a move-on error), so a working provider after it would never be tried.
 */
function readableKeys(vault: KeyVault): { hasKey(id: string): Promise<boolean>; getKey(id: string): Promise<string | null> } {
  return {
    hasKey: async (id) => {
      try {
        return (await vault.getKey(id)) !== null
      } catch {
        return false
      }
    },
    getKey: (id) => vault.getKey(id),
  }
}

/** The enabled, free, keyed providers in the user's order (D6: paid ones never make it in). */
export async function liveChain(prefer?: string): Promise<ChainEntry[]> {
  const config = await loadAiConfig(settingsAccess)
  const chain = await buildChain(resolveProviders(config), readableKeys(getVault()), { createEstimator: makeEstimator })
  if (!prefer) return chain
  return [...chain.filter((entry) => entry.config.id === prefer), ...chain.filter((entry) => entry.config.id !== prefer)]
}

/**
 * Run one estimate through the free-only chain (retry, then the next provider). Resolves with the
 * draft or throws a typed AiError; the caller shows it with describeAiError().
 */
export async function estimate<K extends EstimateKind>(
  kind: K,
  input: EstimateInputs[K],
  signal?: AbortSignal,
  options: EstimateOptions = {},
): Promise<EstimateOutcome> {
  const tried: string[] = []
  try {
    const chain = await liveChain(options.prefer)
    const labelOf = (id: string) => chain.find((entry) => entry.config.id === id)?.config.label ?? presetFor(id)?.config.label ?? id

    if (kind === 'reanalyze') {
      const entry = chain.find((candidate) => typeof candidate.estimator.reanalyze === 'function')
      if (!entry?.estimator.reanalyze) {
        throw new AiError('request', 'No stronger free model is set up for this provider.', { code: 'no-reanalyze' })
      }
      const result = await entry.estimator.reanalyze(input as PhotoInput, signal)
      return outcomeFrom(result, labelOf(result.providerId), [], true)
    }

    let canReanalyze = false
    const fallback: FallbackOptions = {
      ...overrides.fallback,
      ...options.fallback,
      ...(signal ? { signal } : {}),
      onAttempt: (info) => {
        const label = labelOf(info.providerId)
        if (!tried.includes(label)) tried.push(label)
        options.fallback?.onAttempt?.(info)
      },
    }
    const run = await runWithFallback(
      chain,
      (estimator, sig) => {
        // A correction or "what did I miss?" on a photo draft keeps the stronger-model button; text-only drafts show none anyway.
        canReanalyze = kind !== 'text' && typeof estimator.reanalyze === 'function'
        switch (kind) {
          case 'photo':
            return estimator.estimateFromPhoto(input as PhotoInput, sig)
          case 'text':
            return estimator.estimateFromText(input as TextInput, sig)
          case 'refine':
            return estimator.refine(input as RefineInput, sig)
          default:
            return estimator.findMissed(input as MissedItemsInput, sig)
        }
      },
      fallback,
    )
    return outcomeFrom(run.value, labelOf(run.providerId), run.skipped, canReanalyze)
  } catch (error) {
    const typed = toAiError(error)
    throw tried.length > 1 && typed.kind !== 'aborted' ? new EstimateError(typed, tried) : typed
  }
}

/** Check one provider's saved key, model and browser access. Works even while the provider is switched off. */
export async function testProvider(providerId: string, signal?: AbortSignal): Promise<ConnectionResult> {
  await flushConfigWrites()
  const config = await loadAiConfig(settingsAccess)
  const resolved = resolveProviders(config).find((provider) => provider.id === providerId)
  if (!resolved) {
    const error = new AiError('request', 'That provider is not set up.', { providerId })
    return { ok: false, providerId, kind: error.kind, message: error.message, error }
  }
  // D6: a custom endpoint still counts as paid until the user confirms it is free, and "paid" never gets a request, not even a test.
  if (resolved.paid) {
    const error = new AiError('request', "Tick \"This endpoint is free\" first. Nothing is sent to a service that might charge you.", { providerId, code: 'paid-provider' })
    return { ok: false, providerId, kind: error.kind, message: error.message, error }
  }
  const estimator = makeEstimator(resolved, () => getVault().getKey(providerId))
  return estimator.testConnection(signal)
}

// ---------- navigation helpers ----------

/** "Take me to the AI card": set by a sheet, consumed by the card once it is on screen. */
const focusStore = createStore({ pending: false })
export const useAiCardFocusPending = (): boolean => useStore(focusStore).pending
export const consumeAiCardFocus = (): void => focusStore.set({ pending: false })

/** Close the open sheet and land on the AI card in You. Hash routing: no router instance needed. */
export function goToAiSettings(close: () => void): void {
  close()
  focusStore.set({ pending: true })
  if (window.location.hash !== '#/you') window.location.hash = '#/you'
}
