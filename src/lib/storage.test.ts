import { describe, expect, it, vi } from 'vitest'
import {
  ensurePersistentStorage,
  formatBytes,
  getPersisted,
  PERSIST_RECORD_KEY,
  readPersistRecord,
  requestPersistentStorage,
  type KeyValueStore,
} from './storage'

function memoryStore(initial: Record<string, string> = {}): KeyValueStore & { data: Record<string, string> } {
  const data = { ...initial }
  return {
    data,
    getItem: (key) => (key in data ? data[key]! : null),
    setItem: (key, value) => {
      data[key] = value
    },
  }
}

function mockStorage({ grant = true, persisted = grant }: { grant?: boolean; persisted?: boolean } = {}) {
  return {
    persist: vi.fn(async () => grant),
    persisted: vi.fn(async () => persisted),
  }
}

const NOW = new Date('2026-12-15T09:00:00.000Z')

describe('ensurePersistentStorage', () => {
  it('requests persistence on the first standalone launch and remembers the result', async () => {
    const storage = mockStorage({ grant: true })
    const store = memoryStore()
    const outcome = await ensurePersistentStorage({ storage, store, standalone: true, now: () => NOW })

    expect(storage.persist).toHaveBeenCalledTimes(1)
    expect(outcome).toEqual({
      kind: 'requested',
      record: { granted: true, requestedAt: NOW.toISOString() },
      persisted: true,
      previous: null,
    })
    expect(JSON.parse(store.data[PERSIST_RECORD_KEY]!)).toEqual({ granted: true, requestedAt: NOW.toISOString() })
  })

  it('does not ask again on later launches once storage is persistent', async () => {
    const storage = mockStorage({ grant: true, persisted: true })
    const store = memoryStore({
      [PERSIST_RECORD_KEY]: JSON.stringify({ granted: true, requestedAt: '2026-12-01T00:00:00.000Z' }),
    })
    const outcome = await ensurePersistentStorage({ storage, store, standalone: true })

    expect(storage.persist).not.toHaveBeenCalled()
    expect(outcome.kind).toBe('already-requested')
    if (outcome.kind === 'already-requested') expect(outcome.record.granted).toBe(true)
  })

  it('asks again on a standalone launch while persisted() is still false (e.g. an earlier tab denial)', async () => {
    const earlier = { granted: false, requestedAt: '2026-12-01T00:00:00.000Z' }
    const storage = mockStorage({ grant: true })
    storage.persisted.mockResolvedValueOnce(false) // before the request
    const store = memoryStore({ [PERSIST_RECORD_KEY]: JSON.stringify(earlier) })
    const outcome = await ensurePersistentStorage({ storage, store, standalone: true, now: () => NOW })

    expect(storage.persist).toHaveBeenCalledTimes(1)
    expect(outcome).toMatchObject({ kind: 'requested', record: { granted: true }, previous: earlier })
    expect(readPersistRecord(store)).toEqual({ granted: true, requestedAt: NOW.toISOString() })
  })

  it('does not ask from a browser tab (Safari would just deny it), but still reports persisted()', async () => {
    const storage = mockStorage({ grant: true, persisted: false })
    const store = memoryStore()
    const outcome = await ensurePersistentStorage({ storage, store, standalone: false })

    expect(storage.persist).not.toHaveBeenCalled()
    expect(outcome).toEqual({ kind: 'skipped-not-standalone', persisted: false })
    expect(store.data[PERSIST_RECORD_KEY]).toBeUndefined()
  })

  it('records a denial so it can be surfaced', async () => {
    const storage = mockStorage({ grant: false })
    const store = memoryStore()
    const outcome = await ensurePersistentStorage({ storage, store, standalone: true, now: () => NOW })
    expect(outcome.kind).toBe('requested')
    if (outcome.kind === 'requested') expect(outcome.record.granted).toBe(false)
    expect(readPersistRecord(store)?.granted).toBe(false)
  })

  it('treats a throwing persist() as denied', async () => {
    const storage = { persist: vi.fn(async () => Promise.reject(new Error('nope'))), persisted: vi.fn(async () => false) }
    const outcome = await ensurePersistentStorage({ storage, store: memoryStore(), standalone: true })
    expect(outcome.kind).toBe('requested')
    if (outcome.kind === 'requested') expect(outcome.record.granted).toBe(false)
  })

  it('reports unsupported when the StorageManager API is missing', async () => {
    expect(await ensurePersistentStorage({ storage: undefined, store: memoryStore(), standalone: true })).toEqual({
      kind: 'unsupported',
    })
  })

  it('ignores a corrupt stored record and asks again', async () => {
    const storage = mockStorage({ grant: true })
    const store = memoryStore({ [PERSIST_RECORD_KEY]: '{not json' })
    const outcome = await ensurePersistentStorage({ storage, store, standalone: true })
    expect(storage.persist).toHaveBeenCalledTimes(1)
    expect(outcome.kind).toBe('requested')
  })
})

describe('requestPersistentStorage / getPersisted / formatBytes', () => {
  it('always calls persist() on explicit request', async () => {
    const storage = mockStorage({ grant: true })
    const store = memoryStore({ [PERSIST_RECORD_KEY]: JSON.stringify({ granted: false, requestedAt: 'x' }) })
    const outcome = await requestPersistentStorage({ storage, store, now: () => NOW })
    expect(storage.persist).toHaveBeenCalledTimes(1)
    expect(outcome.kind === 'requested' && outcome.record.granted).toBe(true)
  })

  it('returns null from getPersisted when unavailable', async () => {
    expect(await getPersisted(undefined)).toBeNull()
  })

  it('formats byte counts', () => {
    expect(formatBytes(null)).toBe('unknown')
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(1536)).toBe('1.5 KB')
    expect(formatBytes(5 * 1024 * 1024 * 1024)).toBe('5.0 GB')
  })
})
