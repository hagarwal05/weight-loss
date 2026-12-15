/**
 * Persistent-storage helpers (REPORT §7.2, §17.4 #3 and D2).
 *
 * On iOS, Safari grants `navigator.storage.persist()` silently for Home Screen web apps and denies
 * it in a plain Safari tab, so the request is made on standalone launches only: first on the first
 * standalone launch (with a toast showing the result), then silently again on later standalone
 * launches for as long as `persisted()` is still false. persist() never shows a prompt on iOS or
 * Chrome, so re-asking is harmless, and it means a denial recorded earlier (e.g. from the
 * Diagnostics button in a browser tab) can't stop the installed app from ever asking.
 * The latest outcome is remembered and surfaced in the Diagnostics card.
 *
 * Only a tiny, non-personal flag is stored (localStorage). User data never lives here.
 */

export const PERSIST_RECORD_KEY = 'mirror:storage-persist:v1'

export interface PersistRecord {
  /** Result of the latest `persist()` call. */
  granted: boolean
  /** ISO timestamp of the request. */
  requestedAt: string
}

export type PersistOutcome =
  /** The StorageManager persistence API isn't available. */
  | { kind: 'unsupported' }
  /** Not running as an installed app: don't ask yet (a Safari tab would just be denied). */
  | { kind: 'skipped-not-standalone'; persisted: boolean | null }
  /** Asked on an earlier launch and storage is already persistent; nothing was requested. */
  | { kind: 'already-requested'; record: PersistRecord; persisted: boolean | null }
  /**
   * Asked just now. `previous` is the record from an earlier request, if any (null on the very
   * first request), so callers can toast only on the first request or when the result changes.
   */
  | { kind: 'requested'; record: PersistRecord; persisted: boolean | null; previous: PersistRecord | null }

/** Minimal key-value store so tests can inject one. */
export interface KeyValueStore {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export interface PersistDeps {
  storage?: Pick<StorageManager, 'persist' | 'persisted'> | undefined
  store?: KeyValueStore | undefined
  standalone: boolean
  now?: () => Date
}

function defaultStorageManager(): StorageManager | undefined {
  return typeof navigator !== 'undefined' ? navigator.storage : undefined
}

function defaultStore(): KeyValueStore | undefined {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : undefined
  } catch {
    return undefined // e.g. storage disabled
  }
}

export function readPersistRecord(store: KeyValueStore | undefined = defaultStore()): PersistRecord | null {
  if (!store) return null
  try {
    const raw = store.getItem(PERSIST_RECORD_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (
      parsed &&
      typeof parsed === 'object' &&
      typeof (parsed as PersistRecord).granted === 'boolean' &&
      typeof (parsed as PersistRecord).requestedAt === 'string'
    ) {
      return parsed as PersistRecord
    }
  } catch {
    // corrupt value: treat as never requested
  }
  return null
}

function writePersistRecord(store: KeyValueStore | undefined, record: PersistRecord): void {
  try {
    store?.setItem(PERSIST_RECORD_KEY, JSON.stringify(record))
  } catch {
    // quota/private mode: the request still happened; we just can't remember it
  }
}

/** Live `persisted()` value, or null if unavailable / it throws. */
export async function getPersisted(
  storage: Pick<StorageManager, 'persisted'> | undefined = defaultStorageManager(),
): Promise<boolean | null> {
  if (!storage || typeof storage.persisted !== 'function') return null
  try {
    return await storage.persisted()
  } catch {
    return null
  }
}

/**
 * On a standalone launch, call `navigator.storage.persist()` unless storage is already persistent,
 * and remember the result. Safe to call on every launch.
 */
export async function ensurePersistentStorage(deps: PersistDeps): Promise<PersistOutcome> {
  const storage = 'storage' in deps ? deps.storage : defaultStorageManager()
  const store = 'store' in deps ? deps.store : defaultStore()
  const now = deps.now ?? (() => new Date())

  if (!storage || typeof storage.persist !== 'function') return { kind: 'unsupported' }

  if (!deps.standalone) {
    return { kind: 'skipped-not-standalone', persisted: await getPersisted(storage) }
  }

  const existing = readPersistRecord(store)
  if (existing) {
    const persisted = await getPersisted(storage)
    if (persisted === true) return { kind: 'already-requested', record: existing, persisted }
  }

  return requestPersistentStorage({ storage, store, now })
}

/** Explicit request (Diagnostics button). Always calls `persist()` and records the result. */
export async function requestPersistentStorage(
  deps: Omit<PersistDeps, 'standalone'> = {},
): Promise<Extract<PersistOutcome, { kind: 'requested' | 'unsupported' }>> {
  const storage = 'storage' in deps ? deps.storage : defaultStorageManager()
  const store = 'store' in deps ? deps.store : defaultStore()
  const now = deps.now ?? (() => new Date())
  if (!storage || typeof storage.persist !== 'function') return { kind: 'unsupported' }

  const previous = readPersistRecord(store)
  let granted = false
  try {
    granted = await storage.persist()
  } catch {
    granted = false
  }
  const record: PersistRecord = { granted, requestedAt: now().toISOString() }
  writePersistRecord(store, record)
  return { kind: 'requested', record, persisted: await getPersisted(storage), previous }
}

export interface StorageEstimateInfo {
  usage: number | null
  quota: number | null
}

export async function getStorageEstimate(
  storage: Pick<StorageManager, 'estimate'> | undefined = defaultStorageManager(),
): Promise<StorageEstimateInfo | null> {
  if (!storage || typeof storage.estimate !== 'function') return null
  try {
    const { usage, quota } = await storage.estimate()
    return { usage: usage ?? null, quota: quota ?? null }
  } catch {
    return null
  }
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes)) return 'unknown'
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value.toFixed(value < 10 ? 1 : 0)} ${units[unit]}`
}
