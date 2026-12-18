/**
 * API-key vault (REPORT §7.4, §17.4 D1 -- binding): AUTO-UNLOCK, no PIN.
 *
 * A non-extractable AES-GCM CryptoKey is generated once and kept in the SecretStore (IndexedDB
 * structured clone, so the raw bytes never exist in JS). Each provider key is stored as
 * {iv, ciphertext} encrypted with it, one entry per provider id, with the provider id bound in as
 * AES-GCM additional data so a ciphertext can't be swapped between providers.
 *
 * What this does and does not buy: it keeps the pasted key out of plaintext in IndexedDB (devtools
 * dumps, backups of the storage directory) and out of the JSON backup (secrets are never exported).
 * It does NOT stop code running in this origin from calling getKey(): that is why the CSP is strict.
 *
 * The key never appears in a URL, console output, thrown message, the SW cache, or a backup. This
 * module has no logging and its errors carry no key material.
 *
 * Fallback: if a browser can't structured-clone a non-extractable key into the store, we use an
 * EXTRACTABLE key stored as a JWK and expose `usesExtractableFallback()` so the UI can say so.
 *
 * TODO(D1, deferred -- not built in v1): optional "Require Face ID to use AI" via a discoverable
 * passkey + WebAuthn PRF. See KeyLockProvider below; the vault would call `unlock()` before
 * decrypting and re-prompt on every cold start.
 */
import type { SecretStore } from '@/lib/secretStore'

const WRAP_ID = 'ai-key-wrap'
const CIPHER_PREFIX = 'ai-key-cipher:'
const RECORD_VERSION = 1
const IV_BYTES = 12
const AAD_PREFIX = 'mirror-ai-key:v1:'

export type KeyVaultErrorKind = 'invalid-key' | 'crypto-unavailable' | 'decrypt-failed' | 'unsupported'

export class KeyVaultError extends Error {
  readonly kind: KeyVaultErrorKind
  constructor(kind: KeyVaultErrorKind, message: string) {
    super(message)
    this.name = 'KeyVaultError'
    this.kind = kind
  }
}

/** TODO(D1 deferred): hook for the optional passkey/PRF "Require Face ID" lock. Not implemented. */
export interface KeyLockProvider {
  /** Resolve when the user has authenticated; reject to keep keys locked. */
  unlock(): Promise<void>
}

export interface KeyVault {
  /** Validate, encrypt and store. Throws KeyVaultError('invalid-key') with a message that never echoes the key. */
  setKey(providerId: string, key: string): Promise<void>
  /** Decrypted key, or null when none is stored. Throws KeyVaultError('decrypt-failed') for corrupt/tampered data. */
  getKey(providerId: string): Promise<string | null>
  hasKey(providerId: string): Promise<boolean>
  removeKey(providerId: string): Promise<void>
  /** Remove every secret (keys and the wrapping key). */
  wipe(): Promise<void>
  /** Last 4 characters only, e.g. "••••AB12"; short keys are fully masked. */
  mask(key: string): string
  /** True when the non-extractable key couldn't be stored and a JWK fallback is in use (UI should say so). */
  usesExtractableFallback(): Promise<boolean>
}

// ---------- key validation ----------

export interface KeyShape {
  min: number
  max: number
  prefix?: string
  /** Shown to the user, never contains the key. */
  hint: string
}

const GENERIC_SHAPE: KeyShape = { min: 8, max: 512, hint: 'API keys are one long string with no spaces.' }

/** Plausible shapes. Lenient on purpose: providers change key formats (Google's "auth keys" since 2026-05). */
export const KEY_SHAPES: Record<string, KeyShape> = {
  gemini: { min: 20, max: 300, hint: 'A Gemini key is one long string, usually starting with "AIza". Copy it from aistudio.google.com.' },
  groq: { min: 20, max: 200, prefix: 'gsk_', hint: 'A Groq key starts with "gsk_". Copy it from console.groq.com/keys.' },
  openrouter: { min: 20, max: 200, prefix: 'sk-or-', hint: 'An OpenRouter key starts with "sk-or-". Copy it from openrouter.ai/keys.' },
  custom: GENERIC_SHAPE,
}

export type KeyCheck = { ok: true; key: string } | { ok: false; reason: string }

