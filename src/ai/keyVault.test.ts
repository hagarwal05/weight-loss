import { describe, expect, it, vi } from 'vitest'
import { createMemorySecretStore, type SecretStore } from '@/lib/secretStore'
import { KeyVaultError, createKeyVault, maskKey, validateKeyInput } from './keyVault'

const GEMINI_KEY = 'AIzaSyD-SENTINEL-KEY-0123456789abcdefg'
const GROQ_KEY = 'gsk_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
// jsdom/vitest expose Node's WebCrypto as globalThis.crypto (real AES-GCM, real CryptoKey objects).
const crypto = globalThis.crypto

/** Store that, like IndexedDB, structured-clones what it saves (so CryptoKey/bytes round-trip realistically). */
function cloningStore(): SecretStore & { dump(): Map<string, unknown> } {
  const map = new Map<string, unknown>()
  return {
    async get(id) {
      return map.has(id) ? structuredClone(map.get(id)) : undefined
    },
    async set(id, value) {
      map.set(id, structuredClone(value))
    },
    async delete(id) {
      map.delete(id)
    },
    async clear() {
      map.clear()
    },
    dump: () => map,
  }
}

function bytesOf(record: unknown, field: 'iv' | 'ciphertext'): Uint8Array {
  return (record as Record<string, Uint8Array>)[field]!
}

describe('round trip', () => {
  it('stores and returns the key; hasKey tracks it; providers are independent', async () => {
    const vault = createKeyVault(createMemorySecretStore(), crypto)
    expect(await vault.hasKey('gemini')).toBe(false)
    expect(await vault.getKey('gemini')).toBeNull()
    await vault.setKey('gemini', GEMINI_KEY)
    await vault.setKey('groq', GROQ_KEY)
    expect(await vault.hasKey('gemini')).toBe(true)
    expect(await vault.getKey('gemini')).toBe(GEMINI_KEY)
    expect(await vault.getKey('groq')).toBe(GROQ_KEY)
    await vault.removeKey('gemini')
    expect(await vault.hasKey('gemini')).toBe(false)
    expect(await vault.getKey('gemini')).toBeNull()
    expect(await vault.getKey('groq')).toBe(GROQ_KEY)
  })

  it('survives a "restart": a new vault over the same store reads the key (wrapping key persisted)', async () => {
    const store = cloningStore()
    await createKeyVault(store, crypto).setKey('gemini', GEMINI_KEY)
    expect(await createKeyVault(store, crypto).getKey('gemini')).toBe(GEMINI_KEY)
  })

  it('trims whitespace and strips accidental quotes / "Bearer " when saving', async () => {
    const vault = createKeyVault(createMemorySecretStore(), crypto)
    await vault.setKey('gemini', `  "${GEMINI_KEY}"\n`)
    expect(await vault.getKey('gemini')).toBe(GEMINI_KEY)
    await vault.setKey('groq', `Bearer ${GROQ_KEY}`)
    expect(await vault.getKey('groq')).toBe(GROQ_KEY)
  })
})

