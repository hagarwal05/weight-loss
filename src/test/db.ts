/**
 * Test helpers for the Dexie layer. Import AFTER 'fake-indexeddb/auto' is not required: every
 * database made here gets its own fake IDBFactory, so tests can never see each other's data.
 *
 * jsdom polyfills (installJsdomBlobPolyfill), and why they are needed:
 *  - fake-indexeddb clones values with Node's structuredClone, which understands Node's Blob but not
 *    jsdom's, so a jsdom Blob stored in IndexedDB comes back as a plain {} (a meal thumbnail would be
 *    lost and dexie-export-import would never see a Blob).
 *  - jsdom's FileReader only reads jsdom Blobs, while dexie-export-import reads exported slices
 *    through FileReader.readAsArrayBuffer. A minimal FileReader backed by Blob#arrayBuffer replaces it.
 * Real browsers need neither; this only makes the jsdom environment behave like one.
 */
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import { createDb, DB_NAME, setDb, type MirrorDB } from '@/db/schema'

/**
 * Node's own Blob/File. Fetched via process.getBuiltinModule (Node >= 22.3) because tsconfig.app.json
 * deliberately has no Node types, so `import 'node:buffer'` would not typecheck.
 */
function nodeBuffer(): { Blob: typeof Blob; File: typeof File } {
  const proc = (globalThis as { process?: { getBuiltinModule?: (id: string) => unknown } }).process
  const mod = proc?.getBuiltinModule?.('node:buffer') as { Blob: typeof Blob; File: typeof File } | undefined
  if (!mod) throw new Error('installJsdomBlobPolyfill needs Node >= 22.3 (process.getBuiltinModule)')
  return mod
}

class ArrayBufferFileReader {
  result: ArrayBuffer | null = null
  error: unknown = null
  onload: ((event: { target: ArrayBufferFileReader }) => void) | null = null
  onerror: ((event: { target: ArrayBufferFileReader }) => void) | null = null
  onabort: ((event: { target: ArrayBufferFileReader }) => void) | null = null

  readAsArrayBuffer(blob: Blob): void {
    blob.arrayBuffer().then(
      (buffer) => {
        this.result = buffer
        this.onload?.({ target: this })
      },
      (error: unknown) => {
        this.error = error
        this.onerror?.({ target: this })
      },
    )
  }
}

type Restore = () => void

let restorePolyfill: Restore | null = null

/** Idempotent. Returns a function that restores jsdom's own globals. */
export function installJsdomBlobPolyfill(): Restore {
  if (restorePolyfill) return restorePolyfill
  const g = globalThis as Record<string, unknown>
  const { Blob: NodeBlob, File: NodeFile } = nodeBuffer()
  const saved = { Blob: g.Blob, File: g.File, FileReader: g.FileReader }
  g.Blob = NodeBlob
  g.File = NodeFile
  g.FileReader = ArrayBufferFileReader
  restorePolyfill = () => {
    Object.assign(g, saved)
    restorePolyfill = null
  }
  return restorePolyfill
}

/**
 * A brand-new, unopened database on its OWN fake IDBFactory, so no test can see another's data.
 * It keeps the real name 'mirror' by default: importBackup rejects files from any other database
 * name, so round-trip tests need source and target to share it. Pass `name` to test that rejection.
 */
export function freshDb(name: string = DB_NAME): MirrorDB {
  return createDb(name, { indexedDB: new IDBFactory(), IDBKeyRange })
}

/** Fresh DB installed as the app singleton, so default repos/hooks use it. Dispose in afterEach. */
export async function useFreshAppDb(): Promise<MirrorDB> {
  const db = freshDb()
  setDb(db)
  await db.open()
  return db
}

export async function disposeDb(db: MirrorDB): Promise<void> {
  setDb(null)
  db.close()
}

/** Read a Blob's bytes regardless of which Blob implementation made it. */
export async function blobText(blob: Blob): Promise<string> {
  return new TextDecoder().decode(await blob.arrayBuffer())
}

/** A small fake JPEG-ish thumbnail with known bytes. */
export function makeThumb(bytes: number[] = [0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 0xff, 0xd9]): Blob {
  return new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' })
}

export async function blobBytes(blob: Blob): Promise<number[]> {
  return [...new Uint8Array(await blob.arrayBuffer())]
}

/**
 * A fresh app DB with a finished onboarding (profile + flag), so shell/screen tests render the tabs
 * instead of the onboarding gate. Returns the db; call disposeDb in afterEach.
 */
export async function useOnboardedAppDb(profile: Partial<import('@/db/types').Profile> = {}): Promise<MirrorDB> {
  const db = await useFreshAppDb()
  const now = Date.now()
  await db.profiles.put({
    userId: 'local', displayName: null, heightCm: 175, sex: null, birthYear: 1990, pal: 1.55,
    unitsPref: 'metric', ethnicityCutoffs: false, dayCutoffHour: 3, adultConfirmed: true,
    createdAt: now, updatedAt: now, ...profile,
  })
  await db.settings.put({ userId: 'local', key: 'onboardingDone', value: true, updatedAt: now })
  return db
}
