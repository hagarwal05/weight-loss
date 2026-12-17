import type { Dexie, Transaction } from 'dexie'

/**
 * Schema evolution scaffold. Version 1 is declared in schema.ts. To change the schema, append a
 * Migration here (never edit an already-shipped version): list only the tables whose index string
 * changed (Dexie inherits the rest, `null` drops a table) and, if rows need rewriting, an `upgrade`
 * that runs inside the version-change transaction.
 *
 * Backups made on an older version still restore: importBackup accepts any file version up to the
 * current one. Rows from an older file are NOT run through `upgrade`, so migrations must keep every
 * field they add optional (or readers must default it), as types.ts does for `updatedAt`.
 */
export interface Migration {
  /** Dexie version number; must be an integer > 1 and unique. */
  version: number
  stores: Record<string, string | null>
  upgrade?: (tx: Transaction) => PromiseLike<unknown> | void
}

/** Shipped migrations after v1, ascending. Empty: v1 is the baseline. */
export const MIGRATIONS: readonly Migration[] = []

export function applyMigrations(db: Dexie, migrations: readonly Migration[] = MIGRATIONS): void {
  const ordered = [...migrations].sort((a, b) => a.version - b.version)
  let previous = 1
  for (const migration of ordered) {
    if (!Number.isInteger(migration.version) || migration.version <= previous) {
      throw new RangeError(
        `Migration versions must be unique integers above ${previous}; got ${String(migration.version)}`,
      )
    }
    previous = migration.version
    const version = db.version(migration.version).stores(migration.stores)
    if (migration.upgrade) version.upgrade(migration.upgrade)
  }
}
