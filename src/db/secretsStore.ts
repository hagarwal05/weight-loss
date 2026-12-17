import type { SecretStore } from '@/lib/secretStore'
import type { MirrorDB } from './schema'
import { getDb } from './schema'
import { guard } from './errors'
import { openDb } from './status'
import { LOCAL_USER, type UserId } from './types'

/**
 * SecretStore on the Dexie `secrets` table. Values (CryptoKey, ArrayBuffer, plain objects) go in by
 * structured clone, so a non-extractable CryptoKey stays non-extractable. Nothing here logs, formats
 * or echoes a value, and errors carry no row content. The table is excluded from backups and
 * survives a restore (backup.ts); only wipeAllData() / clear() remove it.
 */
export function createSecretsStore(source: MirrorDB | (() => MirrorDB) = getDb, userId: UserId = LOCAL_USER): SecretStore {
  const open = async (): Promise<MirrorDB> => openDb(typeof source === 'function' ? source() : source)
  return {
    async get(id) {
      const db = await open()
      const row = await guard(() => db.secrets.get(id))
      return row?.userId === userId ? row.value : undefined
    },
    async set(id, value) {
      const db = await open()
      await guard(() => db.secrets.put({ id, userId, value, updatedAt: Date.now() }))
    },
    async delete(id) {
      const db = await open()
      await guard(() => db.secrets.delete(id))
    },
    async clear() {
      const db = await open()
      await guard(() => db.secrets.filter((row) => row.userId === userId).delete())
    },
  }
}

/** The app-wide store, bound lazily to the app database. */
export const secretsStore: SecretStore = createSecretsStore()
