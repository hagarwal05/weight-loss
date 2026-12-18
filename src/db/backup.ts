import type { DexieOptions } from 'dexie'
import { exportDB, importInto, peakImportFile } from 'dexie-export-import'
import { calendarDayKey } from './dayKey'
import { classifyDbError, DB_ERROR_MESSAGES } from './errors'
import { createDb, DB_NAME, getDb, SECRET_TABLES, type MirrorDB } from './schema'
import { markBackedUpOn } from './backupState'
import { openDb } from './status'
import type { DayKey } from './types'

export { backupNudge, markBackedUp, noteEntryAdded, type BackupNudge, type BackupNudgeReason } from './backupState'

export const BACKUP_MIME = 'application/json'
export const SCRATCH_DB_PREFIX = `${DB_NAME}-restore-`

const skipSecrets = [...SECRET_TABLES]
const isSecretTable = (name: string): boolean => (SECRET_TABLES as readonly string[]).includes(name)

export function backupFilename(now: Date = new Date()): string {
  const day: DayKey = calendarDayKey(now)
  return `mirror-backup-${day}.json`
}

/**
 * Whole-database JSON backup (REPORT §17.4 D2). The secrets table is left out entirely: a wrapped AI
 * key is useless on another device and must never leave this one. Meal thumbnails (Blob) are inlined
 * as base64 by dexie-export-import and revive as Blobs on restore.
 */
export async function exportBackup(db: MirrorDB = getDb()): Promise<Blob> {
  try {
    await openDb(db)
    const blob = await exportDB(db, {
      skipTables: skipSecrets,
      // Defence in depth: even if a secrets row were somehow reached, it is never serialised.
      filter: (table) => !isSecretTable(table),
    })
    return new Blob([blob], { type: BACKUP_MIME })
  } catch (err) {
    throw classifyDbError(err) ?? err
  }
}

export interface ShareDeps {
  nav?: Pick<Navigator, 'canShare' | 'share'> | undefined
  doc?: Document | undefined
  url?: Pick<typeof URL, 'createObjectURL' | 'revokeObjectURL'> | undefined
}

export interface ShareResult {
  /** Which path ran: the iOS/Android share sheet or a plain file download. */
  path: 'share' | 'download'
  /**
   * False when the user dismissed the share sheet, or when the file went out as a fallback download
   * nobody can vouch for (`unconfirmed`). Callers must not mark the data as backed up (markBackedUp)
   * unless this is true. Cancelling is not an error.
   */
  completed: boolean
  /**
   * The share sheet was refused (usually the tap had expired) so the file was downloaded instead. In an iOS
   * home-screen app that download may land nowhere the user can find, so only they can say it saved.
   */
  unconfirmed?: boolean
}

function isAbort(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { name?: unknown }).name === 'AbortError'
}

function download(blob: Blob, filename: string, deps: ShareDeps): void {
  const doc = deps.doc ?? document
  const urlApi = deps.url ?? URL
  const href = urlApi.createObjectURL(blob)
  const link = doc.createElement('a')
  link.href = href
  link.download = filename
  link.rel = 'noopener'
  link.style.display = 'none'
  doc.body.appendChild(link)
  link.click()
  link.remove()
  // Revoke later: Safari starts the download asynchronously after click().
  setTimeout(() => urlApi.revokeObjectURL(href), 60_000)
}

/**
 * Hand the backup to the user. On iOS this opens the share sheet (Save to Files / iCloud Drive);
 * elsewhere, or when sharing isn't possible, it downloads the file. navigator.share needs a recent
 * tap: build the blob first (or on a prior tap) and call this straight from the click handler. If the
 * sheet is refused (e.g. the tap expired) it falls back to a download instead of failing.
 */
export async function shareOrDownload(blob: Blob, filename: string, deps: ShareDeps = {}): Promise<ShareResult> {
  const nav = deps.nav ?? (typeof navigator !== 'undefined' ? navigator : undefined)
  const file = new File([blob], filename, { type: blob.type || BACKUP_MIME })
  if (nav && typeof nav.canShare === 'function' && typeof nav.share === 'function' && nav.canShare({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: 'Mirror backup' })
      return { path: 'share', completed: true }
    } catch (err) {
      if (isAbort(err)) return { path: 'share', completed: false }
      // Any other refusal (NotAllowedError, DataError, ...): download instead, but don't vouch for it.
      download(blob, filename, deps)
      return { path: 'download', completed: false, unconfirmed: true }
    }
  }
  // No share sheet to try (desktop browsers): a download is the normal, reliable way there.
  download(blob, filename, deps)
  return { path: 'download', completed: true }
}

