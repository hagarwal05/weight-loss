import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { MirrorDB } from '@/db'
import { disposeDb, makeThumb, useOnboardedAppDb } from '@/test/db'
import { loggedDayKeys } from './loggedDays'

let db: MirrorDB
beforeEach(async () => {
  db = await useOnboardedAppDb()
})
afterEach(() => disposeDb(db))

const NOW = Date.now()
const weight = (date: string, userId = 'local') => ({ userId, date, kg: 80, tz: 'UTC', source: 'manual' as const, note: null, createdAt: NOW, updatedAt: NOW })
const meal = (date: string, userId = 'local') => ({
  userId, date, slot: 'lunch' as const, createdAt: NOW, updatedAt: NOW, thumb: makeThumb(),
  items: [{ name: 'Lunch', grams: 300, kcal: 500, protein: 20, carbs: 40, fat: 10 }],
})

describe('loggedDayKeys', () => {
  it('is the union of weigh-in days and meal days, once each, inclusive of both ends', async () => {
    await db.weights.bulkPut([weight('2026-12-01'), weight('2026-12-05'), weight('2026-11-30')])
    await db.meals.bulkAdd([meal('2026-12-05'), meal('2026-12-05'), meal('2026-12-07'), meal('2026-12-10'), meal('2026-12-11')])
    expect((await loggedDayKeys('2026-12-01', '2026-12-10')).sort()).toEqual(['2026-12-01', '2026-12-05', '2026-12-07', '2026-12-10'])
  })

  it("ignores another user's days and returns nothing for an empty range", async () => {
    await db.weights.put(weight('2026-12-02', 'someone-else'))
    await db.meals.add(meal('2026-12-03', 'someone-else'))
    expect(await loggedDayKeys('2026-12-01', '2026-12-31')).toEqual([])
  })

  it('reads index keys, never rows: photo thumbnails stay on disk', async () => {
    await db.meals.add(meal('2026-12-04'))
    const rows: unknown[] = []
    db.meals.hook('reading', (row) => {
      rows.push(row)
      return row
    })
    expect(await loggedDayKeys('2026-12-01', '2026-12-31')).toEqual(['2026-12-04'])
    expect(rows).toHaveLength(0)
  })
})
