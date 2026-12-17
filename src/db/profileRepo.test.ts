import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { disposeDb, useFreshAppDb } from '@/test/db'
import type { MirrorDB } from './schema'
import { defaultProfile, profileRepo } from './profileRepo'

let db: MirrorDB
beforeEach(async () => {
  db = await useFreshAppDb()
})
afterEach(async () => {
  vi.useRealTimers()
  await disposeDb(db)
})

describe('defaultProfile', () => {
  it('uses the REPORT 9.3 defaults and the local user', () => {
    expect(defaultProfile(170, undefined, 5)).toEqual({
      userId: 'local',
      displayName: null,
      heightCm: 170,
      sex: null,
      birthYear: null,
      pal: 1.55,
      unitsPref: 'metric',
      ethnicityCutoffs: false,
      dayCutoffHour: 3,
      adultConfirmed: false,
      createdAt: 5,
      updatedAt: 5,
    })
  })
})

describe('profileRepo', () => {
  it('is undefined before the first save', async () => {
    expect(await profileRepo.get()).toBeUndefined()
  })

  it('creates the row with defaults for everything not given', async () => {
    const saved = await profileRepo.save({ heightCm: 180.5, sex: 'male' })
    expect(saved).toMatchObject({ userId: 'local', heightCm: 180.5, sex: 'male', pal: 1.55, dayCutoffHour: 3 })
    expect(await profileRepo.get()).toEqual(saved)
  })

  it('requires heightCm on the first save', async () => {
    await expect(profileRepo.save({ sex: 'female' })).rejects.toThrow(/heightCm is required/)
    expect(await db.profiles.count()).toBe(0)
  })

  it('merges later saves, keeps createdAt and bumps updatedAt', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(1_000)
    const first = await profileRepo.save({ heightCm: 170, displayName: 'Ana' })
    vi.setSystemTime(2_000)
    const second = await profileRepo.save({ pal: 1.725, unitsPref: 'imperial' })
    expect(second).toMatchObject({ heightCm: 170, displayName: 'Ana', pal: 1.725, unitsPref: 'imperial', createdAt: 1_000, updatedAt: 2_000 })
    expect(first.updatedAt).toBe(1_000)
    expect(await db.profiles.count()).toBe(1)
  })

  it('treats undefined fields as "leave alone" but null as "clear"', async () => {
    await profileRepo.save({ heightCm: 170, displayName: 'Ana', birthYear: 1990 })
    const next = await profileRepo.save({ displayName: undefined, birthYear: null })
    expect(next.displayName).toBe('Ana')
    expect(next.birthYear).toBeNull()
  })

  it('never lets a patch change the owner', async () => {
    const saved = await profileRepo.save({ heightCm: 170, userId: 'someone-else' } as never)
    expect(saved.userId).toBe('local')
  })

  it.each([
    [{ heightCm: 20 }, /heightCm/],
    [{ heightCm: 300 }, /heightCm/],
    [{ heightCm: Number.NaN }, /heightCm/],
    [{ heightCm: 170, pal: 0.5 }, /pal/],
    [{ heightCm: 170, pal: 3.5 }, /pal/],
    [{ heightCm: 170, dayCutoffHour: 3.5 }, /dayCutoffHour/],
    [{ heightCm: 170, dayCutoffHour: 13 }, /dayCutoffHour/],
    [{ heightCm: 170, birthYear: 1850 }, /birthYear/],
  ])('rejects invalid input %j', async (input, message) => {
    await expect(profileRepo.save(input)).rejects.toThrow(message)
    expect(await db.profiles.count()).toBe(0)
  })

  it('a rejected patch leaves the stored row untouched', async () => {
    const before = await profileRepo.save({ heightCm: 170 })
    await expect(profileRepo.save({ heightCm: 5 })).rejects.toThrow()
    expect(await profileRepo.get()).toEqual(before)
  })

  it('keeps one profile per user', async () => {
    await profileRepo.save({ heightCm: 170, displayName: 'Local' })
    await profileRepo.save({ heightCm: 160, displayName: 'Other' }, 'u2')
    expect((await profileRepo.get())?.displayName).toBe('Local')
    expect((await profileRepo.get('u2'))?.displayName).toBe('Other')
    expect((await profileRepo.get('u2'))?.userId).toBe('u2')
  })
})
