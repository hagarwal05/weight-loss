import 'fake-indexeddb/auto'
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import Dexie from 'dexie'
import { afterEach, describe, expect, it } from 'vitest'
import { disposeDb, freshDb } from '@/test/db'
import { CURRENT_DB_VERSION, DB_NAME, getDb, MirrorDB, peekDb, SCHEMA_V1, setDb, tableNames } from './schema'
import { LOCAL_USER } from './types'

afterEach(() => setDb(null))

describe('schema v1', () => {
  it('declares every table with the documented primary keys', async () => {
    const db = freshDb()
    await db.open()
    const pk = (name: string) => db.table(name).schema.primKey
    expect(db.name).toBe('mirror')
    expect(tableNames(db).sort()).toEqual(['avatar', 'foods', 'goals', 'meals', 'profiles', 'savedMeals', 'secrets', 'settings', 'weights'])
    expect(pk('profiles').keyPath).toBe('userId')
    expect(pk('weights').keyPath).toEqual(['userId', 'date'])
    expect(pk('settings').keyPath).toEqual(['userId', 'key'])
    expect(pk('secrets').keyPath).toBe('id')
    expect(pk('avatar').keyPath).toBe('userId')
    for (const auto of ['goals', 'foods', 'savedMeals', 'meals']) {
      expect(pk(auto)).toMatchObject({ keyPath: 'id', auto: true })
    }
    db.close()
  })

  it('creates the indexes the repos query', async () => {
    const db = freshDb()
    await db.open()
    const idx = (name: string) => db.table(name).schema.indexes.map((i) => i.name).sort()
    expect(idx('weights')).toEqual(['userId'])
    expect(idx('goals')).toEqual(['userId'])
    expect(idx('foods')).toEqual(['[userId+lastUsedAt]', 'barcode', 'name', 'userId'])
    expect(idx('savedMeals')).toEqual(['[userId+lastUsedAt]', 'userId'])
    expect(idx('meals')).toEqual(['[userId+date]', 'userId'])
    db.close()
  })

  it('cannot index booleans, which is why favorite/active are filtered in memory', async () => {
    // IndexedDB keys are number | string | Date | binary | array. A boolean inside a compound key makes
    // the row skip the index and a lookup throw DataError, so `[userId+active]` would silently be empty.
    const raw = new Dexie('boolean-index', { indexedDB: new IDBFactory(), IDBKeyRange })
    raw.version(1).stores({ goals: '++id, [userId+active]' })
    await raw.table('goals').add({ userId: LOCAL_USER, active: true })
    expect(await raw.table('goals').count()).toBe(1)
    const goals = raw.table<{ userId: string; active: boolean }, number>('goals')
    expect(await goals.where('[userId+active]').between([LOCAL_USER, -Infinity], [LOCAL_USER, Infinity]).count()).toBe(0)
    await expect(goals.where('[userId+active]').equals([LOCAL_USER, true] as never).toArray()).rejects.toThrow()
    raw.close()
  })

  it('exposes CURRENT_DB_VERSION = 1 until a migration ships', () => {
    expect(CURRENT_DB_VERSION).toBe(1)
    expect(freshDb().verno).toBe(1)
  })
})

describe('singleton', () => {
  it('is created lazily, shared, and swappable', () => {
    expect(peekDb()).toBeNull()
    const first = getDb()
    expect(first).toBeInstanceOf(MirrorDB)
    expect(first.name).toBe(DB_NAME)
    expect(getDb()).toBe(first)
    expect(peekDb()).toBe(first)
    const other = freshDb()
    setDb(other)
    expect(getDb()).toBe(other)
  })

  it('keeps independent databases isolated by their own IDBFactory', async () => {
    const a = freshDb()
    const b = freshDb()
    await a.profiles.put({
      userId: LOCAL_USER,
      displayName: null,
      heightCm: 170,
      sex: null,
      birthYear: null,
      pal: 1.55,
      unitsPref: 'metric',
      ethnicityCutoffs: false,
      dayCutoffHour: 3,
      adultConfirmed: false,
      createdAt: 1,
      updatedAt: 1,
    })
    expect(await a.profiles.count()).toBe(1)
    expect(await b.profiles.count()).toBe(0)
    await disposeDb(a)
    b.close()
  })
})

describe('SCHEMA_V1', () => {
  it('stays frozen: version 1 is never edited once shipped', () => {
    expect(SCHEMA_V1).toEqual({
      profiles: 'userId',
      weights: '[userId+date], userId',
      goals: '++id, userId',
      foods: '++id, userId, [userId+lastUsedAt], name, barcode',
      savedMeals: '++id, userId, [userId+lastUsedAt]',
      meals: '++id, [userId+date], userId',
      avatar: 'userId',
      settings: '[userId+key]',
      secrets: 'id',
    })
  })
})
