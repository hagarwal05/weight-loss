import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { disposeDb, freshDb, useFreshAppDb } from '@/test/db'
import type { MirrorDB } from './schema'
import { createSecretsStore, secretsStore } from './secretsStore'

let db: MirrorDB
beforeEach(async () => {
  db = await useFreshAppDb()
})
afterEach(async () => {
  vi.restoreAllMocks()
  await disposeDb(db)
})

const bytes = (...values: number[]) => new Uint8Array(values).buffer

/**
 * CryptoKey note: fake-indexeddb clones with Node's structuredClone, which in Node 22 cannot clone a
 * WebCrypto CryptoKey (Node's CryptoKey isn't marked cloneable), so these tests store ArrayBuffers and
 * plain objects, the same structured-clone path. Storing a non-extractable CryptoKey in real
 * IndexedDB is covered by the WebKit e2e.
 */
describe('secretsStore (SecretStore on the secrets table)', () => {
  it('returns undefined for an unknown id', async () => {
    expect(await secretsStore.get('nope')).toBeUndefined()
  })

  it('round-trips an ArrayBuffer intact', async () => {
    await secretsStore.set('ai-key-cipher:gemini', bytes(1, 2, 3, 250))
    const value = await secretsStore.get('ai-key-cipher:gemini')
    // Not `instanceof ArrayBuffer`: structuredClone yields a Node-realm buffer, jsdom's global is another realm.
    expect(Object.prototype.toString.call(value)).toBe('[object ArrayBuffer]')
    expect([...new Uint8Array(value as ArrayBuffer)]).toEqual([1, 2, 3, 250])
  })

  it('round-trips a plain object holding typed arrays (wrapped key + iv)', async () => {
    await secretsStore.set('ai-key-wrap', { iv: new Uint8Array([9, 8, 7]), data: bytes(5, 6) })
    const value = (await secretsStore.get('ai-key-wrap')) as { iv: Uint8Array; data: ArrayBuffer }
    expect([...value.iv]).toEqual([9, 8, 7])
    expect([...new Uint8Array(value.data)]).toEqual([5, 6])
  })

  it('set overwrites, delete removes only that id, clear removes everything', async () => {
    await secretsStore.set('a', 'one')
    await secretsStore.set('a', 'two')
    await secretsStore.set('b', 'bee')
    expect(await secretsStore.get('a')).toBe('two')
    expect(await db.secrets.count()).toBe(2)
    await secretsStore.delete('a')
    expect(await secretsStore.get('a')).toBeUndefined()
    expect(await secretsStore.get('b')).toBe('bee')
    await secretsStore.delete('a')
    await secretsStore.set('c', 'sea')
    await secretsStore.clear()
    expect(await db.secrets.count()).toBe(0)
  })

  it('writes a row carrying the user and a timestamp', async () => {
    await secretsStore.set('a', 'x')
    expect(await db.secrets.get('a')).toMatchObject({ id: 'a', userId: 'local', value: 'x' })
    expect((await db.secrets.get('a'))?.updatedAt).toBeTypeOf('number')
  })

  it('is scoped to its user: another user cannot read, and clear leaves their secrets', async () => {
    const mine = createSecretsStore(db, 'local')
    const theirs = createSecretsStore(db, 'u2')
    await mine.set('k1', 'mine')
    await theirs.set('k2', 'theirs')
    expect(await theirs.get('k1')).toBeUndefined()
    await mine.clear()
    expect(await mine.get('k1')).toBeUndefined()
    expect(await theirs.get('k2')).toBe('theirs')
  })

  it('binds lazily to the current app database, so swapping it is honoured', async () => {
    await secretsStore.set('a', 'in-first')
    const other = freshDb()
    const { setDb } = await import('./schema')
    setDb(other)
    expect(await secretsStore.get('a')).toBeUndefined()
    await other.close()
    setDb(db)
    expect(await secretsStore.get('a')).toBe('in-first')
  })

  it('never logs secret values', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) => vi.spyOn(console, method).mockImplementation(() => {}))
    await secretsStore.set('a', 'TOP-SECRET-VALUE')
    await secretsStore.get('a')
    await secretsStore.delete('a')
    await secretsStore.clear()
    for (const spy of spies) expect(spy).not.toHaveBeenCalled()
  })

  it('surfaces storage failures as a DbError without echoing the value', async () => {
    const failing = createSecretsStore(db)
    vi.spyOn(db.secrets, 'put').mockRejectedValue(Object.assign(new Error('quota'), { name: 'QuotaExceededError' }))
    const error = await failing.set('a', 'TOP-SECRET-VALUE').then(
      () => null,
      (e: unknown) => e as Error,
    )
    expect(error).toMatchObject({ name: 'DbError', kind: 'quota' })
    expect(JSON.stringify(error, Object.getOwnPropertyNames(error))).not.toContain('TOP-SECRET-VALUE')
  })
})
