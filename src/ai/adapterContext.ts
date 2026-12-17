import { defaultFetch, type FetchLike, type TransportContext } from './http'
import type { AiProviderConfig } from './provider'

export interface AdapterOptions {
  fetchImpl?: FetchLike
  timeoutMs?: number
  now?: () => number
  isOnline?: () => boolean
}

export function createFetchContext(config: AiProviderConfig, secrets: readonly string[], options: AdapterOptions): TransportContext {
  const ctx: TransportContext = {
    providerId: config.id,
    label: config.label,
    secrets,
    fetchImpl: options.fetchImpl ?? defaultFetch,
  }
  if (config.experimental) ctx.corsUnverified = true
  if (options.timeoutMs !== undefined) ctx.timeoutMs = options.timeoutMs
  if (options.isOnline) ctx.isOnline = options.isOnline
  return ctx
}
