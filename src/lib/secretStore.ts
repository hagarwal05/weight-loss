/**
 * Minimal async key-value store for secrets (the wrapped AI key and its non-extractable CryptoKey).
 * SHARED CONTRACT: src/ai/keyVault.ts consumes it, src/db implements it on top of the Dexie
 * `secrets` table, and tests inject an in-memory implementation.
 *
 * Values must be structured-cloneable (CryptoKey, ArrayBuffer, plain objects). Never log values.
 */
export interface SecretStore {
  get(id: string): Promise<unknown | undefined>
  set(id: string, value: unknown): Promise<void>
  delete(id: string): Promise<void>
  /** Remove every secret (used by "sign out / wipe keys"). */
  clear(): Promise<void>
}

/** In-memory SecretStore for tests and for environments without IndexedDB. */
export function createMemorySecretStore(): SecretStore {
  const map = new Map<string, unknown>()
  return {
    async get(id) {
      return map.get(id)
    },
    async set(id, value) {
      map.set(id, value)
    },
    async delete(id) {
      map.delete(id)
    },
    async clear() {
      map.clear()
    },
  }
}