export type ImportErrorCode =
  | 'empty'
  | 'not-a-backup'
  | 'wrong-database'
  | 'newer-version'
  | 'truncated'
  | 'corrupt'
  | 'storage'

export type ImportResult =
  | {
      ok: true
      /** Rows restored per table (the secrets table is never touched). */
      counts: Record<string, number>
      total: number
      /** Schema version the file was written with. */
      fileVersion: number
    }
  | { ok: false; code: ImportErrorCode; message: string }

const fail = (code: ImportErrorCode, message: string): ImportResult => ({ ok: false, code, message })

const MESSAGES = {
  empty: 'That file is empty.',
  notBackup: "That file isn't a Mirror backup.",
  wrongDb: "That file is a backup from a different app, so it can't be restored here.",
  newer: 'That backup was made by a newer version of Mirror. Update the app, then try again.',
  truncated: "That backup is incomplete (the file looks cut off). Your current data wasn't changed.",
  corrupt: "That backup is damaged and couldn't be read. Your current data wasn't changed.",
} as const

interface BackupHeader {
  databaseVersion: number
  tables: Array<{ name: string; rowCount: number }>
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * Cheap pre-flight on the file header; never touches the database. Note: peakImportFile reads only the
 * first ~5 KB, so on any real backup the root objects are still "incomplete" (the data array is cut
 * off on purpose). Only the `tables` array must be complete.
 */
async function readHeader(file: Blob, maxVersion: number): Promise<{ header: BackupHeader } | { error: ImportResult }> {
  if (file.size === 0) return { error: fail('empty', MESSAGES.empty) }
  let meta: unknown
  try {
    meta = await peakImportFile(file)
  } catch {
    // Binary data / invalid UTF-8 / JSON syntax errors all land here.
    return { error: fail('not-a-backup', MESSAGES.notBackup) }
  }
  if (!isRecord(meta) || meta.formatName !== 'dexie' || !isRecord(meta.data)) {
    return { error: fail('not-a-backup', MESSAGES.notBackup) }
  }
  const data = meta.data
  if (typeof data.databaseName === 'string' && data.databaseName !== DB_NAME) {
    return { error: fail('wrong-database', MESSAGES.wrongDb) }
  }
  const version = data.databaseVersion
  if (typeof version === 'number' && version > maxVersion) return { error: fail('newer-version', MESSAGES.newer) }
  const rawTables = data.tables
  if (data.databaseName === undefined || version === undefined || !Array.isArray(rawTables) || (rawTables as { incomplete?: boolean }).incomplete) {
    return { error: fail('truncated', MESSAGES.truncated) }
  }
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return { error: fail('not-a-backup', MESSAGES.notBackup) }
  }
  const tables: BackupHeader['tables'] = []
  for (const table of rawTables as unknown[]) {
    if (!isRecord(table) || typeof table.name !== 'string' || typeof table.rowCount !== 'number') {
      return { error: fail('corrupt', MESSAGES.corrupt) }
    }
    tables.push({ name: table.name, rowCount: table.rowCount })
  }
  return { header: { databaseVersion: version, tables } }
}

/** A real backup always ends with the closing `]}}` of the data array, data object and root object. */
async function endsLikeBackup(file: Blob): Promise<boolean> {
  const tail = await file.slice(Math.max(0, file.size - 64)).text()
  return /\]\s*\}\s*\}\s*$/.test(tail)
}

/** The scratch DB must live in the same IndexedDB implementation as the target (matters under test). */
function scratchOptions(db: MirrorDB): DexieOptions | undefined {
  const { indexedDB, IDBKeyRange } = db._options
  return indexedDB && IDBKeyRange ? { indexedDB, IDBKeyRange } : undefined
}