/** Trim and sanity-check a pasted key. Reasons are safe to show: they never contain the key. */
export function validateKeyInput(providerId: string, raw: string): KeyCheck {
  if (typeof raw !== 'string') return { ok: false, reason: 'Paste the key as text.' }
  let key = raw.trim()
  // Common paste accidents: quotes around it, a "Bearer " prefix copied from a curl example.
  key = key.replace(/^(["'`])(.*)\1$/s, '$2').trim()
  key = key.replace(/^bearer\s+/i, '').trim()
  if (!key) return { ok: false, reason: 'The key is empty.' }
  if (/\s/.test(key)) return { ok: false, reason: 'That has spaces or line breaks in it. Paste just the key, on one line.' }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(key) || /^www\./i.test(key) || /[?&](?:api[_-]?)?key=/i.test(key)) {
    return { ok: false, reason: "That looks like a web address, not an API key. Paste the key itself." }
  }
  if (!/^[\x21-\x7e]+$/.test(key)) {
    return { ok: false, reason: 'The key has characters that are not allowed (smart quotes or non-English letters?). Copy it again.' }
  }
  const shape = KEY_SHAPES[providerId] ?? GENERIC_SHAPE
  if (key.length < shape.min) return { ok: false, reason: `That key looks too short. ${shape.hint}` }
  if (key.length > shape.max) return { ok: false, reason: `That is too long to be a key. ${shape.hint}` }
  if (shape.prefix && !key.startsWith(shape.prefix)) return { ok: false, reason: `That doesn't look right. ${shape.hint}` }
  return { ok: true, key }
}

export function maskKey(key: string): string {
  if (key.length < 12) return '••••••••'
  return `••••${key.slice(-4)}`
}

// ---------- storage records ----------

interface CryptoKeyWrap {
  v: typeof RECORD_VERSION
  kind: 'cryptokey'
  key: CryptoKey
}
interface JwkWrap {
  v: typeof RECORD_VERSION
  kind: 'jwk'
  jwk: JsonWebKey
}
type WrapRecord = CryptoKeyWrap | JwkWrap

type Bytes = Uint8Array<ArrayBuffer>

interface CipherRecord {
  v: typeof RECORD_VERSION
  iv: Bytes
  ciphertext: Bytes
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

function asWrap(value: unknown): WrapRecord | null {
  if (!isObject(value) || value.v !== RECORD_VERSION) return null
  if (value.kind === 'cryptokey' && isObject(value.key) && 'type' in value.key) return value as unknown as CryptoKeyWrap
  if (value.kind === 'jwk' && isObject(value.jwk)) return value as unknown as JwkWrap
  return null
}

/**
 * Copy into an ArrayBuffer-backed view. Realm-safe on purpose: structured clone (IndexedDB, workers,
 * iframes) can hand back a Uint8Array from another realm, which fails `instanceof`.
 */
function toBytes(value: unknown): Bytes | null {
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(new Uint8Array(value.buffer as ArrayBuffer, value.byteOffset, value.byteLength))
  }
  if (Object.prototype.toString.call(value) === '[object ArrayBuffer]') return new Uint8Array(new Uint8Array(value as ArrayBuffer))
  return null
}

function asCipher(value: unknown): CipherRecord | null {
  if (!isObject(value) || value.v !== RECORD_VERSION) return null
  const iv = toBytes(value.iv)
  const ciphertext = toBytes(value.ciphertext)
  return iv && ciphertext && iv.length === IV_BYTES ? { v: RECORD_VERSION, iv, ciphertext } : null
}

const encoder = new TextEncoder()
const decoder = new TextDecoder()

const aad = (providerId: string) => encoder.encode(`${AAD_PREFIX}${providerId}`)

export function createKeyVault(store: SecretStore, cryptoImpl: Crypto = globalThis.crypto): KeyVault {
  const subtle = cryptoImpl?.subtle
  let wrapMemo: Promise<{ key: CryptoKey; fallback: boolean }> | null = null
  let wrapSettled = false

  function requireCrypto(): SubtleCrypto {
    if (!subtle) throw new KeyVaultError('crypto-unavailable', "This browser can't encrypt the key on this device (no Web Crypto). The key was not saved.")
    return subtle
  }

  async function loadOrCreateWrap(): Promise<{ key: CryptoKey; fallback: boolean }> {
    const crypto = requireCrypto()
    const existing = asWrap(await store.get(WRAP_ID))
    if (existing?.kind === 'cryptokey') return { key: existing.key, fallback: false }
    if (existing?.kind === 'jwk') {
      const key = await crypto.importKey('jwk', existing.jwk, { name: 'AES-GCM' }, true, ['encrypt', 'decrypt'])
      return { key, fallback: true }
    }

    const algorithm = { name: 'AES-GCM', length: 256 } as const
    const usages: KeyUsage[] = ['encrypt', 'decrypt']
    const sealed = await crypto.generateKey(algorithm, false, usages)
    try {
      await store.set(WRAP_ID, { v: RECORD_VERSION, kind: 'cryptokey', key: sealed } satisfies CryptoKeyWrap)
      // Some engines accept the write but hand back something unusable; prove the round trip.
      const back = asWrap(await store.get(WRAP_ID))
      if (back?.kind !== 'cryptokey') throw new Error('not storable')
      const probe = cryptoImpl.getRandomValues(new Uint8Array(IV_BYTES))
      const sample = await crypto.encrypt({ name: 'AES-GCM', iv: probe }, sealed, encoder.encode('probe'))
      await crypto.decrypt({ name: 'AES-GCM', iv: probe }, back.key, sample)
      return { key: back.key, fallback: false }
    } catch {
      const extractable = await crypto.generateKey(algorithm, true, usages)
      const jwk = await crypto.exportKey('jwk', extractable)
      await store.set(WRAP_ID, { v: RECORD_VERSION, kind: 'jwk', jwk } satisfies JwkWrap)
      return { key: extractable, fallback: true }
    }
  }

  async function wrapKey() {
    // The table can be emptied behind this vault's back (wipeAllData, a restore). A memo whose record is
    // gone would encrypt the next key with a key that no longer exists, unreadable after a relaunch.
    // Only a memo that has finished loading is checked: while the first load is in flight the record
    // isn't written yet, and concurrent callers must keep sharing that one load.
    if (wrapMemo && wrapSettled && (await store.get(WRAP_ID)) === undefined) wrapMemo = null
    if (!wrapMemo) {
      wrapSettled = false
      const loading: Promise<{ key: CryptoKey; fallback: boolean }> = loadOrCreateWrap().then(
        (wrap) => {
          if (wrapMemo === loading) wrapSettled = true
          return wrap
        },
        (error: unknown) => {
          if (wrapMemo === loading) wrapMemo = null // let a later call retry
          throw error
        },
      )
      wrapMemo = loading
    }
    return wrapMemo
  }

  const idFor = (providerId: string) => `${CIPHER_PREFIX}${providerId}`

  return {
    async setKey(providerId, rawKey) {
      const checked = validateKeyInput(providerId, rawKey)
      if (!checked.ok) throw new KeyVaultError('invalid-key', checked.reason)
      const crypto = requireCrypto()
      try {
        const { key: wrap } = await wrapKey()
        const iv = cryptoImpl.getRandomValues(new Uint8Array(IV_BYTES))
        const encrypted = await crypto.encrypt({ name: 'AES-GCM', iv, additionalData: aad(providerId) }, wrap, encoder.encode(checked.key))
        await store.set(idFor(providerId), { v: RECORD_VERSION, iv, ciphertext: new Uint8Array(encrypted) } satisfies CipherRecord)
      } catch (error) {
        if (error instanceof KeyVaultError) throw error
        // Native errors carry no key text, but a typed message is what the UI can show.
        throw new KeyVaultError('unsupported', "Couldn't save the key securely on this device. It was not saved.")
      }
    },

    async getKey(providerId) {
      const raw = await store.get(idFor(providerId))
      if (raw === undefined || raw === null) return null
      const record = asCipher(raw)
      if (!record) throw new KeyVaultError('decrypt-failed', "The saved key can't be read any more. Paste it again in Settings.")
      const crypto = requireCrypto()
      try {
        const { key: wrap } = await wrapKey()
        const plain = await crypto.decrypt({ name: 'AES-GCM', iv: record.iv, additionalData: aad(providerId) }, wrap, record.ciphertext)
        return decoder.decode(plain)
      } catch {
        throw new KeyVaultError('decrypt-failed', "The saved key can't be read any more. Paste it again in Settings.")
      }
    },

    async hasKey(providerId) {
      return asCipher(await store.get(idFor(providerId))) !== null
    },

    async removeKey(providerId) {
      await store.delete(idFor(providerId))
    },

    async wipe() {
      wrapMemo = null
      wrapSettled = false
      await store.clear()
    },

    mask: maskKey,

    async usesExtractableFallback() {
      const stored = asWrap(await store.get(WRAP_ID))
      if (stored) return stored.kind === 'jwk'
      return false
    },
  }
}
