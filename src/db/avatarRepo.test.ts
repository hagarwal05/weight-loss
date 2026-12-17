import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_AVATAR_CONFIG } from '@/avatar/config'
import { disposeDb, useFreshAppDb } from '@/test/db'
import { avatarRepo } from './avatarRepo'
import type { MirrorDB } from './schema'

let db: MirrorDB
beforeEach(async () => {
  db = await useFreshAppDb()
})
afterEach(async () => {
  await disposeDb(db)
})

describe('avatarRepo', () => {
  it('returns the defaults when nothing is stored, without writing a row', async () => {
    expect(await avatarRepo.get()).toEqual(DEFAULT_AVATAR_CONFIG)
    expect(await db.avatar.count()).toBe(0)
  })

  it('save normalises, stores one row per user and get returns it', async () => {
    const saved = await avatarRepo.save({ look: { skinTone: 'tan', hairStyle: 'long' }, settings: { expressionMode: 'gentle' } })
    expect(saved.look).toMatchObject({ skinTone: 'tan', hairStyle: 'long', hairColor: DEFAULT_AVATAR_CONFIG.look.hairColor })
    expect(saved.settings).toMatchObject({ expressionMode: 'gentle', healthStyle: 'vitality' })
    expect(await avatarRepo.get()).toEqual(saved)
    await avatarRepo.save({ look: { skinTone: 'pale' } })
    expect(await db.avatar.count()).toBe(1)
    expect((await db.avatar.get('local'))?.updatedAt).toBeTypeOf('number')
  })

  it('never lets an invalid value reach disk (enums fall back to defaults)', async () => {
    await avatarRepo.save({ look: { bodyBase: 'banana' }, settings: { bodyChanges: 'sideways', showBmi: 'yes' } })
    const row = await db.avatar.get('local')
    expect(row?.config.look.bodyBase).toBe('belly-forward')
    expect(row?.config.settings).toMatchObject({ bodyChanges: 'on', showBmi: true })
  })

  it('get repairs a row written by an older build or a hand-edited backup', async () => {
    await db.avatar.put({ userId: 'local', updatedAt: 1, config: { look: { skinTone: 'olive', hat: 123 }, settings: null } as never })
    const config = await avatarRepo.get()
    expect(config.look.skinTone).toBe('olive')
    expect(config.look.hat).toBe('none')
    expect(config.settings).toEqual(DEFAULT_AVATAR_CONFIG.settings)
    await db.avatar.put({ userId: 'local', updatedAt: 2, config: 'garbage' as never })
    expect(await avatarRepo.get()).toEqual(DEFAULT_AVATAR_CONFIG)
  })

  it('patch merges over the stored look and settings', async () => {
    await avatarRepo.save({ look: { skinTone: 'tan', hairStyle: 'long' }, settings: { showBmi: false } })
    const next = await avatarRepo.patch({ look: { hairStyle: 'short' }, settings: { expressionMode: 'gentle' } })
    expect(next.look).toMatchObject({ skinTone: 'tan', hairStyle: 'short' })
    expect(next.settings).toMatchObject({ showBmi: false, expressionMode: 'gentle' })
    expect(await avatarRepo.get()).toEqual(next)
  })

  it('patch on an empty database starts from the defaults', async () => {
    const next = await avatarRepo.patch({ settings: { healthStyle: 'literal' } })
    expect(next.settings.healthStyle).toBe('literal')
    expect(next.look).toEqual(DEFAULT_AVATAR_CONFIG.look)
  })

  it('keeps one config per user', async () => {
    await avatarRepo.save({ look: { skinTone: 'tan' } })
    await avatarRepo.save({ look: { skinTone: 'pale' } }, 'u2')
    expect((await avatarRepo.get()).look.skinTone).toBe('tan')
    expect((await avatarRepo.get('u2')).look.skinTone).toBe('pale')
    expect((await db.avatar.get('u2'))?.userId).toBe('u2')
  })
})
