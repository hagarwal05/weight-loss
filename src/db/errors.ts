/**
 * Typed storage failures so the UI can show a friendly message instead of a raw DOMException.
 * Only recognised failure modes are wrapped; anything else (e.g. our own validation errors)
 * propagates untouched. Messages never include row values (rows may sit next to secrets).
 */

export type DbErrorKind =
  /** Device storage is full (QuotaExceededError). */
  | 'quota'
  /** A schema upgrade is waiting on another open Mirror tab/window. */
  | 'blocked'
  /** IndexedDB refused to open: private browsing, storage disabled or blocked by the browser. */
  | 'private-mode'
  /** No IndexedDB at all. */
  | 'unsupported'
  /** The stored database is newer than this build (user is running an old cached bundle). */
  | 'newer-version'
  /** The connection was closed, usually because another tab upgraded the schema. */
  | 'closed'
  | 'unknown'

export const DB_ERROR_MESSAGES: Record<DbErrorKind, string> = {
  quota: 'Your device is out of storage space. Free some space (or back up and delete old data) and try again.',
  blocked: 'Mirror is open in another tab or window. Close the other one to finish updating.',
  'private-mode':
    "Mirror can't save data here. Private browsing or restricted storage may be on. Open the installed app, or turn private browsing off.",
  unsupported: "This browser doesn't support the local storage Mirror needs.",
  'newer-version': 'Your saved data was written by a newer version of Mirror. Reload the app to update it.',
  closed: 'Mirror was updated in another window. Reload to continue.',
  unknown: 'Something went wrong while reading or saving your data.',
}

export class DbError extends Error {
  readonly kind: DbErrorKind

  constructor(kind: DbErrorKind, message: string = DB_ERROR_MESSAGES[kind], options?: ErrorOptions) {
    super(message, options)
    this.name = 'DbError'
    this.kind = kind
  }
}

interface ErrorLike {
  name?: unknown
  message?: unknown
  inner?: unknown
  failures?: unknown
}

function asLike(value: unknown): ErrorLike | null {
  return typeof value === 'object' && value !== null ? (value as ErrorLike) : null
}

/** Every error name reachable from `err`: itself, Dexie's `inner`, and bulk-operation failures. */
function errorNames(err: unknown): string[] {
  const names: string[] = []
  const seen = new Set<unknown>()
  const visit = (value: unknown): void => {
    const like = asLike(value)
    if (!like || seen.has(like)) return
    seen.add(like)
    if (typeof like.name === 'string') names.push(like.name)
    visit(like.inner)
    if (Array.isArray(like.failures)) like.failures.forEach(visit)
  }
  visit(err)
  return names
}

/**
 * Classify a failure from its ROOT cause: Dexie reports a failed open as DatabaseClosedError wrapping
 * OpenFailedError wrapping the browser's DOMException, and the useful answer is the innermost one.
 * `phase` matters because generic DOMException names mean different things: a failed *open* is almost
 * always unavailable storage (private mode), a failed later operation usually is not.
 * Returns null when the error is not a known storage failure.
 */
export function classifyDbError(err: unknown, phase: 'open' | 'use' = 'use'): DbError | null {
  if (err instanceof DbError) return err
  const names = errorNames(err)
  const has = (...wanted: string[]): boolean => wanted.some((name) => names.includes(name))
  let kind: DbErrorKind | null = null
  if (has('QuotaExceededError')) kind = 'quota'
  else if (has('MissingAPIError')) kind = 'unsupported'
  else if (has('VersionError')) kind = 'newer-version'
  else if (has('SecurityError', 'OpenFailedError')) kind = 'private-mode'
  else if (phase === 'open' && has('InvalidStateError', 'UnknownError', 'NotFoundError', 'AbortError')) kind = 'private-mode'
  else if (has('DatabaseClosedError')) kind = 'closed'
  return kind ? new DbError(kind, undefined, { cause: err }) : null
}

/** Always returns a DbError (unrecognised failures become kind 'unknown', message preserved). */
export function toDbError(err: unknown, phase: 'open' | 'use' = 'use'): DbError {
  const known = classifyDbError(err, phase)
  if (known) return known
  const message = asLike(err)?.message
  return new DbError('unknown', typeof message === 'string' && message ? message : DB_ERROR_MESSAGES.unknown, { cause: err })
}

/**
 * A row that a caller asked to change or fetch does not exist for this user.
 * The `name` is deliberately NOT 'NotFoundError': Dexie remaps errors thrown inside a transaction
 * whose name matches one of its DOMException names into a generic DexieError, which would break
 * `instanceof` (and classifyDbError reads 'NotFoundError' as "storage unavailable" when opening).
 */
export class NotFoundError extends Error {
  readonly table: string

  constructor(table: string, id: unknown) {
    super(`No ${table} row with id ${String(id)}`)
    this.name = 'RecordNotFoundError'
    this.table = table
  }
}

/** Wrap a storage call: known failures become DbError, everything else is rethrown as is. */
export async function guard<T>(fn: () => PromiseLike<T> | T): Promise<T> {
  try {
    return await fn()
  } catch (err) {
    throw classifyDbError(err) ?? err
  }
}