describe('what is actually stored', () => {
  it('the wrapping key is a NON-extractable AES-GCM CryptoKey in the store', async () => {
    const store = cloningStore()
    const vault = createKeyVault(store, crypto)
    await vault.setKey('gemini', GEMINI_KEY)
    const wrap = store.dump().get('ai-key-wrap') as { kind: string; key: CryptoKey }
    expect(wrap.kind).toBe('cryptokey')
    expect(wrap.key.extractable).toBe(false)
    expect(wrap.key.algorithm).toMatchObject({ name: 'AES-GCM', length: 256 })
    await expect(crypto.subtle.exportKey('raw', wrap.key)).rejects.toThrow()
    expect(await vault.usesExtractableFallback()).toBe(false)
  })

  it('stores {iv, ciphertext} only: the plaintext key appears nowhere in any stored value', async () => {
    const store = cloningStore()
    const vault = createKeyVault(store, crypto)
    await vault.setKey('gemini', GEMINI_KEY)
    const record = store.dump().get('ai-key-cipher:gemini')
    expect(Object.keys(record as object).sort()).toEqual(['ciphertext', 'iv', 'v'])
    expect(bytesOf(record, 'iv')).toHaveLength(12)
    const flat = new TextDecoder('latin1').decode(bytesOf(record, 'ciphertext'))
    expect(flat).not.toContain(GEMINI_KEY)
    expect(flat).not.toContain('AIza')
    // And nothing in JSON-serialisable parts either.
    expect(JSON.stringify(record)).not.toContain(GEMINI_KEY)
  })

  it('ciphertext differs on every call (random IV), even for the same key', async () => {
    const store = cloningStore()
    const vault = createKeyVault(store, crypto)
    await vault.setKey('gemini', GEMINI_KEY)
    const first = store.dump().get('ai-key-cipher:gemini')
    await vault.setKey('gemini', GEMINI_KEY)
    const second = store.dump().get('ai-key-cipher:gemini')
    expect(bytesOf(first, 'iv')).not.toEqual(bytesOf(second, 'iv'))
    expect(bytesOf(first, 'ciphertext')).not.toEqual(bytesOf(second, 'ciphertext'))
    expect(await vault.getKey('gemini')).toBe(GEMINI_KEY)
  })
})

describe('tampering', () => {
  async function seeded() {
    const store = cloningStore()
    const vault = createKeyVault(store, crypto)
    await vault.setKey('gemini', GEMINI_KEY)
    return { store, vault }
  }

  it('a flipped ciphertext byte fails to decrypt (AES-GCM authenticates) with a typed, key-free error', async () => {
    const { store, vault } = await seeded()
    const record = store.dump().get('ai-key-cipher:gemini') as { ciphertext: Uint8Array }
    record.ciphertext[0] = record.ciphertext[0]! ^ 0xff
    const error = await vault.getKey('gemini').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(KeyVaultError)
    expect((error as KeyVaultError).kind).toBe('decrypt-failed')
    expect((error as KeyVaultError).message).not.toContain(GEMINI_KEY)
  })

  it('a truncated tag, a changed IV and a malformed record all fail cleanly', async () => {
    const { store, vault } = await seeded()
    const record = store.dump().get('ai-key-cipher:gemini') as { iv: Uint8Array; ciphertext: Uint8Array }
    record.iv[0] = record.iv[0]! ^ 1
    await expect(vault.getKey('gemini')).rejects.toMatchObject({ kind: 'decrypt-failed' })
    record.iv[0] = record.iv[0]! ^ 1
    record.ciphertext = record.ciphertext.slice(0, record.ciphertext.length - 4)
    await expect(vault.getKey('gemini')).rejects.toMatchObject({ kind: 'decrypt-failed' })
    store.dump().set('ai-key-cipher:gemini', { v: 1, iv: 'nope', ciphertext: 3 })
    await expect(vault.getKey('gemini')).rejects.toMatchObject({ kind: 'decrypt-failed' })
    expect(await vault.hasKey('gemini')).toBe(false) // malformed is not "has a key"
  })

  it('a ciphertext moved to another provider id does not decrypt (provider id is authenticated data)', async () => {
    const { store, vault } = await seeded()
    store.dump().set('ai-key-cipher:groq', structuredClone(store.dump().get('ai-key-cipher:gemini')))
    await expect(vault.getKey('groq')).rejects.toMatchObject({ kind: 'decrypt-failed' })
  })

  it('a wiped/replaced wrapping key makes old ciphertext undecryptable, not silently empty', async () => {
    const { store, vault } = await seeded()
    store.dump().delete('ai-key-wrap')
    const fresh = createKeyVault(store, crypto)
    await expect(fresh.getKey('gemini')).rejects.toMatchObject({ kind: 'decrypt-failed' })
    expect(vault).toBeDefined()
  })
})

describe('a store emptied behind the vault', () => {
  it('a key saved after the table was cleared elsewhere is still readable from a cold start', async () => {
    const store = cloningStore()
    const warm = createKeyVault(store, crypto)
    await warm.setKey('gemini', GEMINI_KEY) // the wrapping key is now memoised in `warm`
    await store.clear() // wipeAllData() does this to the real table, without telling the vault
    await warm.setKey('gemini', GEMINI_KEY)
    // A relaunch: a new vault over the same store must decrypt what `warm` just wrote.
    expect(await createKeyVault(store, crypto).getKey('gemini')).toBe(GEMINI_KEY)
  })
})

