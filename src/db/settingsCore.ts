import { z } from 'zod'
import type { MirrorDB } from './schema'
import { LOCAL_USER, type SettingRow, type UserId } from './types'

/**
 * Well-known setting keys. Settings are INCLUDED in backups, so never put secrets here: the AI key
 * lives in the `secrets` table (src/ai/keyVault.ts). `aiConfig` holds only provider/model/base URL.
 */
export const SETTING_KEYS = {
  avatarState: 'avatarState',
  lastBackupAt: 'lastBackupAt',
  entriesSinceBackup: 'entriesSinceBackup',
  onboardingDone: 'onboardingDone',
  aiConfig: 'aiConfig',
  streakFreezes: 'streakFreezes',
  theme: 'theme',
  reduceMotion: 'reduceMotion',
} as const

export type SettingKey = (typeof SETTING_KEYS)[keyof typeof SETTING_KEYS]

/** Epoch ms of the last backup the user completed; null/absent = never. */
export const lastBackupAtSchema = z.number().finite().nonnegative().nullable().catch(null)
export const entriesSinceBackupSchema = z.number().int().nonnegative().catch(0)

export async function readSettingRow(db: MirrorDB, key: string, userId: UserId = LOCAL_USER): Promise<SettingRow | undefined> {
  return db.settings.get([userId, key])
}

export async function writeSettingRow(db: MirrorDB, key: string, value: unknown, userId: UserId = LOCAL_USER): Promise<void> {
  if (typeof key !== 'string' || key === '') throw new TypeError('setting key must be a non-empty string')
  if (value === undefined) throw new TypeError(`setting "${key}" cannot be undefined; use deleteSetting to remove it`)
  await db.settings.put({ userId, key, value, updatedAt: Date.now() })
}
