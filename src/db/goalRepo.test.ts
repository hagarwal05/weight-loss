import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { disposeDb, useFreshAppDb } from '@/test/db'
import { goalRepo } from './goalRepo'
import type { MirrorDB } from './schema'

let db: MirrorDB
beforeEach(async () => {
  db = await useFreshAppDb()
})
afterEach(async () => {
  vi.useRealTimers()
  await disposeDb(db)
})

const goal = (targetKg: number, startKg = 90) => ({ targetKg, startKg, startDate: '2026-01-01' })

describe('goalRepo', () => {
  it('has no active goal until one is set', async () => {
    expect(await goalRepo.getActiveGoal()).toBeUndefined()
    expect(await goalRepo.history()).toEqual([])
  })

  it('creates an active goal with the user, timestamps and a null deadline by default', async () => {
    const created = await goalRepo.setActiveGoal(goal(75))
    expect(created).toMatchObject({ userId: 'local', targetKg: 75, startKg: 90, startDate: '2026-01-01', targetDate: null, active: true })
    expect(created.id).toBeTypeOf('number')
    expect(created.updatedAt).toBe(created.createdAt)
    expect(await goalRepo.getActiveGoal()).toEqual(created)
  })

  it('stores the optional target date', async () => {
    const created = await goalRepo.setActiveGoal({ ...goal(75), targetDate: '2026-06-30' })
    expect(created.targetDate).toBe('2026-06-30')
  })

  it('replaces the previous goal: exactly one active, old one kept as inactive history', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(1_000)
    const first = await goalRepo.setActiveGoal(goal(80))
    vi.setSystemTime(2_000)
    const second = await goalRepo.setActiveGoal(goal(72))
    const all = await db.goals.toArray()
    expect(all.filter((g) => g.active)).toHaveLength(1)
    expect(all.find((g) => g.active)?.id).toBe(second.id)
    expect((await goalRepo.getActiveGoal())?.targetKg).toBe(72)
    const old = await db.goals.get(first.id!)
    expect(old).toMatchObject({ active: false, targetKg: 80, createdAt: 1_000, updatedAt: 2_000 })
    expect((await goalRepo.history()).map((g) => g.targetKg)).toEqual([72, 80])
  })

  it('heals a database that already holds several active goals', async () => {
    await db.goals.bulkAdd([
      { userId: 'local', targetKg: 1, startKg: 9, startDate: '2026-01-01', targetDate: null, active: true, createdAt: 10 },
      { userId: 'local', targetKg: 2, startKg: 9, startDate: '2026-01-01', targetDate: null, active: true, createdAt: 20 },
    ])
    expect((await goalRepo.getActiveGoal())?.targetKg).toBe(2)
    await goalRepo.setActiveGoal(goal(70))
    expect((await db.goals.toArray()).filter((g) => g.active)).toHaveLength(1)
  })

  it('is atomic: a failing write rolls the deactivation back so the old goal stays active', async () => {
    const first = await goalRepo.setActiveGoal(goal(80))
    const add = vi.spyOn(db.goals, 'add').mockRejectedValueOnce(new Error('disk full'))
    await expect(goalRepo.setActiveGoal(goal(70))).rejects.toThrow('disk full')
    add.mockRestore()
    const goals = await db.goals.toArray()
    expect(goals).toHaveLength(1)
    expect(goals[0]).toMatchObject({ id: first.id, active: true, targetKg: 80 })
    expect((await goalRepo.getActiveGoal())?.id).toBe(first.id)
  })

  it('validates before touching anything', async () => {
    const first = await goalRepo.setActiveGoal(goal(80))
    await expect(goalRepo.setActiveGoal({ ...goal(0), targetKg: 0 })).rejects.toThrow(RangeError)
    await expect(goalRepo.setActiveGoal({ ...goal(70), startDate: 'soon' })).rejects.toThrow(RangeError)
    await expect(goalRepo.setActiveGoal({ ...goal(70), targetDate: '2026-13-01' })).rejects.toThrow(RangeError)
    expect((await goalRepo.getActiveGoal())?.id).toBe(first.id)
  })

  it('deactivate clears the active goal but keeps history', async () => {
    await goalRepo.setActiveGoal(goal(80))
    expect(await goalRepo.deactivate()).toBe(1)
    expect(await goalRepo.getActiveGoal()).toBeUndefined()
    expect(await goalRepo.history()).toHaveLength(1)
    expect(await goalRepo.deactivate()).toBe(0)
  })

  it("replacing one user's goal does not touch another user's", async () => {
    await goalRepo.setActiveGoal(goal(80), 'u2')
    await goalRepo.setActiveGoal(goal(70))
    await goalRepo.setActiveGoal(goal(65))
    expect((await goalRepo.getActiveGoal('u2'))?.targetKg).toBe(80)
    expect((await goalRepo.getActiveGoal())?.targetKg).toBe(65)
    expect(await goalRepo.history('u2')).toHaveLength(1)
    expect(await goalRepo.history()).toHaveLength(2)
  })
})