describe('wipe', () => {
  it('removes every key and the wrapping key; the vault is reusable afterwards', async () => {
    const store = cloningStore()
    const vault = createKeyVault(store, crypto)
    await vault.setKey('gemini', GEMINI_KEY)
    await vault.setKey('groq', GROQ_KEY)
    await vault.wipe()
    expect(store.dump().size).toBe(0)
    expect(await vault.hasKey('gemini')).toBe(false)
    expect(await vault.getKey('groq')).toBeNull()
    await vault.setKey('gemini', GEMINI_KEY)
    expect(await vault.getKey('gemini')).toBe(GEMINI_KEY)
    expect(store.dump().has('ai-key-wrap')).toBe(true) // a fresh wrapping key
  })
})

describe('validation', () => {
  const table: Array<[string, string, string, boolean]> = [
    ['valid gemini', 'gemini', GEMINI_KEY, true],
    ['valid groq', 'groq', GROQ_KEY, true],
    ['valid openrouter', 'openrouter', 'sk-or-v1-0123456789abcdef0123456789abcdef', true],
    ['custom: any plausible token', 'custom', 'sk-0123456789abcdef', true],
    ['empty', 'gemini', '', false],
    ['whitespace only', 'gemini', '   \n ', false],
    ['space inside', 'gemini', 'AIzaSyD 0123456789 abcdefghij', false],
    ['newline inside (two keys pasted)', 'gemini', `${GEMINI_KEY}\n${GEMINI_KEY}`, false],
    ['a URL', 'gemini', 'https://aistudio.google.com/apikey', false],
    ['a URL carrying a key param', 'gemini', 'https://generativelanguage.googleapis.com/v1beta/models?key=AIzaSyD0123456789abcdefghij', false],
    ['www. address', 'custom', 'www.example.com/abcdefghijk', false],
    ['query-looking', 'custom', 'x?key=abcdefghijklmnop', false],
    ['too short', 'gemini', 'AIza123', false],
    ['absurdly long', 'gemini', 'A'.repeat(400), false],
    ['groq without gsk_ prefix', 'groq', 'AIzaSyD-SENTINEL-KEY-0123456789abcdefg', false],
    ['openrouter without sk-or- prefix', 'openrouter', 'gsk_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', false],
    ['smart quotes / non-ASCII', 'gemini', 'AIzaSyD-“quoted”-0123456789abcdef', false],
    ['non-string', 'gemini', undefined as unknown as string, false],
  ]
  it.each(table)('%s', (_label, provider, input, ok) => {
    expect(validateKeyInput(provider, input).ok).toBe(ok)
  })

  it('rejection reasons never echo the pasted key', () => {
    for (const [, provider, input, ok] of table) {
      if (ok || typeof input !== 'string' || input.length < 8) continue
      const result = validateKeyInput(provider, input)
      if (!result.ok) expect(result.reason).not.toContain(input)
    }
  })

  it('setKey throws KeyVaultError(invalid-key) with a message that does not contain the input, and stores nothing', async () => {
    const store = cloningStore()
    const vault = createKeyVault(store, crypto)
    const bad = 'https://evil.test/?key=SECRETSECRET1234567890'
    const error = await vault.setKey('gemini', bad).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(KeyVaultError)
    expect((error as KeyVaultError).kind).toBe('invalid-key')
    expect((error as KeyVaultError).message).not.toContain('SECRETSECRET')
    expect(store.dump().size).toBe(0)
  })

  it('mask shows the last 4 characters only; short keys are fully masked', () => {
    const vault = createKeyVault(createMemorySecretStore(), crypto)
    expect(vault.mask(GEMINI_KEY)).toBe('••••defg')
    expect(vault.mask(GEMINI_KEY)).not.toContain('AIza')
    expect(maskKey('short')).toBe('••••••••')
    expect(maskKey('abcdefghijkl')).toBe('••••ijkl')
  })
})

