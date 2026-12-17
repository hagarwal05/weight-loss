import { useEffect } from 'react'
import { createStore, useStore } from '@/lib/createStore'
import { DbError, guard, toDbError } from './errors'
import { getDb, onDbReplaced, peekDb, type MirrorDB } from './schema'

export type DbStatus = 'opening' | 'ready' | 'error'

export interface DbStatusState {
  status: DbStatus
  /** Set whenever status is 'error' (including the recoverable 'blocked' upgrade case). */
  error: DbError | null
}

export const dbStatusStore = createStore<DbStatusState>({ status: 'opening', error: null })

onDbReplaced(() => dbStatusStore.set({ status: 'opening', error: null }))

const attempts = new WeakMap<MirrorDB, Promise<MirrorDB>>()
const watched = new WeakSet<MirrorDB>()

/** Only the app singleton publishes status; ad-hoc handles (tests, backup validation) stay quiet. */
const isApp = (db: MirrorDB): boolean => db === peekDb()

/** Record a storage failure so one UI banner can show it (e.g. a rejected write or live query). */
export function reportDbError(err: unknown, phase: 'open' | 'use' = 'use'): DbError {
  const error = toDbError(err, phase)
  dbStatusStore.set({ status: 'error', error })
  return error
}

function watch(db: MirrorDB): void {
  if (watched.has(db)) return
  watched.add(db)
  // Another tab holds the old schema open while this one upgrades: transient, clears once open.
  db.on('blocked', () => {
    if (isApp(db)) dbStatusStore.set({ status: 'error', error: new DbError('blocked') })
  })
  // Another tab upgraded the schema; Dexie closes this connection, so only a reload recovers.
  db.on('versionchange', () => {
    if (isApp(db)) dbStatusStore.set({ status: 'error', error: new DbError('closed') })
  })
}

/**
 * Open (once) and publish the outcome to dbStatusStore. Idempotent while an attempt is pending or
 * succeeded; a failed attempt is retried on the next call. Rejects with a DbError.
 */
export function openDb(db: MirrorDB = getDb()): Promise<MirrorDB> {
  const existing = attempts.get(db)
  if (existing) return existing
  watch(db)
  if (isApp(db)) dbStatusStore.set({ status: 'opening', error: null })
  const attempt = db.open().then(
    () => {
      if (isApp(db)) dbStatusStore.set({ status: 'ready', error: null })
      return db
    },
    (err: unknown) => {
      attempts.delete(db)
      const error = toDbError(err, 'open')
      if (isApp(db)) dbStatusStore.set({ status: 'error', error })
      throw error
    },
  )
  attempts.set(db, attempt)
  return attempt
}

/** Close and reopen the app database (the "Try again" button on the storage error banner). */
export function retryOpenDb(): Promise<MirrorDB> {
  const db = getDb()
  db.close()
  attempts.delete(db)
  return openDb(db)
}

/**
 * Run `fn` against the app database. The open is started here (so status is published) but NOT
 * awaited: Dexie's autoOpen queues the query until the database is ready, and keeping `fn` the first
 * thing that runs preserves the liveQuery/transaction zone that a native await in front would risk
 * losing. If the open fails, `fn` rejects and the failure comes back as a DbError (private mode,
 * blocked, ...); other recognised failures (e.g. quota) are wrapped too.
 * Never call this from inside a Dexie transaction.
 */
export function withDb<T>(fn: (db: MirrorDB) => PromiseLike<T> | T): Promise<T> {
  const db = getDb()
  openDb(db).catch(() => {}) // outcome is published to dbStatusStore; fn surfaces the error to the caller
  return guard(() => fn(db))
}

/** Open status of the app database; mounting it is what kicks off the open (idempotent). */
export function useDbStatus(): DbStatusState {
  const state = useStore(dbStatusStore)
  useEffect(() => {
    openDb().catch(() => {}) // the failure is already published to the store
  }, [])
  return state
}
