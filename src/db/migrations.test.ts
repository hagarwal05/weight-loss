import 'fake-indexeddb/auto'
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import Dexie from 'dexie'
import { describe, expect, it } from 'vitest'
import { applyMigrations, MIGRATIONS, type Migration } from './migrations'
import { SCHEMA_V1 } from './schema'
import { LOCAL_USER, type Food } from './types'

const food = (name: string, extra: Partial<Food> = {}): Food => ({
  userId: LOCAL_USER,
  name,
  per100g: { kcal: 100, protein: 1, carbs: 1, fat: 1 },
  portions: [],
  source: 'user',
  favorite: false,
  lastUsedAt: null,
  createdAt: 1,
  ...extra,
})

/** A throwaway v2: adds an index on foods.brand and backfills a field in the upgrade. */
const V2: Migration = {
  version: 2,
  stores: { foods: '++id, userId, [userId+lastUsedAt], name, barcode, brand' },
  upgrade: (tx) =>
    tx
      .table('foods')
      .toCollection()
      .modify((row: Food) => {
        row.brand = row.brand ?? 'unbranded'
      }),
}

function open(factory: IDBFactory, migrations: readonly Migration[]): Dexie {
  const db = new Dexie('mirror-migration', { indexedDB: factory, IDBKeyRange })
  db.version(1).stores(SCHEMA_V1)
  applyMigrations(db, migrations)
  return db
}

describe('applyMigrations', () => {
  it('ships no migrations yet (v1 is the baseline)', () => {
    expect(MIGRATIONS).toEqual([])
  })

  it('upgrades v1 -> v2 keeping every row, running the upgrade and adding the index', async () => {
    const factory = new IDBFactory()
    const v1 = open(factory, [])
    await v1.table('foods').bulkAdd([food('Apple'), food('Bread', { favorite: true }), food('Cheese', { brand: 'Dairy Co' })])
    await v1.table('weights').put({ userId: LOCAL_USER, date: '2026-01-02', kg: 80 })
    await v1.table('secrets').put({ id: 'k', userId: LOCAL_USER, value: 'wrapped', updatedAt: 1 })
    expect(v1.verno).toBe(1)
    v1.close()

    const v2 = open(factory, [V2])
    await v2.open()
    expect(v2.verno).toBe(2)
    const foods = await v2.table<Food>('foods').orderBy('id').toArray()
    expect(foods.map((f) => f.name)).toEqual(['Apple', 'Bread', 'Cheese'])
    expect(foods.map((f) => f.id)).toEqual([1, 2, 3])
    expect(foods.map((f) => f.brand)).toEqual(['unbranded', 'unbranded', 'Dairy Co'])
    expect(foods[1]?.favorite).toBe(true)
    expect((await v2.table<Food>('foods').where('brand').equals('Dairy Co').toArray()).map((f) => f.name)).toEqual(['Cheese'])
    // Tables the migration did not mention are inherited, data included.
    expect(await v2.table('weights').get([LOCAL_USER, '2026-01-02'])).toMatchObject({ kg: 80 })
    expect((await v2.table('secrets').get('k'))?.value).toBe('wrapped')
    v2.close()
  })

  it('applies several migrations in version order regardless of declaration order', async () => {
    const calls: number[] = []
    const mk = (version: number): Migration => ({
      version,
      stores: {},
      upgrade: () => {
        calls.push(version)
      },
    })
    const factory = new IDBFactory()
    const v1 = open(factory, [])
    await v1.open()
    v1.close()
    const db = open(factory, [mk(4), mk(2), mk(3)])
    await db.open()
    expect(calls).toEqual([2, 3, 4])
    expect(db.verno).toBe(4)
    db.close()
  })

  it('rejects versions that are duplicated, non-integer, or not above 1', () => {
    const mk = (version: number): Migration => ({ version, stores: {} })
    const attempt = (migrations: Migration[]) => () => applyMigrations(new Dexie('x', { indexedDB: new IDBFactory(), IDBKeyRange }), migrations)
    expect(attempt([mk(1)])).toThrow(RangeError)
    expect(attempt([mk(2), mk(2)])).toThrow(RangeError)
    expect(attempt([mk(2.5)])).toThrow(RangeError)
    expect(attempt([mk(0)])).toThrow(RangeError)
  })

  it('leaves the old data in place when an upgrade throws', async () => {
    const factory = new IDBFactory()
    const v1 = open(factory, [])
    await v1.table('foods').add(food('Apple'))
    v1.close()

    const broken = open(factory, [
      {
        version: 2,
        stores: {},
        upgrade: () => {
          throw new Error('boom')
        },
      },
    ])
    await expect(broken.open()).rejects.toThrow()
    broken.close()

    const again = open(factory, [])
    await again.open()
    expect(again.verno).toBe(1)
    expect(await again.table('foods').count()).toBe(1)
    again.close()
  })
})