describe('non-extractable keys not storable -> extractable JWK fallback (flag for the UI)', () => {
  /** A store that, like some Safari builds, cannot persist a CryptoKey object. */
  function noCryptoKeyStore(): SecretStore & { dump(): Map<string, unknown> } {
    const inner = cloningStore()
    return {
      ...inner,
      async set(id, value) {
        const v = value as { kind?: string }
        if (v && v.kind === 'cryptokey') throw new DOMException('CryptoKey could not be cloned', 'DataCloneError')
        return inner.set(id, value)
      },
    }
  }

  it('falls back to a JWK, still round-trips, and sets the flag', async () => {
    const store = noCryptoKeyStore()
    const vault = createKeyVault(store, crypto)
    await vault.setKey('gemini', GEMINI_KEY)
    expect(await vault.usesExtractableFallback()).toBe(true)
    const wrap = store.dump().get('ai-key-wrap') as { kind: string; jwk: JsonWebKey }
    expect(wrap.kind).toBe('jwk')
    expect(wrap.jwk.kty).toBe('oct')
    expect(await createKeyVault(store, crypto).getKey('gemini')).toBe(GEMINI_KEY) // reload via importKey
    expect(JSON.stringify([...store.dump().values()])).not.toContain(GEMINI_KEY)
  })

  it('also falls back when the store accepts the write but hands back an unusable key', async () => {
    const inner = cloningStore()
    const lossy: SecretStore = {
      ...inner,
      async get(id) {
        const value = await inner.get(id)
        return (value as { kind?: string } | undefined)?.kind === 'cryptokey' ? { v: 1, kind: 'cryptokey', key: {} } : value
      },
    }
    const vault = createKeyVault(lossy, crypto)
    await vault.setKey('groq', GROQ_KEY)
    expect(await vault.usesExtractableFallback()).toBe(true)
    expect(await vault.getKey('groq')).toBe(GROQ_KEY)
  })
})

describe('robustness and hygiene', () => {
  it('a browser without Web Crypto fails closed with a typed error and stores nothing', async () => {
    const store = cloningStore()
    const vault = createKeyVault(store, {} as Crypto)
    await expect(vault.setKey('gemini', GEMINI_KEY)).rejects.toMatchObject({ kind: 'crypto-unavailable' })
    expect(store.dump().size).toBe(0)
  })

  it('concurrent first use creates exactly one wrapping key', async () => {
    const store = cloningStore()
    const vault = createKeyVault(store, crypto)
    const setSpy = vi.spyOn(store, 'set')
    await Promise.all([vault.setKey('gemini', GEMINI_KEY), vault.setKey('groq', GROQ_KEY)])
    expect(setSpy.mock.calls.filter(([id]) => id === 'ai-key-wrap')).toHaveLength(1)
    expect(await vault.getKey('gemini')).toBe(GEMINI_KEY)
    expect(await vault.getKey('groq')).toBe(GROQ_KEY)
  })

  it('an unusable wrapping key surfaces a typed, key-free error instead of a raw DOMException', async () => {
    const store = cloningStore()
    const wrongAlgorithm = await crypto.subtle.generateKey({ name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
    await store.set('ai-key-wrap', { v: 1, kind: 'cryptokey', key: wrongAlgorithm })
    const error = await createKeyVault(store, crypto).setKey('gemini', GEMINI_KEY).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(KeyVaultError)
    expect((error as KeyVaultError).kind).toBe('unsupported')
    expect((error as KeyVaultError).message).not.toContain(GEMINI_KEY)
    expect(await createKeyVault(store, crypto).hasKey('gemini')).toBe(false)
  })

  it('never writes to the console', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined))
    const vault = createKeyVault(cloningStore(), crypto)
    await vault.setKey('gemini', GEMINI_KEY)
    await vault.getKey('gemini')
    await vault.setKey('gemini', 'nope nope').catch(() => undefined)
    await vault.wipe()
    for (const spy of spies) expect(spy).not.toHaveBeenCalled()
  })
})
