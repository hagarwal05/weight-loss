import { z } from 'zod'
import { withDb } from './status'
import { readSettingRow, SETTING_KEYS, writeSettingRow } from './settingsCore'
import { LOCAL_USER, type UserId } from './types'

export { SETTING_KEYS }
export type { SettingKey } from './settingsCore'

/** Cheap guard so a corrupt/foreign backup can't hand a string to code expecting a number. */
function sameShape(value: unknown, template: unknown): boolean {
  if (template === null || value === null) return template === value
  if (Array.isArray(template)) return Array.isArray(value)
  return typeof value === typeof template && !Array.isArray(value)
}

/**
 * Read a setting.
 *  - With a Zod schema: the parsed value, or undefined when unset/invalid. Give the schema
 *    `.default(x)` or `.catch(x)` to always get a value.
 *  - With a plain default: the stored value, or the default when unset or of a different JS type.
 *    A `null` default matches only a stored `null`; use a schema for nullable numbers and strings.
 */
export function getSetting<S extends z.ZodType>(key: string, schema: S, userId?: UserId): Promise<z.output<S> | undefined>
export function getSetting<T>(key: string, fallback: T, userId?: UserId): Promise<T>
export function getSetting(key: string, schemaOrDefault: unknown, userId: UserId = LOCAL_USER): Promise<unknown> {
  return withDb(async (db) => {
    const row = await readSettingRow(db, key, userId)
    if (schemaOrDefault instanceof z.ZodType) {
      const parsed = schemaOrDefault.safeParse(row?.value)
      return parsed.success ? parsed.data : undefined
    }
    return row !== undefined && sameShape(row.value, schemaOrDefault) ? row.value : schemaOrDefault
  })
}

export function setSetting<T>(key: string, value: T, userId: UserId = LOCAL_USER): Promise<void> {
  return withDb((db) => writeSettingRow(db, key, value, userId))
}

export function deleteSetting(key: string, userId: UserId = LOCAL_USER): Promise<void> {
  return withDb((db) => db.settings.delete([userId, key]))
}

export const settingsRepo = { getSetting, setSetting, deleteSetting }
