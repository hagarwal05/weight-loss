import type { MirrorDB } from './schema'
import { withDb } from './status'
import {
  entriesSinceBackupSchema,
  lastBackupAtSchema,
  readSettingRow,
  SETTING_KEYS,
  writeSettingRow,
} from './settingsCore'
import { LOCAL_USER, type UserId } from './types'

/** First-backup nudge waits until there is something worth saving. */
export const MIN_ENTRIES_FOR_FIRST_BACKUP = 3
export const BACKUP_MAX_AGE_DAYS = 7
export const BACKUP_MAX_NEW_ENTRIES = 20

const DAY_MS = 24 * 60 * 60 * 1000

export type BackupNudgeReason = 'never' | 'age' | 'entries'

export interface BackupNudge {
  due: boolean
  /** Which rule fired when `due`; otherwise the state the user is in ('never' vs 'age'). */
  reason: BackupNudgeReason
  /** Whole days since the last backup; absent when there has never been one. */
  daysSince?: number
}

/**
 * Count newly created entries (a new weigh-in day or a new meal) toward the backup nudge. Called by
 * the repos inside their own transactions so the counter can't drift; exported for other flows.
 */
export async function bumpEntryCounter(db: MirrorDB, userId: UserId, count: number): Promise<void> {
  if (count <= 0) return
  const row = await readSettingRow(db, SETTING_KEYS.entriesSinceBackup, userId)
  const current = entriesSinceBackupSchema.parse(row?.value)
  await writeSettingRow(db, SETTING_KEYS.entriesSinceBackup, current + count, userId)
}

/**
 * Count entries created outside the repos. weightRepo.upsert (new day), mealRepo.add and
 * mealRepo.copyDay already call the counter themselves, so don't call this for those.
 */
export function noteEntryAdded(count = 1, userId: UserId = LOCAL_USER): Promise<void> {
  return withDb((db) => db.transaction('rw', db.settings, () => bumpEntryCounter(db, userId, count)))
}

/** Record a completed backup: stamps the time and zeroes the new-entries counter. */
export async function markBackedUpOn(db: MirrorDB, now: number, userId: UserId = LOCAL_USER): Promise<void> {
  await db.transaction('rw', db.settings, async () => {
    await writeSettingRow(db, SETTING_KEYS.lastBackupAt, now, userId)
    await writeSettingRow(db, SETTING_KEYS.entriesSinceBackup, 0, userId)
  })
}

export function markBackedUp(now: number = Date.now(), userId: UserId = LOCAL_USER): Promise<void> {
  return withDb((db) => markBackedUpOn(db, now, userId))
}

/** Pure rule behind backupNudge(), exported for tests and for UI previews. */
export function evaluateNudge(lastBackupAt: number | null, entriesSince: number, now: number): BackupNudge {
  if (lastBackupAt === null) {
    return { due: entriesSince >= MIN_ENTRIES_FOR_FIRST_BACKUP, reason: 'never' }
  }
  const daysSince = Math.max(0, Math.floor((now - lastBackupAt) / DAY_MS))
  if (daysSince >= BACKUP_MAX_AGE_DAYS) return { due: true, reason: 'age', daysSince }
  if (entriesSince >= BACKUP_MAX_NEW_ENTRIES) return { due: true, reason: 'entries', daysSince }
  return { due: false, reason: 'age', daysSince }
}

export async function backupNudgeOn(db: MirrorDB, now: number, userId: UserId = LOCAL_USER): Promise<BackupNudge> {
  const [last, entries] = await Promise.all([
    readSettingRow(db, SETTING_KEYS.lastBackupAt, userId),
    readSettingRow(db, SETTING_KEYS.entriesSinceBackup, userId),
  ])
  return evaluateNudge(lastBackupAtSchema.parse(last?.value), entriesSinceBackupSchema.parse(entries?.value), now)
}

/**
 * Should the UI nudge for a backup? Due when there is no backup yet but at least
 * MIN_ENTRIES_FOR_FIRST_BACKUP entries exist, or the last backup is >= 7 days old, or >= 20 entries
 * were added since (REPORT §17.4 D2). The age rule wins when both fire.
 */
export function backupNudge(now: number = Date.now(), userId: UserId = LOCAL_USER): Promise<BackupNudge> {
  return withDb((db) => backupNudgeOn(db, now, userId))
}

