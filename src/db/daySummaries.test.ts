import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { disposeDb, useFreshAppDb } from '@/test/db'
import { daySummaries } from './daySummaries'
import { mealRepo } from './mealRepo'
import type { MirrorDB } from './schema'
import type { MealItem } from './types'
import { weightRepo } from './weightRepo'

let db: MirrorDB
beforeEach(async () => {
  db = await useFreshAppDb()
})
afterEach(async () => {
  await disposeDb(db)
})

const item = (kcal: number): MealItem => ({ name: 'x', grams: 100, kcal, protein: 0, carbs: 0, fat: 0 })

describe('daySummaries', () => {
  it('has one zeroed entry per day in the range, including empty days', async () => {
    const result = await daySummaries('2026-02-27', '2026-03-02')
    expect(Object.keys(result)).toEqual(['2026-02-27', '2026-02-28', '2026-03-01', '2026-03-02'])
    expect(result['2026-02-28']).toEqual({ date: '2026-02-28', kcal: 0, mealCount: 0, hasWeight: false, weightKg: null })
  })

  it('totals kcal across every meal and item of a day', async () => {
    await mealRepo.add({ date: '2026-03-01', slot: 'breakfast', items: [item(150), item(50.5)] })
    await mealRepo.add({ date: '2026-03-01', slot: 'dinner', items: [item(600)] })
    await mealRepo.add({ date: '2026-03-02', slot: 'lunch', items: [item(300)] })
    const result = await daySummaries('2026-03-01', '2026-03-03')
    expect(result['2026-03-01']).toMatchObject({ kcal: 800.5, mealCount: 2 })
    expect(result['2026-03-02']).toMatchObject({ kcal: 300, mealCount: 1 })
    expect(result['2026-03-03']).toMatchObject({ kcal: 0, mealCount: 0 })
  })

  it('flags days with a weigh-in and carries the raw kg', async () => {
    await weightRepo.upsert({ date: '2026-03-02', kg: 80.25 })
    const result = await daySummaries('2026-03-01', '2026-03-03')
    expect(result['2026-03-02']).toMatchObject({ hasWeight: true, weightKg: 80.25 })
    expect(result['2026-03-01']).toMatchObject({ hasWeight: false, weightKg: null })
  })

  it('a day can have a weigh-in without meals and meals without a weigh-in', async () => {
    await weightRepo.upsert({ date: '2026-03-01', kg: 80 })
    await mealRepo.add({ date: '2026-03-02', slot: 'lunch', items: [item(100)] })
    const result = await daySummaries('2026-03-01', '2026-03-02')
    expect(result['2026-03-01']).toMatchObject({ hasWeight: true, kcal: 0 })
    expect(result['2026-03-02']).toMatchObject({ hasWeight: false, kcal: 100 })
  })

  it('ignores data outside the range and crosses year boundaries', async () => {
    await mealRepo.add({ date: '2025-12-30', slot: 'lunch', items: [item(1)] })
    await mealRepo.add({ date: '2025-12-31', slot: 'lunch', items: [item(10)] })
    await mealRepo.add({ date: '2026-01-01', slot: 'lunch', items: [item(100)] })
    await mealRepo.add({ date: '2026-01-02', slot: 'lunch', items: [item(1000)] })
    const result = await daySummaries('2025-12-31', '2026-01-01')
    expect(Object.keys(result)).toEqual(['2025-12-31', '2026-01-01'])
    expect(result['2025-12-31']?.kcal).toBe(10)
    expect(result['2026-01-01']?.kcal).toBe(100)
  })

  it("a second user's meals and weights never leak in", async () => {
    await mealRepo.add({ date: '2026-03-01', slot: 'lunch', items: [item(999)] }, 'u2')
    await weightRepo.upsert({ date: '2026-03-01', kg: 50 }, 'u2')
    const mine = await daySummaries('2026-03-01', '2026-03-01')
    expect(mine['2026-03-01']).toMatchObject({ kcal: 0, hasWeight: false })
    const theirs = await daySummaries('2026-03-01', '2026-03-01', 'u2')
    expect(theirs['2026-03-01']).toMatchObject({ kcal: 999, hasWeight: true, weightKg: 50 })
  })

  it('a single-day range and a reversed range behave sanely', async () => {
    expect(Object.keys(await daySummaries('2026-03-01', '2026-03-01'))).toEqual(['2026-03-01'])
    expect(await daySummaries('2026-03-05', '2026-03-01')).toEqual({})
  })
})
