import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { disposeDb, useFreshAppDb } from '@/test/db'
import type { MirrorDB } from './schema'
import { weightRepo } from './weightRepo'

let db: MirrorDB
beforeEach(async () => {
  db = await useFreshAppDb()
})
afterEach(async () => {
  vi.useRealTimers()
  await disposeDb(db)
})

const dates = (rows: { date: string }[]) => rows.map((r) => r.date)

describe('weightRepo.upsert', () => {
  it('creates a row stamped with the user, zone, source and timestamps', async () => {
    const entry = await weightRepo.upsert({ date: '2026-03-01', kg: 82.45, tz: 'America/New_York' })
    expect(entry).toMatchObject({ userId: 'local', date: '2026-03-01', kg: 82.45, tz: 'America/New_York', source: 'manual', note: null })
    expect(entry.createdAt).toBe(entry.updatedAt)
    expect(await weightRepo.getByDay('2026-03-01')).toEqual(entry)
  })

  it('defaults the zone to the device zone', async () => {
    const entry = await weightRepo.upsert({ date: '2026-03-01', kg: 80 })
    expect(entry.tz).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone)
  })

  it('overwrites the same day (one row per day) while keeping createdAt, zone, source and note', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(1_000)
    await weightRepo.upsert({ date: '2026-03-01', kg: 82, tz: 'Europe/Paris', source: 'import', note: 'morning' })
    vi.setSystemTime(5_000)
    const again = await weightRepo.upsert({ date: '2026-03-01', kg: 81.3 })
    expect(again).toMatchObject({ kg: 81.3, tz: 'Europe/Paris', source: 'import', note: 'morning', createdAt: 1_000, updatedAt: 5_000 })
    expect(await weightRepo.count()).toBe(1)
    expect((await weightRepo.getByDay('2026-03-01'))?.kg).toBe(81.3)
  })

  it('lets a re-weigh clear the note with null', async () => {
    await weightRepo.upsert({ date: '2026-03-01', kg: 82, note: 'x' })
    const again = await weightRepo.upsert({ date: '2026-03-01', kg: 82, note: null })
    expect(again.note).toBeNull()
  })

  it('keeps full precision (no rounding to display units)', async () => {
    const kg = 72.123456789
    await weightRepo.upsert({ date: '2026-03-01', kg })
    expect((await weightRepo.getByDay('2026-03-01'))?.kg).toBe(kg)
  })

  it.each([
    ['2026-3-1', 80],
    ['2026-02-30', 80],
    ['tomorrow', 80],
    ['2026-03-01', 0],
    ['2026-03-01', -5],
    ['2026-03-01', Number.NaN],
    ['2026-03-01', Number.POSITIVE_INFINITY],
    ['2026-03-01', 701],
  ])('rejects invalid input date=%s kg=%s', async (date, kg) => {
    await expect(weightRepo.upsert({ date, kg })).rejects.toThrow(RangeError)
    expect(await weightRepo.count()).toBe(0)
  })
})

describe('weightRepo queries', () => {
  beforeEach(async () => {
    for (const date of ['2025-12-30', '2025-12-31', '2026-01-01', '2026-01-31', '2026-02-01', '2026-02-28', '2026-03-01']) {
      await weightRepo.upsert({ date, kg: 80, tz: 'UTC' })
    }
  })

  it('range is inclusive on both ends', async () => {
    expect(dates(await weightRepo.range('2026-01-01', '2026-01-31'))).toEqual(['2026-01-01', '2026-01-31'])
  })

  it('range crosses a year boundary in ascending order', async () => {
    expect(dates(await weightRepo.range('2025-12-31', '2026-01-01'))).toEqual(['2025-12-31', '2026-01-01'])
    expect(dates(await weightRepo.range('2025-12-01', '2026-01-15'))).toEqual(['2025-12-30', '2025-12-31', '2026-01-01'])
  })

  it('range crosses month boundaries, including February', async () => {
    expect(dates(await weightRepo.range('2026-01-31', '2026-02-01'))).toEqual(['2026-01-31', '2026-02-01'])
    expect(dates(await weightRepo.range('2026-02-01', '2026-03-01'))).toEqual(['2026-02-01', '2026-02-28', '2026-03-01'])
  })

  it('range over an empty span or reversed bounds is empty', async () => {
    expect(await weightRepo.range('2026-02-02', '2026-02-27')).toEqual([])
    expect(await weightRepo.range('2026-03-01', '2026-01-01')).toEqual([])
  })

  it('range validates its bounds', async () => {
    await expect(weightRepo.range('2026-1-1', '2026-02-01')).rejects.toThrow(RangeError)
    await expect(weightRepo.range('2026-01-01', 'x')).rejects.toThrow(RangeError)
  })

  it('listAll is ascending regardless of insertion order', async () => {
    await weightRepo.upsert({ date: '2024-06-15', kg: 90 })
    const all = dates(await weightRepo.listAll())
    expect(all).toEqual([...all].sort())
    expect(all[0]).toBe('2024-06-15')
    expect(all).toHaveLength(8)
  })

  it('latest returns the newest day, or undefined when empty', async () => {
    expect((await weightRepo.latest())?.date).toBe('2026-03-01')
    expect(await weightRepo.latest('nobody')).toBeUndefined()
  })

  it('count only counts this user', async () => {
    expect(await weightRepo.count()).toBe(7)
    await weightRepo.upsert({ date: '2026-03-01', kg: 60 }, 'u2')
    expect(await weightRepo.count()).toBe(7)
    expect(await weightRepo.count('u2')).toBe(1)
  })
})

describe('weightRepo.delete / restore', () => {
  it('returns the removed row and restore puts the identical row back', async () => {
    const entry = await weightRepo.upsert({ date: '2026-03-01', kg: 80, note: 'n' })
    const removed = await weightRepo.delete('2026-03-01')
    expect(removed).toEqual(entry)
    expect(await weightRepo.getByDay('2026-03-01')).toBeUndefined()
    await weightRepo.restore(removed!)
    expect(await weightRepo.getByDay('2026-03-01')).toMatchObject({ kg: 80, note: 'n', createdAt: entry.createdAt })
  })

  it('deleting a missing day is a no-op returning undefined', async () => {
    expect(await weightRepo.delete('2026-03-01')).toBeUndefined()
  })

  it("never deletes another user's row", async () => {
    await weightRepo.upsert({ date: '2026-03-01', kg: 60 }, 'u2')
    expect(await weightRepo.delete('2026-03-01')).toBeUndefined()
    expect((await weightRepo.getByDay('2026-03-01', 'u2'))?.kg).toBe(60)
  })
})