function scratchName(): string {
  return `${SCRATCH_DB_PREFIX}${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

/** Delete leftovers from a restore that was interrupted (tab killed mid-import). Call once at startup. */
export async function purgeStaleRestoreDbs(): Promise<number> {
  try {
    const { default: Dexie } = await import('dexie')
    const names = (await Dexie.getDatabaseNames()).filter((name) => name.startsWith(SCRATCH_DB_PREFIX))
    await Promise.all(names.map((name) => Dexie.delete(name)))
    return names.length
  } catch {
    return 0 // indexedDB.databases() is unavailable on very old browsers; leftovers are harmless
  }
}

/**
 * REPLACE all data with the backup (no merge: auto-increment ids would collide and overwrite
 * unrelated meals). The secrets table is neither read from the file nor modified, so the AI key
 * survives a restore.
 *
 * Safety: the file is first imported into a throwaway database and checked (header, row counts against
 * the header, closing bytes); only a fully intact file reaches the real tables, and those are replaced
 * in ONE transaction. A bad file, or a failure mid-write, therefore leaves existing data untouched.
 * (dexie-export-import's own clearTablesBeforeImport clears outside its transaction, and a truncated
 * file imports "successfully" with fewer rows, so it can't be used directly for a safe replace.)
 *
 * Never throws for bad input; failures come back as `{ ok: false, code, message }`.
 */
export async function importBackup(file: Blob, db: MirrorDB = getDb()): Promise<ImportResult> {
  try {
    await openDb(db)
  } catch (err) {
    return fail('storage', err instanceof Error ? err.message : DB_ERROR_MESSAGES.unknown)
  }
  const head = await readHeader(file, db.verno)
  if ('error' in head) return head.error
  const { header } = head

  if (!(await endsLikeBackup(file))) return fail('truncated', MESSAGES.truncated)

  const scratch = createDb(scratchName(), scratchOptions(db))
  try {
    try {
      await importInto(scratch, file, { acceptNameDiff: true, acceptVersionDiff: true, skipTables: skipSecrets })
    } catch (err) {
      const storage = classifyDbError(err)
      if (storage) return fail('storage', storage.message)
      return fail('corrupt', MESSAGES.corrupt)
    }

    const known = new Set(db.tables.map((table) => table.name))
    const staged = new Map<string, unknown[]>()
    try {
      for (const { name, rowCount } of header.tables) {
        if (isSecretTable(name)) continue
        // A table this build doesn't have: not a file we wrote, and restoring around it would lose data.
        if (!known.has(name)) return fail('corrupt', MESSAGES.corrupt)
        const rows = await scratch.table(name).toArray()
        if (rows.length !== rowCount) return fail('truncated', MESSAGES.truncated)
        // Every Mirror row carries a userId (D8); a row without one would be invisible to every query.
        if (rows.some((row) => !isRecord(row) || typeof row.userId !== 'string')) return fail('corrupt', MESSAGES.corrupt)
        staged.set(name, rows)
      }
    } catch {
      return fail('corrupt', MESSAGES.corrupt)
    }

    const restorable = db.tables.filter((table) => !isSecretTable(table.name))
    // A file from THIS schema version lists every table. A missing one means damage, and restoring it
    // would silently empty that table (older files legitimately predate tables added since).
    if (header.databaseVersion === db.verno && restorable.some((table) => !staged.has(table.name))) {
      return fail('corrupt', MESSAGES.corrupt)
    }
    const counts: Record<string, number> = {}
    try {
      await db.transaction('rw', db.tables, async () => {
        for (const table of restorable) {
          await table.clear()
          const rows = staged.get(table.name) ?? []
          if (rows.length > 0) await table.bulkAdd(rows)
          counts[table.name] = rows.length
        }
      })
    } catch (err) {
      const storage = classifyDbError(err)
      return fail('storage', storage?.message ?? DB_ERROR_MESSAGES.unknown)
    }

    // The device now matches a backup file the user holds, so the nudge restarts from now.
    await markBackedUpOn(db, Date.now())
    const total = Object.values(counts).reduce((sum, n) => sum + n, 0)
    return { ok: true, counts, total, fileVersion: header.databaseVersion }
  } finally {
    try {
      await scratch.delete()
    } catch {
      // A leftover scratch DB is removed by purgeStaleRestoreDbs() at the next start.
    }
  }
}
