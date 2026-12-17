import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { disposeDb, installJsdomBlobPolyfill, makeThumb, useFreshAppDb } from '@/test/db'
import { avatarRepo } from './avatarRepo'
import { foodRepo } from './foodRepo'
import { goalRepo } from './goalRepo'
import { mealRepo } from './mealRepo'
import { profileRepo } from './profileRepo'
import { savedMealRepo } from './savedMealRepo'
import type { MirrorDB } from './schema'
import { secretsStore } from './secretsStore'
import { setSetting } from './settingsRepo'
import { weightRepo } from './weightRepo'
import { wipeAllData } from './wipe'

installJsdomBlobPolyfill()

let db: MirrorDB
beforeEach(async () => {
  db = await useFreshAppDb()
})
afterEach(async () => {
  vi.restoreAllMocks()
  await disposeDb(db)
})

const item = { name: 'x', grams: 1, kcal: 1, protein: 0, carbs: 0, fat: 0 }

async function populate(userId: string) {
  await profileRepo.save({ heightCm: 170 }, userId)
  await weightRepo.upsert({ date: '2026-03-01', kg: 80 }, userId)
  await goalRepo.setActiveGoal({ targetKg: 70, startKg: 80, startDate: '2026-03-01' }, userId)
  await foodRepo.create({ name: 'Rice', per100g: { kcal: 1, protein: 1, carbs: 1, fat: 1 } }, userId)
  await savedMealRepo.create({ name: 'Usual', items: [item] }, userId)
  await mealRepo.add({ date: '2026-03-01', slot: 'lunch', items: [item], thumb: makeThumb() }, userId)
  await avatarRepo.save({ look: { skinTone: 'tan' } }, userId)
  await setSetting('theme', 'dark', userId)
}

describe('wipeAllData', () => {
  it('empties every table for every user, secrets included', async () => {
    await populate('local')
    await populate('u2')
    await secretsStore.set('ai-key-wrap', new Uint8Array([1, 2, 3]).buffer)
    for (const table of db.tables) expect(await table.count(), table.name).toBeGreaterThan(0)

    await wipeAllData()

    for (const table of db.tables) expect(await table.count(), table.name).toBe(0)
    expect(await secretsStore.get('ai-key-wrap')).toBeUndefined()
  })

  it('leaves a working database: the app can write again, auto-increment ids included', async () => {
    await populate('local')
    await wipeAllData()
    expect(db.isOpen()).toBe(true)
    const meal = await mealRepo.add({ date: '2026-03-02', slot: 'lunch', items: [item] })
    expect(await mealRepo.forDay('2026-03-02')).toHaveLength(1)
    expect(meal.id).toBeTypeOf('number')
    expect(await profileRepo.get()).toBeUndefined()
  })

  it('is idempotent on an empty database', async () => {
    await wipeAllData()
    await wipeAllData()
    for (const table of db.tables) expect(await table.count()).toBe(0)
  })

  it('accepts an explicit database handle', async () => {
    await populate('local')
    await wipeAllData(db)
    expect(await weightRepo.count()).toBe(0)
  })

  it('is all-or-nothing: a failure part-way leaves every table as it was', async () => {
    await populate('local')
    await secretsStore.set('ai-key-wrap', 'wrapped')
    // db.tables yields different Table instances than db.secrets, so patch the shared prototype.
    const tableProto = Object.getPrototypeOf(db.secrets) as { clear(this: { name: string }): Promise<void> }
    const realClear = tableProto.clear
    vi.spyOn(tableProto, 'clear').mockImplementation(function (this: { name: string }) {
      return this.name === 'secrets' ? Promise.reject(new Error('disk error')) : realClear.call(this)
    })
    await expect(wipeAllData()).rejects.toThrow('disk error')
    vi.restoreAllMocks()
    expect(await weightRepo.count()).toBe(1)
    expect(await mealRepo.count()).toBe(1)
    expect(await secretsStore.get('ai-key-wrap')).toBe('wrapped')
  })
})
