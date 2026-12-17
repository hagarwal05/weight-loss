import Dexie, { type DexieOptions, type Table } from 'dexie'
import { applyMigrations, MIGRATIONS } from './migrations'
import type {
  AvatarRow,
  DayKey,
  Food,
  Goal,
  Meal,
  Profile,
  SavedMeal,
  SecretRow,
  SettingRow,
  UserId,
  WeightEntry,
} from './types'

export const DB_NAME = 'mirror'

/** Highest schema version this build understands (1 + shipped migrations). */
export const CURRENT_DB_VERSION = Math.max(1, ...MIGRATIONS.map((m) => m.version))

/**
 * Tables that must never leave the device or be overwritten by a restore (REPORT §17.4 D2):
 * a wrapped AI key is useless elsewhere, and exporting it would defeat the wrapping.
 */
export const SECRET_TABLES = ['secrets'] as const

/**
 * Index notes:
 *  - IndexedDB cannot use booleans as keys: a `[userId+active]` / `[userId+favorite]` lookup throws
 *    DataError and such rows would never be indexed. Those flags are filtered in memory over the
 *    small per-user `userId` index instead (hundreds of rows at most).
 *  - `[userId+lastUsedAt]` skips rows whose lastUsedAt is null, which is exactly "never used".
 */
export const SCHEMA_V1 = {
  profiles: 'userId',
  weights: '[userId+date], userId',
  goals: '++id, userId',
  foods: '++id, userId, [userId+lastUsedAt], name, barcode',
  savedMeals: '++id, userId, [userId+lastUsedAt]',
  meals: '++id, [userId+date], userId',
  avatar: 'userId',
  settings: '[userId+key]',
  secrets: 'id',
} as const

export class MirrorDB extends Dexie {
  // `declare` (not `!`): with ES2023 class fields a plain field would overwrite Dexie's own table props.
  declare profiles: Table<Profile, UserId>
  declare weights: Table<WeightEntry, [UserId, DayKey]>
  declare goals: Table<Goal, number>
  declare foods: Table<Food, number>
  declare savedMeals: Table<SavedMeal, number>
  declare meals: Table<Meal, number>
  declare avatar: Table<AvatarRow, UserId>
  declare settings: Table<SettingRow, [UserId, string]>
  declare secrets: Table<SecretRow, string>

  constructor(name: string = DB_NAME, options?: DexieOptions) {
    super(name, options)
    this.version(1).stores(SCHEMA_V1)
    applyMigrations(this)
  }
}

/** A fresh, unopened database handle. Tests pass unique names (and a fake IDBFactory). */
export function createDb(name: string = DB_NAME, options?: DexieOptions): MirrorDB {
  return new MirrorDB(name, options)
}

let singleton: MirrorDB | null = null
let replacedHandler: (() => void) | null = null

/** The app database, created lazily on first use (never at import time). Dexie opens it on first query. */
export function getDb(): MirrorDB {
  singleton ??= createDb()
  return singleton
}

/** The singleton if it exists, without creating it. */
export function peekDb(): MirrorDB | null {
  return singleton
}

/** Test seam: point every default repo and hook at another database (null = forget it). */
export function setDb(next: MirrorDB | null): void {
  singleton = next
  replacedHandler?.()
}

/** status.ts registers here so swapping the singleton resets the published open status. */
export function onDbReplaced(handler: () => void): void {
  replacedHandler = handler
}

/** Every table name, in declaration order. */
export function tableNames(db: MirrorDB): string[] {
  return db.tables.map((table) => table.name)
}
