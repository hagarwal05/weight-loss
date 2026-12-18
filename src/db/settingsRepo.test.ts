import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { disposeDb, useFreshAppDb } from '@/test/db'
import type { MirrorDB } from './schema'
import { deleteSetting, getSetting, SETTING_KEYS, setSetting, settingsRepo } from './settingsRepo'

let db: MirrorDB
beforeEach(async () => {
  db = await useFreshAppDb()
})
afterEach(async () => {
  await disposeDb(db)
})

describe('SETTING_KEYS', () => {
  it('has the documented keys with identical names and values', () => {
    expect(SETTING_KEYS).toMatchObject({
      avatarState: 'avatarState',
      lastBackupAt: 'lastBackupAt',
      entriesSinceBackup: 'entriesSinceBackup',
      onboardingDone: 'onboardingDone',
      aiConfig: 'aiConfig',
      streakFreezes: 'streakFreezes',
    })
  })
})

describe('getSetting / setSetting', () => {
  it('returns the default when unset, and the stored value once set', async () => {
    expect(await getSetting(SETTING_KEYS.onboardingDone, false)).toBe(false)
    await setSetting(SETTING_KEYS.onboardingDone, true)
    expect(await getSetting(SETTING_KEYS.onboardingDone, false)).toBe(true)
    expect(await db.settings.get(['local', 'onboardingDone'])).toMatchObject({ userId: 'local', key: 'onboardingDone', value: true })
  })

  it('overwrites in place (one row per key) and bumps updatedAt', async () => {
    await setSetting('theme', 'light')
    const first = (await db.settings.get(['local', 'theme']))!.updatedAt
    await new Promise((r) => setTimeout(r, 3))
    await setSetting('theme', 'dark')
    expect(await db.settings.count()).toBe(1)
    expect((await db.settings.get(['local', 'theme']))!.updatedAt).toBeGreaterThan(first)
    expect(await getSetting('theme', 'light')).toBe('dark')
  })

  it('falls back to the default when the stored value has a different JS type', async () => {
    await setSetting('streakFreezes', 'two')
    expect(await getSetting('streakFreezes', 1)).toBe(1)
    await setSetting('list', { not: 'an array' })
    expect(await getSetting<string[]>('list', [])).toEqual([])
    await setSetting('obj', ['an array'])
    expect(await getSetting('obj', { a: 1 })).toEqual({ a: 1 })
    await setSetting('nullable', null)
    expect(await getSetting<string | null>('nullable', null)).toBeNull()
    expect(await getSetting('nullable', 'x')).toBe('x')
    // The documented pitfall: a null default can't match a stored number, so a schema is the way to read one.
    await setSetting('stamp', 1234)
    expect(await getSetting<number | null>('stamp', null)).toBeNull()
    expect(await getSetting('stamp', z.number().nullable().catch(null))).toBe(1234)
  })

  it('round-trips structured values', async () => {
    const config = { provider: 'gemini', model: 'gemini-3.5-flash-lite', baseUrl: null }
    await setSetting(SETTING_KEYS.aiConfig, config)
    expect(await getSetting(SETTING_KEYS.aiConfig, {})).toEqual(config)
  })

  it('parses with a Zod schema; invalid or unset gives undefined, catch/default give a value', async () => {
    const schema = z.object({ provider: z.string() })
    expect(await getSetting('aiConfig', schema)).toBeUndefined()
    await setSetting('aiConfig', { provider: 'groq' })
    expect(await getSetting('aiConfig', schema)).toEqual({ provider: 'groq' })
    await setSetting('aiConfig', { provider: 7 })
    expect(await getSetting('aiConfig', schema)).toBeUndefined()
    expect(await getSetting('aiConfig', schema.catch({ provider: 'gemini' }))).toEqual({ provider: 'gemini' })
    expect(await getSetting('missing', z.number().default(5))).toBe(5)
  })

  it('refuses undefined values and empty keys without writing', async () => {
    await expect(setSetting('x', undefined)).rejects.toThrow(TypeError)
    await expect(setSetting('', 1)).rejects.toThrow(TypeError)
    expect(await db.settings.count()).toBe(0)
  })

  it('deleteSetting removes just that key', async () => {
    await setSetting('a', 1)
    await setSetting('b', 2)
    await deleteSetting('a')
    expect(await getSetting('a', 0)).toBe(0)
    expect(await getSetting('b', 0)).toBe(2)
    await deleteSetting('never-existed')
  })

  it('scopes settings by user', async () => {
    await setSetting('theme', 'dark')
    await setSetting('theme', 'light', 'u2')
    expect(await getSetting('theme', '')).toBe('dark')
    expect(await getSetting('theme', '', 'u2')).toBe('light')
    await deleteSetting('theme', 'u2')
    expect(await getSetting('theme', '')).toBe('dark')
  })

  it('exposes the same functions on settingsRepo', () => {
    expect(settingsRepo.getSetting).toBe(getSetting)
    expect(settingsRepo.setSetting).toBe(setSetting)
    expect(settingsRepo.deleteSetting).toBe(deleteSetting)
  })
})
