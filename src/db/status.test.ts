import 'fake-indexeddb/auto'
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DbError } from './errors'
import { createDb, setDb, type MirrorDB } from './schema'
import { dbStatusStore, openDb, reportDbError, retryOpenDb, useDbStatus, withDb } from './status'
import { freshDb } from '@/test/db'

beforeEach(() => {
  setDb(null) // resets the published status to 'opening'
})
afterEach(() => {
  setDb(null)
})

/** An IDBFactory whose open() fails the way Safari private mode / disabled storage does. */
function brokenFactory(name: string, onOpen?: () => void): IDBFactory {
  const real = new IDBFactory()
  return Object.assign(real, {
    open() {
      onOpen?.()
      throw new DOMException('storage disabled', name)
    },
  })
}

describe('openDb / dbStatusStore', () => {
  it("publishes 'opening' then 'ready' for the app database", async () => {
    const db = freshDb()
    setDb(db)
    expect(dbStatusStore.get()).toEqual({ status: 'opening', error: null })
    await openDb(db)
    expect(dbStatusStore.get()).toEqual({ status: 'ready', error: null })
  })

  it('is idempotent: concurrent and repeated calls share one attempt', async () => {
    const db = freshDb()
    setDb(db)
    const [a, b] = await Promise.all([openDb(db), openDb(db)])
    expect(a).toBe(db)
    expect(b).toBe(db)
    expect(await openDb(db)).toBe(db)
  })

  it.each(['SecurityError', 'InvalidStateError'])("a %s on open becomes a friendly 'private-mode' DbError and status 'error'", async (name) => {
    const db = createDb('mirror', { indexedDB: brokenFactory(name), IDBKeyRange })
    setDb(db)
    const error = await openDb(db).then(
      () => null,
      (e: unknown) => e,
    )
    expect(error).toBeInstanceOf(DbError)
    expect((error as DbError).kind).toBe('private-mode')
    expect(dbStatusStore.get().status).toBe('error')
    expect(dbStatusStore.get().error?.kind).toBe('private-mode')
    expect(dbStatusStore.get().error?.message).toMatch(/private/i)
  })

  it('a failed open is retried by the next call instead of being cached forever', async () => {
    let opens = 0
    const db = createDb('mirror', { indexedDB: brokenFactory('SecurityError', () => opens++), IDBKeyRange })
    setDb(db)
    await openDb(db).catch(() => {})
    await openDb(db).catch(() => {})
    expect(opens).toBe(2)
  })

  it('does not publish status for databases that are not the app singleton', async () => {
    const app = freshDb()
    setDb(app)
    const other = createDb('mirror', { indexedDB: brokenFactory('SecurityError'), IDBKeyRange })
    await openDb(other).catch(() => {})
    expect(dbStatusStore.get()).toEqual({ status: 'opening', error: null })
  })

  it('reportDbError records recognised failures for one shared banner', () => {
    const error = reportDbError(Object.assign(new Error('full'), { name: 'QuotaExceededError' }))
    expect(error.kind).toBe('quota')
    expect(dbStatusStore.get()).toMatchObject({ status: 'error', error: { kind: 'quota' } })
  })

  it('setDb resets a published error back to opening', async () => {
    reportDbError(new Error('x'))
    expect(dbStatusStore.get().status).toBe('error')
    setDb(freshDb())
    expect(dbStatusStore.get()).toEqual({ status: 'opening', error: null })
  })

  it('retryOpenDb reopens the app database', async () => {
    const db = freshDb()
    setDb(db)
    await openDb(db)
    const again = await retryOpenDb()
    expect(again).toBe(db)
    expect(db.isOpen()).toBe(true)
    expect(dbStatusStore.get().status).toBe('ready')
  })
})

describe('withDb', () => {
  it('runs against the app database and returns the result', async () => {
    const db = freshDb()
    setDb(db)
    expect(await withDb((d) => d.profiles.count())).toBe(0)
    expect(dbStatusStore.get().status).toBe('ready')
  })

  it('rejects with the typed DbError when the database cannot open', async () => {
    setDb(createDb('mirror', { indexedDB: brokenFactory('SecurityError'), IDBKeyRange }))
    await expect(withDb((d) => d.profiles.count())).rejects.toMatchObject({ name: 'DbError', kind: 'private-mode' })
    expect(dbStatusStore.get().status).toBe('error')
  })

  it("lets validation errors through untouched (they are bugs, not storage problems)", async () => {
    setDb(freshDb())
    const bug = new RangeError('x')
    await expect(
      withDb(() => {
        throw bug
      }),
    ).rejects.toBe(bug)
  })

  it('maps a quota failure during a write to kind quota', async () => {
    const db: MirrorDB = freshDb()
    setDb(db)
    await expect(
      withDb(() => {
        throw Object.assign(new Error('full'), { name: 'QuotaExceededError' })
      }),
    ).rejects.toMatchObject({ kind: 'quota' })
  })
})

describe('useDbStatus', () => {
  it("goes from 'opening' to 'ready' and opens the database on mount", async () => {
    setDb(freshDb())
    const { result } = renderHook(() => useDbStatus())
    expect(result.current.status).toBe('opening')
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.error).toBeNull()
  })

  it("reports 'error' with a typed error when storage is unavailable", async () => {
    setDb(createDb('mirror', { indexedDB: brokenFactory('SecurityError'), IDBKeyRange }))
    const { result } = renderHook(() => useDbStatus())
    await waitFor(() => expect(result.current.status).toBe('error'))
    expect(result.current.error?.kind).toBe('private-mode')
  })
})
